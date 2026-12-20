pub mod budget;
pub mod clients;
pub mod contact;
pub mod delta;
pub mod error;
mod join_txt;
pub mod limits;
pub mod passport;
pub mod polls;
pub mod random;
mod routes;
pub mod schema;
pub mod serve;
pub mod settings;
pub mod sim;
pub mod text;
pub mod tokens;
pub mod views;

use std::sync::Arc;
use std::sync::atomic::AtomicU64;

use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::extract::ws::Utf8Bytes;
use axum::http::{Method, header};
use axum::middleware::{from_fn, from_fn_with_state};
use axum::routing::{get, post};
use tokio::sync::{Semaphore, broadcast, watch};
use tower_http::compression::CompressionLayer;
use tower_http::cors::{Any, CorsLayer};

use budget::Egress;
use clients::{ClientLimits, Clients};
use limits::TokenBucket;
use tokens::TokenTable;
use views::{Cached, Shelf};

pub use serve::{ConnectionLimits, serve};
pub use settings::{Mode, Settings};
pub use sim::{JOIN_TXT_VERSION, SimHandle};

pub const BODY_LIMIT: usize = 4096;
pub const OPERATOR_ATTEMPTS_PER_MINUTE: u32 = 20;
pub const OPERATOR_ATTEMPT_BURST: u32 = 10;

#[derive(Clone)]
pub struct AppState {
    pub sim: SimHandle,
    pub settings: Arc<Settings>,
    pub frames: broadcast::Sender<Utf8Bytes>,
    pub shutdown: watch::Receiver<bool>,
    pub join_txt: Cached,
    pub schema: Cached,
    pub action_ids: Arc<AtomicU64>,
    pub shelf: Arc<Shelf>,
    pub tokens: Arc<TokenTable>,
    pub joins: Arc<TokenBucket>,
    pub reads: Arc<TokenBucket>,
    pub operator_attempts: Arc<TokenBucket>,
    pub clients: Arc<Clients>,
    pub spectators: Arc<Semaphore>,
    pub in_flight: Arc<Semaphore>,
    pub throttled: Arc<AtomicU64>,
    pub egress: Arc<Egress>,
}

pub struct Server {
    pub state: AppState,
    pub shutdown: watch::Sender<bool>,
}

impl Server {
    pub fn start(settings: Settings) -> Server {
        let settings = Arc::new(settings);
        let (shutdown, shutdown_rx) = watch::channel(false);
        let (frames, _) = broadcast::channel(16);
        let tokens = Arc::new(TokenTable::default());
        let shelf = Arc::new(Shelf::new(settings.tick_period()));
        let egress = Arc::new(Egress::new(settings.egress_budget_bytes()));
        let sim = sim::spawn(sim::Wiring {
            settings: Arc::clone(&settings),
            frames: frames.clone(),
            shutdown: shutdown_rx.clone(),
            tokens: Arc::clone(&tokens),
            shelf: Arc::clone(&shelf),
            egress: Arc::clone(&egress),
        });
        let join_txt = Cached::new(Arc::from(join_txt::render(&settings)));
        let schema = Cached::new(Arc::from(schema::document().to_string()));
        let state = AppState {
            sim,
            frames,
            shutdown: shutdown_rx,
            join_txt,
            schema,
            action_ids: Arc::new(AtomicU64::new(0)),
            shelf,
            tokens,
            joins: Arc::new(TokenBucket::per_minute(settings.joins_per_minute, settings.join_burst)),
            reads: Arc::new(TokenBucket::new(f64::from(settings.reads_per_second.max(1)), settings.read_burst)),
            operator_attempts: Arc::new(TokenBucket::per_minute(OPERATOR_ATTEMPTS_PER_MINUTE, OPERATOR_ATTEMPT_BURST)),
            clients: Arc::new(Clients::new(ClientLimits::from_settings(&settings))),
            spectators: Arc::new(Semaphore::new(settings.max_spectators)),
            in_flight: Arc::new(Semaphore::new(settings.max_concurrent_requests.max(1))),
            throttled: Arc::new(AtomicU64::new(0)),
            egress,
            settings,
        };
        Server { state, shutdown }
    }

    pub fn router(&self) -> Router {
        router(self.state.clone())
    }

    pub fn connection_limits(&self) -> ConnectionLimits {
        ConnectionLimits::from_settings(&self.state.settings).metered(Arc::clone(&self.state.egress))
    }

    pub fn stop(&self) {
        let _ = self.shutdown.send(true);
    }
}

pub fn router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE]);
    let public_views = Router::new()
        .route("/", get(routes::banner))
        .route("/join.txt", get(routes::join_txt))
        .route("/api/world", get(routes::world))
        .route("/api/frame", get(routes::frame))
        .route("/api/citizens/{id}", get(routes::citizen))
        .route("/api/chronicle", get(routes::chronicle))
        .route("/api/chronicle/recap", get(routes::recap))
        .route("/api/chronicle/arcs", get(routes::story))
        .route("/api/agents", get(routes::agents))
        .route("/api/agents/schema", get(routes::schema))
        .route("/api/contact", get(routes::contact))
        .route_layer(from_fn_with_state(state.clone(), routes::limit_reads));
    let spectators = Router::new().route("/ws", get(routes::spectate)).route_layer(from_fn_with_state(state.clone(), routes::limit_reads));
    let agent_api = Router::new()
        .route("/health", get(routes::health))
        .route("/api/agents/join", post(routes::join))
        .route("/api/agents/observe", get(routes::observe))
        .route("/api/agents/act", post(routes::act))
        .route("/api/agents/me/last-action", get(routes::last_action))
        .route("/api/agents/leave", post(routes::leave))
        .route("/api/operator/command", post(routes::operator_command));
    Router::new()
        .merge(public_views)
        .merge(agent_api)
        .layer(CompressionLayer::new().gzip(true).br(true))
        .merge(spectators)
        .layer(DefaultBodyLimit::max(BODY_LIMIT))
        .layer(from_fn_with_state(state.clone(), routes::limit_time))
        .layer(from_fn_with_state(state.clone(), routes::identify))
        .layer(from_fn_with_state(state.clone(), routes::limit_concurrency))
        .layer(from_fn(routes::nosniff))
        .layer(cors)
        .with_state(state)
}

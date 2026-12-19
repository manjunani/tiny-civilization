use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use axum::body::Bytes;
use axum::extract::ws::{CloseFrame, Message, Utf8Bytes, WebSocket, WebSocketUpgrade, close_code};
use axum::extract::{Extension, Path, Request, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use civ_core::{AgentAction, Command};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tokio::sync::OwnedSemaphorePermit;
use tokio::sync::broadcast::error::RecvError;
use tokio::time::{Duration, Instant, MissedTickBehavior, interval_at, timeout};

use crate::AppState;
use crate::budget::{BUDGET_REACHED, BUDGET_REASON, Level, MEBIBYTE};
use crate::clients::{ClientKey, Limit, SpectatorSlot, client_key};
use crate::error::ApiError;
use crate::limits::retry_after_seconds;
use crate::random;
use crate::settings::{MAX_TOKEN_LEN, Mode};
use crate::text;

const FREEDOM_COMMANDS: [&str; 1] = ["SetFirewall"];
const SERVER_FORBIDDEN_COMMANDS: [&str; 2] = ["GrantTech", "EnterEons"];
const OPEN_WHEN_OVER_BUDGET: [&str; 1] = ["/"];
const BUDGET_CHECK_PERIOD: Duration = Duration::from_secs(1);
pub const IDLE_REASON: &str = "idle";

pub fn idle_message(idle: Duration) -> String {
    let minutes = (idle.as_secs() / 60).max(1);
    let unit = if minutes == 1 { "minute" } else { "minutes" };
    format!("disconnected after {minutes} {unit} to save bandwidth; reload to watch again")
}

pub fn spectator_notice(reason: &str, message: &str) -> Utf8Bytes {
    Utf8Bytes::from(json!({ "type": "notice", "reason": reason, "message": message }).to_string())
}

fn over_budget(state: &AppState) -> bool {
    state.egress.level() == Level::Exhausted
}

#[derive(Deserialize)]
struct JoinRequest {
    name: String,
    #[serde(default)]
    skills: BTreeMap<String, u8>,
}

fn ok() -> Json {
    Json(Arc::from(r#"{"ok":true}"#))
}

struct Json(Arc<str>);

impl IntoResponse for Json {
    fn into_response(self) -> Response {
        let mut response = self.0.to_string().into_response();
        response.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json"));
        response
    }
}

fn parse_json<T: DeserializeOwned>(body: &Bytes) -> Result<T, ApiError> {
    serde_json::from_slice(body).map_err(|error| ApiError::bad_request(format!("invalid JSON body: {error}")))
}

fn body_text(body: &Bytes) -> Result<&str, ApiError> {
    std::str::from_utf8(body).map_err(|_| ApiError::bad_request("body must be UTF-8 JSON"))
}

fn bearer(headers: &HeaderMap) -> Result<&str, ApiError> {
    let value = headers.get(header::AUTHORIZATION).and_then(|value| value.to_str().ok()).ok_or_else(ApiError::unauthorized)?;
    let (scheme, token) = value.trim().split_once(' ').ok_or_else(ApiError::unauthorized)?;
    let token = token.trim();
    if !scheme.eq_ignore_ascii_case("bearer") || token.is_empty() || token.len() > MAX_TOKEN_LEN {
        return Err(ApiError::unauthorized());
    }
    Ok(token)
}

fn agent_id(state: &AppState, headers: &HeaderMap) -> Result<u32, ApiError> {
    let token = bearer(headers)?;
    state.tokens.find(token).ok_or_else(ApiError::unauthorized)
}

fn plain_text(body: String) -> Response {
    let mut response = body.into_response();
    response.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static("text/plain; charset=utf-8"));
    response
}

fn throttled(state: &AppState, error: ApiError) -> Response {
    state.throttled.fetch_add(1, Ordering::Relaxed);
    error.into_response()
}

pub async fn nosniff(request: Request, next: Next) -> Response {
    let mut response = next.run(request).await;
    response.headers_mut().insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    response
}

pub async fn identify(State(state): State<AppState>, mut request: Request, next: Next) -> Response {
    let peer = crate::serve::peer_of(&request);
    let client = client_key(request.headers(), peer, state.settings.trusted_proxy_hops);
    request.extensions_mut().insert(client);
    next.run(request).await
}

pub async fn limit_time(State(state): State<AppState>, request: Request, next: Next) -> Response {
    match timeout(state.settings.request_timeout, next.run(request)).await {
        Ok(response) => response,
        Err(_) => throttled(&state, ApiError::unavailable("the request took too long and was dropped")),
    }
}

fn take_client(state: &AppState, client: ClientKey, limit: Limit, message: &str) -> Result<(), ApiError> {
    state.clients.take(client, limit, Instant::now()).map_err(|wait| {
        let seconds = retry_after_seconds(wait);
        state.throttled.fetch_add(1, Ordering::Relaxed);
        ApiError::too_many_after(format!("{message}; try again in {seconds} s"), seconds)
    })
}

fn client_of(request: &Request) -> ClientKey {
    request.extensions().get::<ClientKey>().copied().unwrap_or_else(ClientKey::unknown)
}

pub async fn limit_concurrency(State(state): State<AppState>, request: Request, next: Next) -> Response {
    let Ok(_permit) = Arc::clone(&state.in_flight).try_acquire_owned() else {
        return throttled(&state, ApiError::unavailable("the server is busy; try again shortly"));
    };
    next.run(request).await
}

pub async fn limit_reads(State(state): State<AppState>, request: Request, next: Next) -> Response {
    if over_budget(&state) && !OPEN_WHEN_OVER_BUDGET.contains(&request.uri().path()) {
        return ApiError::budget_reached().into_response();
    }
    let client = client_of(&request);
    if let Err(error) = take_client(&state, client, Limit::Reads, "too many requests to the public views from your address") {
        return error.into_response();
    }
    if let Err(wait) = state.reads.take(Instant::now()) {
        let error = ApiError::too_many_after("too many requests to the public views right now", retry_after_seconds(wait));
        return throttled(&state, error);
    }
    next.run(request).await
}

pub async fn banner(State(state): State<AppState>) -> Response {
    let status = state.shelf.status();
    let settings = &state.settings;
    let counters = status.counters;
    let limited = counters.rate_limited + state.throttled.load(Ordering::Relaxed);
    let usage = state.egress.usage();
    let body = format!(
        "Tiny Civilization\n\
         A sealed miniature world that lives only in memory. Nothing is stored; a restart ends it.\n\
         \n\
         mode: {mode}\n\
         tick: {tick}\n\
         agents: {agents}/{max_agents}\n\
         spectators: {spectators}/{max_spectators}\n\
         bandwidth today (UTC): {used_mb:.1} MB of {budget_mb} MB, {level}\n\
         \n\
         AI agents: read {base}/join.txt\n\
         Spectators: connect a WebSocket to {ws}/ws\n\
         \n\
         counters since start: joins {joins}, leaves {leaves}, idle timeouts {idle}, acts {acts}, observes {observes}, \
         rate limited {limited}, operator commands {commands}, frames sent {frames}\n",
        mode = settings.mode.as_str(),
        tick = status.tick,
        agents = status.agents,
        max_agents = settings.max_agents,
        spectators = status.spectators,
        max_spectators = settings.max_spectators,
        used_mb = usage.bytes_today as f64 / MEBIBYTE as f64,
        budget_mb = usage.budget_bytes / MEBIBYTE,
        level = usage.level.as_str(),
        base = settings.public_url,
        ws = settings.public_url.replacen("http", "ws", 1),
        joins = counters.joins,
        leaves = counters.leaves,
        idle = counters.idle_timeouts,
        acts = counters.acts,
        observes = counters.observes,
        commands = counters.operator_commands,
        frames = counters.frames_sent,
    );
    plain_text(body)
}

pub async fn health(State(state): State<AppState>) -> Response {
    let status = state.shelf.status();
    let stalled = state.shelf.stalled_for(Instant::now());
    let mode = state.settings.mode.as_str();
    let egress = state.egress.usage();
    if stalled >= state.settings.stall_after() {
        let body = json!({
            "ok": false,
            "tick": status.tick,
            "agents": status.agents,
            "mode": mode,
            "egress": egress,
            "error": "the world has stopped ticking",
        });
        return (StatusCode::SERVICE_UNAVAILABLE, axum::Json(body)).into_response();
    }
    axum::Json(json!({ "ok": true, "tick": status.tick, "agents": status.agents, "mode": mode, "egress": egress })).into_response()
}

pub async fn join_txt(State(state): State<AppState>) -> Response {
    plain_text(state.join_txt.to_string())
}

pub async fn world(State(state): State<AppState>) -> Response {
    Json(state.shelf.terrain().await).into_response()
}

pub async fn frame(State(state): State<AppState>) -> Response {
    Json(state.shelf.frame().await).into_response()
}

pub async fn citizen(State(state): State<AppState>, Path(id): Path<u32>) -> Result<Response, ApiError> {
    let detail = state.sim.call(move |sim| sim.citizen(id)).await?.ok_or_else(|| ApiError::not_found(format!("no citizen {id}")))?;
    Ok(Json(Arc::from(detail)).into_response())
}

pub async fn chronicle(State(state): State<AppState>) -> Response {
    Json(state.shelf.chronicle().await).into_response()
}

pub async fn agents(State(state): State<AppState>) -> Response {
    Json(state.shelf.agents()).into_response()
}

pub async fn contact(State(state): State<AppState>) -> Response {
    Json(state.shelf.contact()).into_response()
}

pub async fn join(State(state): State<AppState>, Extension(client): Extension<ClientKey>, body: Bytes) -> Result<Response, ApiError> {
    let request: JoinRequest = parse_json(&body)?;
    let name = text::validate_name(&request.name).map_err(ApiError::bad_request)?;
    text::validate_skills(&request.skills).map_err(ApiError::bad_request)?;
    if over_budget(&state) {
        return Err(ApiError::budget_reached());
    }
    take_client(&state, client, Limit::Joins, "too many joins from your address")?;
    if let Err(wait) = state.joins.take(Instant::now()) {
        let seconds = retry_after_seconds(wait);
        state.throttled.fetch_add(1, Ordering::Relaxed);
        return Err(ApiError::too_many_after(format!("too many joins right now; try again in {seconds} s"), seconds));
    }
    let token = random::token().map_err(|_| ApiError::internal("could not read the OS RNG"))?;
    let now = Instant::now();
    let receipt = state.sim.call(move |sim| sim.join(client, name, request.skills, token, now)).await??;
    Ok((StatusCode::CREATED, axum::Json(receipt)).into_response())
}

pub async fn observe(State(state): State<AppState>, headers: HeaderMap) -> Result<Response, ApiError> {
    let agent_id = agent_id(&state, &headers)?;
    let now = Instant::now();
    let observation = state.sim.call(move |sim| sim.observe(agent_id, now)).await??;
    Ok(axum::Json(observation).into_response())
}

pub async fn act(State(state): State<AppState>, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    let agent_id = agent_id(&state, &headers)?;
    let action = AgentAction::from_json(body_text(&body)?).map_err(|error| ApiError::bad_request(format!("invalid action: {error}")))?;
    let action = text::clean_action(action);
    let now = Instant::now();
    state.sim.call(move |sim| sim.act(agent_id, action, now)).await??;
    Ok(ok().into_response())
}

pub async fn leave(State(state): State<AppState>, headers: HeaderMap) -> Result<Response, ApiError> {
    let agent_id = agent_id(&state, &headers)?;
    state.sim.call(move |sim| sim.leave(agent_id)).await??;
    Ok(ok().into_response())
}

pub async fn operator_command(
    State(state): State<AppState>,
    Extension(client): Extension<ClientKey>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, ApiError> {
    let expected = state.settings.operator_token.as_deref().ok_or_else(|| ApiError::forbidden("operator commands are disabled on this server"))?;
    take_client(&state, client, Limit::Operator, "too many operator attempts from your address")?;
    if let Err(wait) = state.operator_attempts.take(Instant::now()) {
        let seconds = retry_after_seconds(wait);
        state.throttled.fetch_add(1, Ordering::Relaxed);
        return Err(ApiError::too_many_after(format!("too many operator attempts right now; try again in {seconds} s"), seconds));
    }
    let token = bearer(&headers)?;
    if !random::constant_time_eq(token.as_bytes(), expected.as_bytes()) {
        return Err(ApiError::unauthorized());
    }
    let raw: Value = parse_json(&body)?;
    let kind = raw.get("type").and_then(Value::as_str).ok_or_else(|| ApiError::bad_request("command needs a \"type\""))?;
    if SERVER_FORBIDDEN_COMMANDS.contains(&kind) {
        return Err(ApiError::forbidden(format!("{kind} is a lab-only command")));
    }
    if state.settings.mode == Mode::Freedom && !FREEDOM_COMMANDS.contains(&kind) {
        return Err(ApiError::forbidden(format!("{kind} is not allowed in Freedom mode; only {} is", FREEDOM_COMMANDS.join(", "))));
    }
    let command = Command::from_json(body_text(&body)?).map_err(|error| ApiError::bad_request(format!("invalid command: {error}")))?;
    state.sim.call(move |sim| sim.command(command)).await??;
    Ok(ok().into_response())
}

pub async fn spectate(State(state): State<AppState>, Extension(client): Extension<ClientKey>, upgrade: WebSocketUpgrade) -> Response {
    if over_budget(&state) {
        state.throttled.fetch_add(1, Ordering::Relaxed);
        return ApiError::budget_reached().into_response();
    }
    let Some(slot) = state.clients.spectate(client) else {
        state.throttled.fetch_add(1, Ordering::Relaxed);
        let limit = state.settings.spectators_per_ip;
        return ApiError::too_many_after(format!("at most {limit} spectator sockets from one address"), 30).into_response();
    };
    let Ok(permit) = Arc::clone(&state.spectators).try_acquire_owned() else {
        return ApiError::unavailable("too many spectators right now").into_response();
    };
    upgrade.max_message_size(4096).max_frame_size(4096).on_upgrade(move |socket| watch_world(socket, state, permit, slot))
}

async fn send_within(socket: &mut WebSocket, message: Message, limit: tokio::time::Duration) -> bool {
    matches!(timeout(limit, socket.send(message)).await, Ok(Ok(())))
}

async fn farewell(socket: &mut WebSocket, reason: &'static str, message: &str, limit: Duration) {
    if send_within(socket, Message::Text(spectator_notice(reason, message)), limit).await {
        let close = CloseFrame { code: close_code::NORMAL, reason: Utf8Bytes::from_static(reason) };
        let _ = send_within(socket, Message::Close(Some(close)), limit).await;
    }
}

async fn watch_world(mut socket: WebSocket, state: AppState, permit: OwnedSemaphorePermit, slot: SpectatorSlot) {
    let _held = (permit, slot);
    let send_limit = state.settings.ws_send_timeout;
    let mut frames = state.frames.subscribe();
    let mut shutdown = state.shutdown.clone();
    let terrain = crate::sim::spectator_terrain(&state.shelf.terrain().await);
    if !send_within(&mut socket, Message::Text(terrain), send_limit).await {
        return;
    }
    let period = state.settings.ws_ping_interval;
    let mut pings = interval_at(Instant::now() + period, period);
    pings.set_missed_tick_behavior(MissedTickBehavior::Delay);
    let mut awaiting_pong = false;
    let idle_after = state.settings.spectator_idle;
    let idle = tokio::time::sleep(idle_after);
    tokio::pin!(idle);
    let mut budget_checks = interval_at(Instant::now() + BUDGET_CHECK_PERIOD, BUDGET_CHECK_PERIOD);
    budget_checks.set_missed_tick_behavior(MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            frame = frames.recv() => match frame {
                Ok(text) => {
                    if !send_within(&mut socket, Message::Text(text), send_limit).await {
                        break;
                    }
                }
                Err(RecvError::Lagged(_)) => continue,
                Err(RecvError::Closed) => break,
            },
            incoming = socket.recv() => match incoming {
                Some(Ok(Message::Close(_))) | Some(Err(_)) | None => break,
                Some(Ok(Message::Pong(_))) => awaiting_pong = false,
                Some(Ok(Message::Text(_))) => idle.as_mut().reset(Instant::now() + idle_after),
                Some(Ok(_)) => {}
            },
            () = &mut idle => {
                farewell(&mut socket, IDLE_REASON, &idle_message(idle_after), send_limit).await;
                break;
            }
            _ = budget_checks.tick() => {
                if over_budget(&state) {
                    farewell(&mut socket, BUDGET_REASON, BUDGET_REACHED, send_limit).await;
                    break;
                }
            }
            _ = pings.tick() => {
                if awaiting_pong {
                    let _ = send_within(&mut socket, Message::Close(None), send_limit).await;
                    break;
                }
                if !send_within(&mut socket, Message::Ping(Bytes::from_static(b"civ")), send_limit).await {
                    break;
                }
                awaiting_pong = true;
            }
            changed = shutdown.changed() => {
                if changed.is_err() || *shutdown.borrow() {
                    let _ = send_within(&mut socket, Message::Close(None), send_limit).await;
                    break;
                }
            }
        }
    }
}

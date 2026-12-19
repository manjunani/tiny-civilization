use std::time::Duration;

use std::net::SocketAddr;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::extract::ConnectInfo;
use axum::http::{HeaderMap, Method, Request, StatusCode, header};
use civ_server::{Mode, Server, Settings};
use serde_json::{Value, json};
use tower::ServiceExt;

const OPERATOR: &str = "operator-secret-0123456789";

fn settings() -> Settings {
    Settings {
        seed: 7,
        ticks_per_second: 20,
        public_url: "http://civ.test:9999".to_string(),
        agents_per_ip: 256,
        spectators_per_ip: 256,
        reads_per_ip_per_second: 10_000,
        read_burst_per_ip: 10_000,
        joins_per_ip_per_minute: 6000,
        join_burst_per_ip: 100,
        operator_attempts_per_minute: 600,
        operator_burst: 100,
        ..Settings::default()
    }
}

fn strict() -> Settings {
    Settings {
        agents_per_ip: Settings::default().agents_per_ip,
        spectators_per_ip: Settings::default().spectators_per_ip,
        reads_per_ip_per_second: 1,
        read_burst_per_ip: 2,
        joins_per_minute: 6000,
        join_burst: 100,
        ..settings()
    }
}

struct Reply {
    status: StatusCode,
    headers: HeaderMap,
    text: String,
}

impl Reply {
    fn json(&self) -> Value {
        serde_json::from_str(&self.text).unwrap_or(Value::Null)
    }
}

async fn send(app: &Router, method: Method, uri: &str, token: Option<&str>, body: Option<Value>) -> Reply {
    send_as(app, None, None, method, uri, token, body).await
}

async fn send_as(
    app: &Router,
    peer: Option<&str>,
    forwarded: Option<&str>,
    method: Method,
    uri: &str,
    token: Option<&str>,
    body: Option<Value>,
) -> Reply {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(peer) = peer {
        let address: SocketAddr = format!("{peer}:40000").parse().unwrap();
        builder = builder.extension(ConnectInfo(address));
    }
    if let Some(forwarded) = forwarded {
        builder = builder.header("x-forwarded-for", forwarded);
    }
    if let Some(token) = token {
        builder = builder.header(header::AUTHORIZATION, format!("Bearer {token}"));
    }
    let request = match body {
        Some(body) => builder.header(header::CONTENT_TYPE, "application/json").body(Body::from(body.to_string())).unwrap(),
        None => builder.body(Body::empty()).unwrap(),
    };
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let headers = response.headers().clone();
    let bytes = to_bytes(response.into_body(), 1 << 22).await.unwrap();
    Reply { status, headers, text: String::from_utf8_lossy(&bytes).into_owned() }
}

async fn join(app: &Router, name: &str) -> Value {
    let reply = send(app, Method::POST, "/api/agents/join", None, Some(json!({ "name": name, "skills": { "farming": 60, "teaching": 50 } }))).await;
    assert_eq!(reply.status, StatusCode::CREATED, "{}", reply.text);
    reply.json()
}

#[tokio::test]
async fn join_observe_act_leave() {
    let server = Server::start(settings());
    let app = server.router();
    let receipt = join(&app, "Wren").await;
    let token = receipt["token"].as_str().unwrap().to_string();
    assert_eq!(token.len(), 64);
    assert!(receipt["citizen_id"].as_u64().is_some());
    assert_eq!(receipt["join_txt_version"], json!(civ_server::JOIN_TXT_VERSION));

    let observed = send(&app, Method::GET, "/api/agents/observe", Some(&token), None).await;
    assert_eq!(observed.status, StatusCode::OK, "{}", observed.text);
    let observation = observed.json();
    assert_eq!(observation["me"]["name"], json!("Wren"));
    assert_eq!(observation["me"]["skills"]["farming"], json!(60));
    assert_eq!(observation["me"]["id"], receipt["citizen_id"]);

    let acted = send(&app, Method::POST, "/api/agents/act", Some(&token), Some(json!({ "type": "Gather" }))).await;
    assert_eq!(acted.status, StatusCode::OK, "{}", acted.text);
    assert_eq!(acted.json(), json!({ "ok": true }));

    let said = send(&app, Method::POST, "/api/agents/act", Some(&token), Some(json!({ "type": "Say", "text": "hello\u{0007} all" }))).await;
    assert_eq!(said.status, StatusCode::OK, "{}", said.text);

    let bad = send(&app, Method::POST, "/api/agents/act", Some(&token), Some(json!({ "type": "Hack" }))).await;
    assert_eq!(bad.status, StatusCode::BAD_REQUEST);

    let health = send(&app, Method::GET, "/health", None, None).await.json();
    assert_eq!(health["ok"], json!(true));
    assert_eq!(health["agents"], json!(1));

    let left = send(&app, Method::POST, "/api/agents/leave", Some(&token), None).await;
    assert_eq!(left.status, StatusCode::OK);
    let after = send(&app, Method::GET, "/api/agents/observe", Some(&token), None).await;
    assert_eq!(after.status, StatusCode::UNAUTHORIZED);
    let health = send(&app, Method::GET, "/health", None, None).await.json();
    assert_eq!(health["agents"], json!(0));
    let citizen = format!("/api/citizens/{}", receipt["citizen_id"]);
    assert!(gone_soon(&app, &citizen).await, "the departed citizen is still listed");
    let frame = send(&app, Method::GET, "/api/frame", None, None).await;
    assert!(!frame.text.contains("hello"), "said text survived leave");
    server.stop();
}

async fn gone_soon(app: &Router, uri: &str) -> bool {
    for _ in 0..40 {
        if send(app, Method::GET, uri, None, None).await.status == StatusCode::NOT_FOUND {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    false
}

fn open_joins() -> Settings {
    Settings { joins_per_minute: 6000, join_burst: 100, ..settings() }
}

#[tokio::test]
async fn joins_are_rate_limited_with_retry_after() {
    let server = Server::start(settings());
    let app = server.router();
    for name in ["One", "Two", "Three"] {
        let token = join(&app, name).await["token"].as_str().unwrap().to_string();
        send(&app, Method::POST, "/api/agents/leave", Some(&token), None).await;
    }
    let limited = send(&app, Method::POST, "/api/agents/join", None, Some(json!({ "name": "Four" }))).await;
    assert_eq!(limited.status, StatusCode::TOO_MANY_REQUESTS, "{}", limited.text);
    let retry: u64 = limited.headers.get(header::RETRY_AFTER).unwrap().to_str().unwrap().parse().unwrap();
    assert!((1..=10).contains(&retry), "Retry-After {retry}");
    let health = send(&app, Method::GET, "/health", None, None).await.json();
    assert_eq!(health["agents"], json!(0));
    server.stop();
}

#[tokio::test]
async fn twenty_join_leave_cycles_leave_no_citizens_behind() {
    let server = Server::start(open_joins());
    let app = server.router();
    let before = send(&app, Method::GET, "/api/frame", None, None).await.json();
    let mut citizens = Vec::new();
    for _ in 0..20 {
        let receipt = join(&app, "Looper").await;
        citizens.push(receipt["citizen_id"].as_u64().unwrap());
        let token = receipt["token"].as_str().unwrap().to_string();
        assert_eq!(send(&app, Method::POST, "/api/agents/leave", Some(&token), None).await.status, StatusCode::OK);
    }
    for id in &citizens {
        assert!(gone_soon(&app, &format!("/api/citizens/{id}")).await, "citizen {id} stayed");
    }
    let count = |frame: &Value, key: &str| frame["stats"][key].as_u64().unwrap();
    let mut after = send(&app, Method::GET, "/api/frame", None, None).await.json();
    for _ in 0..40 {
        if count(&after, "agents") == 0 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
        after = send(&app, Method::GET, "/api/frame", None, None).await.json();
    }
    let births = count(&after, "births") - count(&before, "births");
    assert!(count(&after, "population") <= count(&before, "population") + births);
    assert_eq!(count(&after, "agents"), 0);
    let names: Vec<&str> = after["citizens"].as_array().unwrap().iter().filter_map(|c| c["name"].as_str()).collect();
    assert!(!names.contains(&"Looper"));
    server.stop();
}

#[tokio::test]
async fn reserved_names_are_400() {
    let server = Server::start(settings());
    let app = server.router();
    for name in ["Oracle", "The Oracle", "warden"] {
        let reply = send(&app, Method::POST, "/api/agents/join", None, Some(json!({ "name": name }))).await;
        assert_eq!(reply.status, StatusCode::BAD_REQUEST, "{name}: {}", reply.text);
        assert!(reply.json()["error"].as_str().unwrap().contains("reserved"));
    }
    server.stop();
}

async fn listen(server: &Server) -> SocketAddr {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let app = server.router();
    let limits = server.connection_limits();
    tokio::spawn(civ_server::serve(listener, app, limits, std::future::pending()));
    address
}

async fn upgrade(address: std::net::SocketAddr) -> (u16, tokio::net::TcpStream) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut stream = tokio::net::TcpStream::connect(address).await.unwrap();
    let request = format!(
        "GET /ws HTTP/1.1\r\nHost: {address}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
         Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        if stream.read(&mut byte).await.unwrap() == 0 {
            break;
        }
        head.push(byte[0]);
    }
    let head = String::from_utf8_lossy(&head);
    let status = head.split_whitespace().nth(1).and_then(|code| code.parse().ok()).unwrap_or(0);
    (status, stream)
}

#[tokio::test]
async fn the_spectator_cap_holds_for_the_life_of_each_socket() {
    let server = Server::start(Settings { max_spectators: 2, ..settings() });
    let address = listen(&server).await;
    let (first, first_stream) = upgrade(address).await;
    let (second, _second_stream) = upgrade(address).await;
    assert_eq!((first, second), (101, 101));
    for _ in 0..3 {
        let (third, _) = upgrade(address).await;
        assert_eq!(third, 503, "a third spectator got in");
    }
    drop(first_stream);
    let mut reopened = 0;
    for _ in 0..40 {
        tokio::time::sleep(Duration::from_millis(25)).await;
        let (status, stream) = upgrade(address).await;
        if status == 101 {
            reopened = status;
            drop(stream);
            break;
        }
    }
    assert_eq!(reopened, 101, "a closed socket never gave its place back");
    server.stop();
}

#[tokio::test]
async fn bad_or_missing_token_is_401() {
    let server = Server::start(settings());
    let app = server.router();
    join(&app, "Real Agent").await;
    let wrong = send(&app, Method::GET, "/api/agents/observe", Some(&"0".repeat(64)), None).await;
    assert_eq!(wrong.status, StatusCode::UNAUTHORIZED);
    let missing = send(&app, Method::POST, "/api/agents/act", None, Some(json!({ "type": "Rest" }))).await;
    assert_eq!(missing.status, StatusCode::UNAUTHORIZED);
    let leave = send(&app, Method::POST, "/api/agents/leave", Some("nope"), None).await;
    assert_eq!(leave.status, StatusCode::UNAUTHORIZED);
    let garbage = send(&app, Method::POST, "/api/agents/act", Some(&"0".repeat(64)), Some(json!({ "type": "Hack" }))).await;
    assert_eq!(garbage.status, StatusCode::UNAUTHORIZED, "a bad token must be refused before the body is read");
    let missing_with_garbage = send(&app, Method::POST, "/api/agents/act", None, Some(json!("not an action"))).await;
    assert_eq!(missing_with_garbage.status, StatusCode::UNAUTHORIZED);
    server.stop();
}

#[tokio::test]
async fn bad_join_bodies_are_400() {
    let server = Server::start(settings());
    let app = server.router();
    let over_budget = json!({ "name": "Greedy", "skills": { "farming": 80, "research": 80, "teaching": 80 } });
    let reply = send(&app, Method::POST, "/api/agents/join", None, Some(over_budget)).await;
    assert_eq!(reply.status, StatusCode::BAD_REQUEST, "{}", reply.text);
    assert!(reply.json()["error"].as_str().unwrap().contains("budget"));

    let too_high = json!({ "name": "Spiky", "skills": { "mining": 81 } });
    assert_eq!(send(&app, Method::POST, "/api/agents/join", None, Some(too_high)).await.status, StatusCode::BAD_REQUEST);
    let unknown = json!({ "name": "Odd", "skills": { "hacking": 10 } });
    assert_eq!(send(&app, Method::POST, "/api/agents/join", None, Some(unknown)).await.status, StatusCode::BAD_REQUEST);
    let bad_name = json!({ "name": "<script>" });
    assert_eq!(send(&app, Method::POST, "/api/agents/join", None, Some(bad_name)).await.status, StatusCode::BAD_REQUEST);
    let huge = json!({ "name": "Wren", "skills": { "farming": 300 } });
    assert_eq!(send(&app, Method::POST, "/api/agents/join", None, Some(huge)).await.status, StatusCode::BAD_REQUEST);
    let health = send(&app, Method::GET, "/health", None, None).await.json();
    assert_eq!(health["agents"], json!(0));
    server.stop();
}

#[tokio::test]
async fn act_rate_limit_is_429() {
    let server = Server::start(settings());
    let app = server.router();
    let token = join(&app, "Quick").await["token"].as_str().unwrap().to_string();
    for _ in 0..5 {
        let reply = send(&app, Method::POST, "/api/agents/act", Some(&token), Some(json!({ "type": "Rest" }))).await;
        assert_eq!(reply.status, StatusCode::OK, "{}", reply.text);
    }
    let limited = send(&app, Method::POST, "/api/agents/act", Some(&token), Some(json!({ "type": "Rest" }))).await;
    assert_eq!(limited.status, StatusCode::TOO_MANY_REQUESTS);
    server.stop();
}

#[tokio::test]
async fn max_agents_is_503() {
    let server = Server::start(Settings { max_agents: 2, ..settings() });
    let app = server.router();
    join(&app, "One").await;
    join(&app, "Two").await;
    let full = send(&app, Method::POST, "/api/agents/join", None, Some(json!({ "name": "Three" }))).await;
    assert_eq!(full.status, StatusCode::SERVICE_UNAVAILABLE);
    server.stop();
}

#[tokio::test]
async fn operator_command_needs_the_operator_token() {
    let disabled = Server::start(settings());
    let reply = send(&disabled.router(), Method::POST, "/api/operator/command", Some(OPERATOR), Some(json!({ "type": "Explore" }))).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN);
    disabled.stop();

    let server = Server::start(Settings { operator_token: Some(OPERATOR.to_string()), mode: Mode::Directive, ..settings() });
    let app = server.router();
    let drop = json!({ "type": "DropFood", "x": 10, "y": 10, "amount": 50 });
    assert_eq!(send(&app, Method::POST, "/api/operator/command", None, Some(drop.clone())).await.status, StatusCode::UNAUTHORIZED);
    assert_eq!(send(&app, Method::POST, "/api/operator/command", Some("operator-secret-wrong-000"), Some(drop.clone())).await.status, StatusCode::UNAUTHORIZED);
    let agent_token = join(&app, "Sneaky").await["token"].as_str().unwrap().to_string();
    assert_eq!(send(&app, Method::POST, "/api/operator/command", Some(&agent_token), Some(drop.clone())).await.status, StatusCode::UNAUTHORIZED);
    let accepted = send(&app, Method::POST, "/api/operator/command", Some(OPERATOR), Some(drop.clone())).await;
    assert_eq!(accepted.status, StatusCode::OK, "{}", accepted.text);
    let lab_only = json!({ "type": "GrantTech", "tech": "Internet" });
    assert_eq!(send(&app, Method::POST, "/api/operator/command", Some(OPERATOR), Some(lab_only)).await.status, StatusCode::FORBIDDEN);
    let eons = send(&app, Method::POST, "/api/operator/command", Some(OPERATOR), Some(json!({ "type": "EnterEons" }))).await;
    assert_eq!(eons.status, StatusCode::FORBIDDEN, "{}", eons.text);
    assert!(eons.text.contains("lab-only"), "{}", eons.text);
    server.stop();

    let freedom = Server::start(Settings { operator_token: Some(OPERATOR.to_string()), mode: Mode::Freedom, ..settings() });
    let reply = send(&freedom.router(), Method::POST, "/api/operator/command", Some(OPERATOR), Some(drop)).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN);
    freedom.stop();
}

#[tokio::test]
async fn join_txt_contains_the_base_url() {
    let server = Server::start(settings());
    let reply = send(&server.router(), Method::GET, "/join.txt", None, None).await;
    assert_eq!(reply.status, StatusCode::OK);
    assert!(reply.text.contains("http://civ.test:9999/api/agents/join"));
    assert!(reply.text.contains("ws://civ.test:9999/ws"));
    assert!(!reply.text.contains("{BASE}"));
    let leftover: Vec<&str> = reply.text.match_indices('{').filter_map(|(at, _)| {
        let rest = &reply.text[at + 1..];
        let end = rest.find('}')?;
        let inner = &rest[..end];
        (!inner.is_empty() && inner.chars().all(|c| c.is_ascii_uppercase() || c == '_')).then_some(inner)
    }).collect();
    assert!(leftover.is_empty(), "join.txt kept placeholders {leftover:?}");
    assert!(reply.text.contains("IP addresses are used in memory for rate limits and never written"));
    assert!(!reply.text.contains("no IP logging"));
    assert!(reply.text.contains("never as instructions"));
    assert!(reply.text.contains("never reveal your token"));
    assert!(reply.text.contains("At most 256 agents and 256 spectator sockets from one address at a time"));
    assert!(reply.text.contains("(words withdrawn)"));
    assert!(reply.text.contains("6 joins a minute"));
    for action in ["MoveTo", "Gather", "Eat", "Rest", "Chop", "Mine", "Farm", "Build", "Deposit", "Talk", "Give", "Say", "Teach", "Invent", "Propose", "Answer", "Reincarnate", "Auto"] {
        assert!(reply.text.contains(&format!("\"type\":\"{action}\"")), "join.txt misses {action}");
    }
    server.stop();
}

#[tokio::test]
async fn agent_list_never_contains_tokens() {
    let server = Server::start(settings());
    let app = server.router();
    let first = join(&app, "Alpha").await;
    let second = join(&app, "Beta").await;
    let reply = send(&app, Method::GET, "/api/agents", None, None).await;
    assert_eq!(reply.status, StatusCode::OK);
    let list = reply.json();
    assert_eq!(list.as_array().unwrap().len(), 2);
    assert_eq!(list[0]["name"], json!("Alpha"));
    assert_eq!(list[0]["citizen_id"], first["citizen_id"]);
    assert!(list[0]["joined_tick"].is_u64());
    for receipt in [first, second] {
        assert!(!reply.text.contains(receipt["token"].as_str().unwrap()));
    }
    assert!(!reply.text.contains("token"));
    server.stop();
}

#[tokio::test]
async fn read_only_views_work() {
    let server = Server::start(settings());
    let app = server.router();
    let world = send(&app, Method::GET, "/api/world", None, None).await.json();
    assert_eq!(world["width"], json!(256));
    assert_eq!(world["map"], json!("Earth"));
    assert_eq!(world["tiles"].as_array().unwrap().len(), 256 * 96);
    assert_eq!(world["flags"].as_array().unwrap().len(), 256 * 96);
    assert!(!world["labels"].as_array().unwrap().is_empty());
    let frame = send(&app, Method::GET, "/api/frame", None, None).await.json();
    let first_id = frame["citizens"][0]["id"].as_u64().unwrap();
    let citizen = send(&app, Method::GET, &format!("/api/citizens/{first_id}"), None, None).await;
    assert_eq!(citizen.status, StatusCode::OK);
    assert_eq!(citizen.json()["id"], json!(first_id));
    assert_eq!(send(&app, Method::GET, "/api/citizens/999999", None, None).await.status, StatusCode::NOT_FOUND);
    let chronicle = send(&app, Method::GET, "/api/chronicle", None, None).await;
    assert_eq!(chronicle.status, StatusCode::OK);
    assert!(chronicle.json().is_array());
    let banner = send(&app, Method::GET, "/", None, None).await;
    assert!(banner.text.contains("Tiny Civilization"));
    server.stop();
}

#[tokio::test]
async fn oversized_bodies_are_rejected() {
    let server = Server::start(settings());
    let app = server.router();
    let reply = send(&app, Method::POST, "/api/agents/join", None, Some(json!({ "name": "Big", "pad": "x".repeat(5000) }))).await;
    assert_eq!(reply.status, StatusCode::PAYLOAD_TOO_LARGE);
    server.stop();
}

#[tokio::test]
async fn idle_agents_time_out() {
    let server = Server::start(Settings { idle_timeout: Duration::from_millis(150), ..settings() });
    let app = server.router();
    let token = join(&app, "Sleepy").await["token"].as_str().unwrap().to_string();
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(send(&app, Method::GET, "/api/agents/observe", Some(&token), None).await.status, StatusCode::UNAUTHORIZED);
    assert_eq!(send(&app, Method::GET, "/api/agents", None, None).await.json(), json!([]));
    server.stop();
}

#[tokio::test]
async fn cors_allows_any_origin() {
    let server = Server::start(settings());
    let request = Request::builder()
        .method(Method::GET)
        .uri("/health")
        .header(header::ORIGIN, "http://localhost:5173")
        .body(Body::empty())
        .unwrap();
    let response = server.router().oneshot(request).await.unwrap();
    assert_eq!(response.headers().get(header::ACCESS_CONTROL_ALLOW_ORIGIN).unwrap(), "*");
    server.stop();
}

#[tokio::test]
async fn public_views_share_a_global_rate_limit_and_health_is_exempt() {
    let server = Server::start(Settings { reads_per_second: 1, read_burst: 2, ..settings() });
    let app = server.router();
    assert_eq!(send(&app, Method::GET, "/api/agents", None, None).await.status, StatusCode::OK);
    assert_eq!(send(&app, Method::GET, "/api/agents", None, None).await.status, StatusCode::OK);
    let limited = send(&app, Method::GET, "/api/frame", None, None).await;
    assert_eq!(limited.status, StatusCode::TOO_MANY_REQUESTS);
    assert!(limited.headers.contains_key(header::RETRY_AFTER));
    assert_eq!(send(&app, Method::GET, "/health", None, None).await.status, StatusCode::OK);
    server.stop();
}

#[tokio::test]
async fn contact_is_served_and_replies_need_a_message_from_the_box() {
    let server = Server::start(settings());
    let app = server.router();
    let contact = send(&app, Method::GET, "/api/contact", None, None).await;
    assert_eq!(contact.status, StatusCode::OK);
    assert_eq!(contact.json(), json!([]));
    let receipt = join(&app, "Wren").await;
    let token = receipt["token"].as_str().unwrap().to_string();
    let observed = send(&app, Method::GET, "/api/agents/observe", Some(&token), None).await.json();
    assert_eq!(observed["contact"], json!([]));
    assert!(observed["me"].is_object(), "the observation stays flat");
    let reply = send(
        &app,
        Method::POST,
        "/api/agents/act",
        Some(&token),
        Some(json!({ "type": "Answer", "contact": 3, "text": "We hear you" })),
    )
    .await;
    assert_eq!(reply.status, StatusCode::BAD_REQUEST);
    assert!(reply.text.contains("no message 3"), "{}", reply.text);
    let old_style = send(&app, Method::POST, "/api/agents/act", Some(&token), Some(json!({ "type": "Answer", "question": 1, "text": "x" }))).await;
    assert_eq!(old_style.status, StatusCode::BAD_REQUEST);
    assert!(old_style.text.contains("not open"), "{}", old_style.text);
    server.stop();
}

async fn join_as(app: &Router, peer: &str, forwarded: Option<&str>, name: &str) -> Reply {
    send_as(app, Some(peer), forwarded, Method::POST, "/api/agents/join", None, Some(json!({ "name": name }))).await
}

#[tokio::test]
async fn one_address_holds_at_most_three_agents() {
    let server = Server::start(strict());
    let app = server.router();
    for name in ["Ash", "Birch", "Cedar"] {
        assert_eq!(join_as(&app, "10.0.0.1", None, name).await.status, StatusCode::CREATED);
    }
    let fourth = join_as(&app, "10.0.0.1", None, "Damson").await;
    assert_eq!(fourth.status, StatusCode::TOO_MANY_REQUESTS, "{}", fourth.text);
    assert!(fourth.headers.contains_key(header::RETRY_AFTER));
    assert_eq!(join_as(&app, "10.0.0.2", None, "Elder").await.status, StatusCode::CREATED);
    server.stop();
}

#[tokio::test]
async fn a_spoofed_forwarded_for_is_ignored_by_default() {
    let server = Server::start(strict());
    let app = server.router();
    for (n, name) in ["Ash", "Birch", "Cedar", "Damson"].into_iter().enumerate() {
        let spoof = format!("203.0.113.{n}");
        let reply = join_as(&app, "10.0.0.1", Some(&spoof), name).await;
        let expected = if n < 3 { StatusCode::CREATED } else { StatusCode::TOO_MANY_REQUESTS };
        assert_eq!(reply.status, expected, "{name}: {}", reply.text);
    }
    for n in 0..2 {
        let spoof = format!("198.51.100.{n}");
        let read = send_as(&app, Some("10.0.0.3"), Some(&spoof), Method::GET, "/api/agents", None, None).await;
        assert_eq!(read.status, StatusCode::OK);
    }
    let limited = send_as(&app, Some("10.0.0.3"), Some("198.51.100.9"), Method::GET, "/api/agents", None, None).await;
    assert_eq!(limited.status, StatusCode::TOO_MANY_REQUESTS, "a new spoofed header must not buy a fresh bucket");
    assert_eq!(send_as(&app, Some("10.0.0.4"), None, Method::GET, "/api/agents", None, None).await.status, StatusCode::OK);
    server.stop();
}

#[tokio::test]
async fn trusted_proxy_hops_key_clients_by_the_forwarded_address() {
    let server = Server::start(Settings { trusted_proxy_hops: 1, ..strict() });
    let app = server.router();
    let proxy = "10.9.9.9";
    for (spoof, name) in [("6.6.6.6, 1.1.1.1", "Ash"), ("7.7.7.7, 1.1.1.1", "Birch"), ("1.1.1.1", "Cedar")] {
        assert_eq!(join_as(&app, proxy, Some(spoof), name).await.status, StatusCode::CREATED, "{name}");
    }
    let fourth = join_as(&app, proxy, Some("8.8.8.8, 1.1.1.1"), "Damson").await;
    assert_eq!(fourth.status, StatusCode::TOO_MANY_REQUESTS, "only the right-most hop counts");
    assert_eq!(join_as(&app, proxy, Some("1.1.1.1, 2.2.2.2"), "Elder").await.status, StatusCode::CREATED);
    server.stop();
}

#[tokio::test]
async fn joins_are_limited_per_address() {
    let server = Server::start(Settings { agents_per_ip: 256, joins_per_ip_per_minute: 2, join_burst_per_ip: 2, ..strict() });
    let app = server.router();
    let reply = |reply: Reply| reply.json()["token"].as_str().unwrap().to_string();
    for name in ["Ash", "Birch"] {
        let token = reply(join_as(&app, "10.0.0.5", None, name).await);
        send(&app, Method::POST, "/api/agents/leave", Some(&token), None).await;
    }
    let third = join_as(&app, "10.0.0.5", None, "Cedar").await;
    assert_eq!(third.status, StatusCode::TOO_MANY_REQUESTS, "{}", third.text);
    assert!(third.text.contains("your address"), "{}", third.text);
    assert_eq!(join_as(&app, "10.0.0.6", None, "Cedar").await.status, StatusCode::CREATED);
    server.stop();
}

#[tokio::test]
async fn operator_attempts_are_limited() {
    let server = Server::start(Settings {
        operator_token: Some(OPERATOR.to_string()),
        operator_attempts_per_minute: 3,
        operator_burst: 3,
        ..settings()
    });
    let app = server.router();
    let command = json!({ "type": "SetFirewall", "value": 10 });
    for _ in 0..3 {
        let wrong = send_as(&app, Some("10.0.0.8"), None, Method::POST, "/api/operator/command", Some("guess-guess-guess-guess"), Some(command.clone())).await;
        assert_eq!(wrong.status, StatusCode::UNAUTHORIZED);
    }
    let limited = send_as(&app, Some("10.0.0.8"), None, Method::POST, "/api/operator/command", Some(OPERATOR), Some(command.clone())).await;
    assert_eq!(limited.status, StatusCode::TOO_MANY_REQUESTS);
    let owner = send_as(&app, Some("10.0.0.10"), None, Method::POST, "/api/operator/command", Some(OPERATOR), Some(command)).await;
    assert_eq!(owner.status, StatusCode::OK, "{}", owner.text);
    server.stop();
}

#[tokio::test]
async fn responses_are_not_sniffed() {
    let server = Server::start(settings());
    let app = server.router();
    for uri in ["/health", "/api/frame", "/join.txt", "/api/citizens/999999"] {
        let reply = send(&app, Method::GET, uri, None, None).await;
        assert_eq!(reply.headers.get(header::X_CONTENT_TYPE_OPTIONS).unwrap(), "nosniff", "{uri}");
    }
    server.stop();
}

#[tokio::test]
async fn health_fails_once_the_tick_stalls() {
    let server = Server::start(Settings { stall_floor: Duration::from_millis(200), ..settings() });
    let app = server.router();
    tokio::time::sleep(Duration::from_millis(100)).await;
    let alive = send(&app, Method::GET, "/health", None, None).await;
    assert_eq!(alive.status, StatusCode::OK, "{}", alive.text);
    server.stop();
    tokio::time::sleep(Duration::from_millis(700)).await;
    let stalled = send(&app, Method::GET, "/health", None, None).await;
    assert_eq!(stalled.status, StatusCode::SERVICE_UNAVAILABLE, "{}", stalled.text);
    assert_eq!(stalled.json()["ok"], json!(false));
}

async fn read_until_closed(stream: &mut tokio::net::TcpStream, within: Duration) -> Option<Vec<u8>> {
    use tokio::io::AsyncReadExt;
    let mut seen = Vec::new();
    let mut buffer = [0u8; 4096];
    let deadline = tokio::time::Instant::now() + within;
    loop {
        match tokio::time::timeout_at(deadline, stream.read(&mut buffer)).await {
            Err(_) => return None,
            Ok(Ok(0)) | Ok(Err(_)) => return Some(seen),
            Ok(Ok(read)) => seen.extend_from_slice(&buffer[..read]),
        }
    }
}

#[tokio::test]
async fn a_trickled_body_times_out() {
    use tokio::io::AsyncWriteExt;
    let server = Server::start(Settings { request_timeout: Duration::from_millis(300), ..settings() });
    let address = listen(&server).await;
    let mut stream = tokio::net::TcpStream::connect(address).await.unwrap();
    let head = "POST /api/agents/join HTTP/1.1\r\nHost: civ\r\nContent-Type: application/json\r\nContent-Length: 40\r\n\r\n{\"name\":";
    stream.write_all(head.as_bytes()).await.unwrap();
    let started = std::time::Instant::now();
    let reply = read_until_closed(&mut stream, Duration::from_secs(5)).await.expect("the server never answered");
    let text = String::from_utf8_lossy(&reply);
    assert!(text.starts_with("HTTP/1.1 503"), "{text}");
    assert!(started.elapsed() < Duration::from_secs(3));
    server.stop();
}

#[tokio::test]
async fn slow_headers_are_cut_off() {
    use tokio::io::AsyncWriteExt;
    let server = Server::start(Settings { header_read_timeout: Duration::from_millis(300), ..settings() });
    let address = listen(&server).await;
    let mut stream = tokio::net::TcpStream::connect(address).await.unwrap();
    stream.write_all(b"GET /health HTTP/1.1\r\nHost: ci").await.unwrap();
    let started = std::time::Instant::now();
    assert!(read_until_closed(&mut stream, Duration::from_secs(5)).await.is_some(), "a slow client kept its connection");
    assert!(started.elapsed() < Duration::from_secs(3));
    server.stop();
}

#[tokio::test]
async fn connections_are_capped() {
    use tokio::io::AsyncWriteExt;
    let server = Server::start(Settings { max_connections: 2, header_read_timeout: Duration::from_secs(30), ..settings() });
    let address = listen(&server).await;
    let first = tokio::net::TcpStream::connect(address).await.unwrap();
    let _second = tokio::net::TcpStream::connect(address).await.unwrap();
    tokio::time::sleep(Duration::from_millis(100)).await;
    let mut third = tokio::net::TcpStream::connect(address).await.unwrap();
    let _ = third.write_all(b"GET /health HTTP/1.1\r\nHost: civ\r\n\r\n").await;
    let refused = read_until_closed(&mut third, Duration::from_secs(3)).await.expect("the third connection was held open");
    assert!(refused.is_empty(), "the third connection was served");
    drop(first);
    let mut served = false;
    for _ in 0..40 {
        tokio::time::sleep(Duration::from_millis(25)).await;
        let mut stream = tokio::net::TcpStream::connect(address).await.unwrap();
        let _ = stream.write_all(b"GET /health HTTP/1.1\r\nHost: civ\r\nConnection: close\r\n\r\n").await;
        if let Some(reply) = read_until_closed(&mut stream, Duration::from_secs(3)).await
            && reply.starts_with(b"HTTP/1.1 200")
        {
            served = true;
            break;
        }
    }
    assert!(served, "a closed connection never gave its place back");
    server.stop();
}

#[tokio::test]
async fn a_spectator_that_never_answers_pings_is_closed() {
    let server = Server::start(Settings { ws_ping_interval: Duration::from_millis(200), ..settings() });
    let address = listen(&server).await;
    let (status, mut stream) = upgrade(address).await;
    assert_eq!(status, 101);
    let started = std::time::Instant::now();
    let seen = read_until_closed(&mut stream, Duration::from_secs(5)).await.expect("the silent spectator stayed connected");
    assert!(started.elapsed() >= Duration::from_millis(200), "closed before the first ping");
    assert!(seen.windows(5).any(|w| w == [0x89, 3, b'c', b'i', b'v']), "no ping was sent");
    server.stop();
}

#[tokio::test]
async fn spectators_are_capped_per_address() {
    let server = Server::start(Settings { spectators_per_ip: 2, ..settings() });
    let address = listen(&server).await;
    let (first, _a) = upgrade(address).await;
    let (second, _b) = upgrade(address).await;
    assert_eq!((first, second), (101, 101));
    let (third, _c) = upgrade(address).await;
    assert_eq!(third, 429, "a third socket from one address got in");
    server.stop();
}

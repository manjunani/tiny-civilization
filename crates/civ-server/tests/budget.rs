use axum::body::{Body, to_bytes};
use axum::http::{Method, Request, StatusCode, header};
use civ_server::{Server, Settings};
use hyper::body::Incoming;
use hyper::server::conn::http1;
use hyper_util::rt::TokioIo;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt, DuplexStream};
use tokio::time::{Duration, Instant};
use tower::ServiceExt;

const MB: u64 = 1024 * 1024;
const TEXT: u8 = 0x1;
const CLOSE: u8 = 0x8;

fn settings() -> Settings {
    Settings {
        seed: 11,
        ticks_per_second: 1,
        spectator_fps: 1,
        agents_per_ip: 16,
        spectators_per_ip: 16,
        reads_per_ip_per_second: 10_000,
        read_burst_per_ip: 10_000,
        joins_per_ip_per_minute: 6000,
        join_burst_per_ip: 100,
        ws_ping_interval: Duration::from_secs(86_400),
        egress_budget_mb_per_day: 1,
        ..Settings::default()
    }
}

async fn call(server: &Server, method: Method, uri: &str, token: Option<&str>, body: Option<Value>) -> (StatusCode, Option<String>, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(token) = token {
        builder = builder.header(header::AUTHORIZATION, format!("Bearer {token}"));
    }
    let request = match body {
        Some(body) => builder.header(header::CONTENT_TYPE, "application/json").body(Body::from(body.to_string())).unwrap(),
        None => builder.body(Body::empty()).unwrap(),
    };
    let response = server.router().oneshot(request).await.unwrap();
    let status = response.status();
    let retry_after = response.headers().get(header::RETRY_AFTER).and_then(|value| value.to_str().ok()).map(str::to_string);
    let bytes = to_bytes(response.into_body(), 1 << 24).await.unwrap();
    (status, retry_after, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}

async fn spectator(server: &Server) -> DuplexStream {
    let (mut client, far) = tokio::io::duplex(1 << 16);
    let app = server.router();
    tokio::spawn(async move {
        let service = hyper::service::service_fn(move |request: Request<Incoming>| app.clone().oneshot(request.map(Body::new)));
        let _ = http1::Builder::new().serve_connection(TokioIo::new(far), service).with_upgrades().await;
    });
    let request = "GET /ws HTTP/1.1\r\nHost: civ.test\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
                   Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n";
    client.write_all(request.as_bytes()).await.unwrap();
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        client.read_exact(&mut byte).await.unwrap();
        head.push(byte[0]);
    }
    let head = String::from_utf8_lossy(&head);
    assert!(head.starts_with("HTTP/1.1 101"), "{head}");
    client
}

async fn next_message(stream: &mut DuplexStream) -> (u8, Vec<u8>) {
    let mut head = [0u8; 2];
    stream.read_exact(&mut head).await.unwrap();
    let opcode = head[0] & 0x0f;
    let length = match head[1] & 0x7f {
        126 => u64::from(stream.read_u16().await.unwrap()),
        127 => stream.read_u64().await.unwrap(),
        short => u64::from(short),
    };
    let mut payload = vec![0u8; usize::try_from(length).unwrap()];
    stream.read_exact(&mut payload).await.unwrap();
    (opcode, payload)
}

fn masked_text(payload: &[u8]) -> Vec<u8> {
    let mask = [0x1a, 0x2b, 0x3c, 0x4d];
    let mut frame = vec![0x81, 0x80 | u8::try_from(payload.len()).unwrap()];
    frame.extend(mask);
    frame.extend(payload.iter().enumerate().map(|(index, byte)| byte ^ mask[index % 4]));
    frame
}

async fn notice(stream: &mut DuplexStream, mut on_frame: impl FnMut(&mut Vec<Vec<u8>>)) -> (Value, Instant) {
    loop {
        let (opcode, payload) = next_message(stream).await;
        assert_ne!(opcode, CLOSE, "the socket closed without a notice");
        if opcode != TEXT {
            continue;
        }
        let message: Value = serde_json::from_slice(&payload).unwrap();
        if message["type"] == json!("notice") {
            return (message, Instant::now());
        }
        let mut outgoing = Vec::new();
        on_frame(&mut outgoing);
        for frame in outgoing {
            stream.write_all(&frame).await.unwrap();
        }
    }
}

#[tokio::test(start_paused = true)]
async fn an_idle_spectator_is_told_why_and_let_go_after_fifteen_minutes() {
    let server = Server::start(settings());
    let opened = Instant::now();
    let mut socket = spectator(&server).await;
    let (message, at) = notice(&mut socket, |_| {}).await;
    assert_eq!(message["reason"], json!("idle"));
    assert_eq!(message["message"], json!("disconnected after 15 minutes to save bandwidth; reload to watch again"));
    let waited = at - opened;
    assert!(waited >= Duration::from_secs(15 * 60) && waited < Duration::from_secs(15 * 60 + 3), "{waited:?}");
    let (opcode, _) = next_message(&mut socket).await;
    assert_eq!(opcode, CLOSE);
    server.stop();
}

#[tokio::test(start_paused = true)]
async fn a_spectator_who_touches_the_page_stays_longer() {
    let server = Server::start(settings());
    let opened = Instant::now();
    let mut socket = spectator(&server).await;
    let (opcode, _) = next_message(&mut socket).await;
    assert_eq!(opcode, TEXT);
    tokio::time::advance(Duration::from_secs(10 * 60)).await;
    assert!(Instant::now() - opened >= Duration::from_secs(10 * 60));
    socket.write_all(&masked_text(br#"{"type":"active"}"#)).await.unwrap();
    let nudged = Instant::now();
    let (message, at) = notice(&mut socket, |_| {}).await;
    assert_eq!(message["reason"], json!("idle"));
    let waited = at - nudged;
    assert!(waited >= Duration::from_secs(15 * 60) && waited < Duration::from_secs(15 * 60 + 3), "{waited:?}");
    server.stop();
}

#[tokio::test(start_paused = true)]
async fn a_watching_spectator_is_let_go_when_the_day_runs_out() {
    let server = Server::start(settings());
    let mut socket = spectator(&server).await;
    let (opcode, _) = next_message(&mut socket).await;
    assert_eq!(opcode, TEXT);
    let spent = Instant::now();
    server.state.egress.record(MB);
    let (message, at) = notice(&mut socket, |_| {}).await;
    assert_eq!(message["reason"], json!("budget"));
    assert_eq!(message["message"], json!("daily bandwidth budget reached, back tomorrow (UTC)"));
    assert!(at - spent <= Duration::from_secs(2), "{:?}", at - spent);
    server.stop();
}

#[tokio::test]
async fn a_spent_budget_refuses_joins_and_views_but_agents_keep_playing() {
    let server = Server::start(settings());
    let (status, _, joined) = call(&server, Method::POST, "/api/agents/join", None, Some(json!({ "name": "Wren" }))).await;
    assert_eq!(status, StatusCode::CREATED, "{joined}");
    let token = joined["token"].as_str().unwrap().to_string();

    let (_, _, health) = call(&server, Method::GET, "/health", None, None).await;
    assert!(health.get("egress").is_none(), "the budget is not public: {health}");
    assert_eq!(server.state.egress.usage().level, civ_server::budget::Level::Open);
    server.state.egress.record(MB * 4 / 5 + 1);
    assert_eq!(server.state.egress.usage().level, civ_server::budget::Level::Throttled);
    server.state.egress.record(MB);
    let (status, _, health) = call(&server, Method::GET, "/health", None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(health["ok"], json!(true));
    assert_eq!(server.state.egress.usage().level, civ_server::budget::Level::Exhausted);

    let (status, retry_after, refused) = call(&server, Method::POST, "/api/agents/join", None, Some(json!({ "name": "Moss" }))).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(refused["error"], json!("daily bandwidth budget reached, back tomorrow (UTC)"));
    assert_eq!(refused["reason"], json!("budget"));
    let wait: u64 = retry_after.unwrap().parse().unwrap();
    assert!((1..=86_400).contains(&wait));

    for view in ["/api/world", "/api/frame", "/api/chronicle", "/api/agents", "/api/contact"] {
        let (status, _, body) = call(&server, Method::GET, view, None, None).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE, "{view}");
        assert_eq!(body["reason"], json!("budget"), "{view}");
    }
    let banner = server.router().oneshot(Request::get("/").body(Body::empty()).unwrap()).await.unwrap();
    assert_eq!(banner.status(), StatusCode::OK);
    let text = String::from_utf8(to_bytes(banner.into_body(), 1 << 16).await.unwrap().to_vec()).unwrap();
    assert!(text.contains("bandwidth: exhausted"), "{text}");
    assert!(!text.contains("MB"), "{text}");
    let (status, _, _) = call(&server, Method::GET, "/join.txt", None, None).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE, "join.txt is useless while joins are refused");

    let (status, _, _) = call(&server, Method::GET, "/api/agents/observe", Some(&token), None).await;
    assert_eq!(status, StatusCode::OK);
    let (status, _, _) = call(&server, Method::POST, "/api/agents/act", Some(&token), Some(json!({ "type": "Rest" }))).await;
    assert_eq!(status, StatusCode::OK);
    server.stop();
}

#[tokio::test]
async fn a_spent_budget_refuses_new_spectator_sockets_with_a_503() {
    let server = Server::start(settings());
    server.state.egress.record(MB);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(civ_server::serve(listener, server.router(), server.connection_limits(), std::future::pending()));
    let mut stream = tokio::net::TcpStream::connect(address).await.unwrap();
    let request = format!(
        "GET /ws HTTP/1.1\r\nHost: {address}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
         Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut reply = Vec::new();
    let mut chunk = [0u8; 1024];
    while !String::from_utf8_lossy(&reply).contains("(UTC)") {
        match tokio::time::timeout(Duration::from_secs(5), stream.read(&mut chunk)).await {
            Ok(Ok(read)) if read > 0 => reply.extend_from_slice(&chunk[..read]),
            _ => break,
        }
    }
    let reply = String::from_utf8_lossy(&reply);
    assert!(reply.starts_with("HTTP/1.1 503"), "{reply}");
    assert!(reply.contains("daily bandwidth budget reached, back tomorrow (UTC)"), "{reply}");
    let before = server.state.egress.usage().bytes_today;
    assert!(before > MB, "the refusal itself was counted");
    server.stop();
}

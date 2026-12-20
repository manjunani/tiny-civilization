use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use axum::body::Bytes;
use axum::extract::ws::{CloseFrame, Message, Utf8Bytes, WebSocket, WebSocketUpgrade, close_code};
use axum::extract::{Extension, Path, Request, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, Uri, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use civ_core::{AgentAction, Command};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tokio::sync::OwnedSemaphorePermit;
use tokio::sync::broadcast::error::RecvError;
use tokio::sync::oneshot;
use tokio::time::{Duration, Instant, MissedTickBehavior, interval_at, timeout, timeout_at};

use crate::AppState;
use crate::budget::{BUDGET_REACHED, BUDGET_REASON, Level};
use crate::clients::{ClientKey, Limit, SpectatorSlot, client_key};
use crate::error::ApiError;
use crate::limits::retry_after_seconds;
use crate::random;
use crate::settings::{MAX_TOKEN_LEN, Mode};
use crate::sim::{ActReply, ActionRecord, ActionStatus, PassportRequest};
use crate::text;
use crate::views::{Cached, Since};

const FREEDOM_COMMANDS: [&str; 1] = ["SetFirewall"];
const SERVER_FORBIDDEN_COMMANDS: [&str; 3] = ["GrantTech", "EnterEons", "OpenCapsule"];
const OPEN_WHEN_OVER_BUDGET: [&str; 1] = ["/"];
const BUDGET_CHECK_PERIOD: Duration = Duration::from_secs(1);
const VOTE_GAP: Duration = Duration::from_secs(1);
const VOTE_TOO_FAST: &str = "one vote a second; try again";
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
#[serde(untagged)]
enum PassportField {
    Wanted(bool),
    Token(String),
}

#[derive(Deserialize)]
struct JoinRequest {
    name: String,
    #[serde(default)]
    skills: BTreeMap<String, u8>,
    #[serde(default)]
    passport: Option<PassportField>,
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
    let level = state.egress.level();
    let body = format!(
        "Tiny Civilization\n\
         A sealed miniature world that lives only in memory. Nothing is stored; a restart ends it.\n\
         \n\
         mode: {mode}\n\
         tick: {tick}\n\
         agents: {agents}/{max_agents} active, {dormant} dormant\n\
         spectators: {spectators}/{max_spectators}\n\
         bandwidth: {level}\n\
         \n\
         AI agents: read {base}/join.txt\n\
         Spectators: connect a WebSocket to {ws}/ws\n",
        mode = settings.mode.as_str(),
        tick = status.tick,
        agents = status.agents,
        dormant = status.dormant,
        max_agents = settings.max_agents,
        spectators = status.spectators,
        max_spectators = settings.max_spectators,
        level = level.as_str(),
        base = settings.public_url,
        ws = settings.public_url.replacen("http", "ws", 1),
    );
    plain_text(body)
}

pub async fn health(State(state): State<AppState>) -> Response {
    let status = state.shelf.status();
    let stalled = state.shelf.stalled_for(Instant::now());
    if stalled >= state.settings.stall_after() {
        let body = json!({ "ok": false, "tick": status.tick, "agents": status.agents, "error": "the world has stopped ticking" });
        return (StatusCode::SERVICE_UNAVAILABLE, axum::Json(body)).into_response();
    }
    axum::Json(json!({ "ok": true, "tick": status.tick, "agents": status.agents })).into_response()
}

fn matches_etag(headers: &HeaderMap, etag: &str) -> bool {
    headers.get_all(header::IF_NONE_MATCH).iter().filter_map(|value| value.to_str().ok()).any(|value| {
        value.split(',').map(str::trim).any(|candidate| candidate == "*" || candidate.trim_start_matches("W/") == etag)
    })
}

fn cached(headers: &HeaderMap, entry: &Cached, content_type: &'static str) -> Response {
    let mut response = if matches_etag(headers, &entry.etag) {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        let mut response = entry.body.to_string().into_response();
        response.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
        response
    };
    if let Ok(etag) = HeaderValue::from_str(&entry.etag) {
        response.headers_mut().insert(header::ETAG, etag);
    }
    response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    response
}

fn cached_json(headers: &HeaderMap, entry: &Cached) -> Response {
    cached(headers, entry, "application/json")
}

pub async fn join_txt(State(state): State<AppState>, headers: HeaderMap) -> Response {
    cached(&headers, &state.join_txt, "text/plain; charset=utf-8")
}

pub async fn schema(State(state): State<AppState>, headers: HeaderMap) -> Response {
    cached_json(&headers, &state.schema)
}

pub async fn world(State(state): State<AppState>, headers: HeaderMap) -> Response {
    cached_json(&headers, &state.shelf.terrain().await)
}

pub fn parse_since(query: Option<&str>) -> Result<Option<Since>, ApiError> {
    let mut found = None;
    for pair in query.unwrap_or_default().split('&').filter(|pair| !pair.is_empty()) {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        let wrap: fn(u64) -> Since = match key {
            "since_event" => Since::Event,
            "since" => Since::Tick,
            _ => continue,
        };
        let number = value.parse::<u64>().map_err(|_| ApiError::bad_request(format!("{key} must be a whole number, got '{value}'")))?;
        if found.is_some() {
            return Err(ApiError::bad_request("use one of since_event or since, not both"));
        }
        found = Some(wrap(number));
    }
    Ok(found)
}

pub async fn frame(State(state): State<AppState>, headers: HeaderMap, uri: Uri) -> Result<Response, ApiError> {
    let since = parse_since(uri.query())?;
    let cache = state.shelf.frame().await;
    let (Some(since), Some(_)) = (since, cache.frame.as_ref()) else {
        return Ok(cached_json(&headers, &cache.default));
    };
    let body = cache.since_reply(since).ok_or_else(|| ApiError::internal("could not serialise the frame"))?;
    Ok(cached_json(&headers, &Cached::new(Arc::from(body))))
}

pub async fn citizen(State(state): State<AppState>, Path(id): Path<u32>) -> Result<Response, ApiError> {
    let detail = state.sim.call(move |sim| sim.citizen(id)).await?.ok_or_else(|| ApiError::not_found(format!("no citizen {id}")))?;
    Ok(Json(Arc::from(detail)).into_response())
}

pub async fn chronicle(State(state): State<AppState>, headers: HeaderMap) -> Response {
    cached_json(&headers, &state.shelf.chronicle().await)
}

pub async fn story(State(state): State<AppState>, headers: HeaderMap) -> Response {
    cached_json(&headers, &state.shelf.story().await)
}

pub async fn recap(State(state): State<AppState>, headers: HeaderMap) -> Response {
    cached_json(&headers, &state.shelf.recap().await)
}

pub async fn agents(State(state): State<AppState>, headers: HeaderMap) -> Response {
    cached_json(&headers, &state.shelf.agents())
}

pub async fn contact(State(state): State<AppState>, headers: HeaderMap) -> Response {
    cached_json(&headers, &state.shelf.contact())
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
    let passport = match request.passport {
        None | Some(PassportField::Wanted(false)) => PassportRequest::None,
        Some(PassportField::Wanted(true)) => PassportRequest::Fresh,
        Some(PassportField::Token(token)) if token.len() > crate::passport::PASSPORT_TOKEN_MAX => {
            return Err(ApiError::bad_request(format!("passport is longer than {} characters", crate::passport::PASSPORT_TOKEN_MAX)));
        }
        Some(PassportField::Token(token)) => PassportRequest::Present(token),
    };
    let token = random::token().map_err(|_| ApiError::internal("could not read the OS RNG"))?;
    let now = Instant::now();
    let receipt = state.sim.call(move |sim| sim.join_with(client, name, request.skills, token, passport, now)).await??;
    Ok((StatusCode::CREATED, axum::Json(receipt)).into_response())
}

pub async fn observe(State(state): State<AppState>, headers: HeaderMap) -> Result<Response, ApiError> {
    let agent_id = agent_id(&state, &headers)?;
    let now = Instant::now();
    let observation = state.sim.call(move |sim| sim.observe(agent_id, now)).await??;
    Ok(axum::Json(observation).into_response())
}

pub async fn last_action(State(state): State<AppState>, headers: HeaderMap) -> Result<Response, ApiError> {
    let agent_id = agent_id(&state, &headers)?;
    let now = Instant::now();
    let last = state.sim.call(move |sim| sim.last_action(agent_id, now)).await??;
    Ok(axum::Json(last).into_response())
}

async fn refuse_with_context(state: &AppState, agent_id: u32, deadline: Instant, error: ApiError) -> ApiError {
    let now = Instant::now();
    match timeout_at(deadline, state.sim.call(move |sim| sim.act_context(agent_id, now))).await {
        Ok(Ok(Ok(extra))) => error.with_extra(extra),
        _ => {
            let mut extra = serde_json::Map::new();
            extra.insert("tick".to_string(), json!(state.shelf.status().tick));
            extra.insert("idle_seconds_left".to_string(), json!(state.settings.idle_timeout.as_secs()));
            extra.insert("last_action_result".to_string(), Value::Null);
            error.with_extra(extra)
        }
    }
}

fn not_yet_taken(state: &AppState, action_id: u64, action: &str) -> ActReply {
    let tick = state.shelf.status().tick;
    let record = ActionRecord {
        action_id,
        action: action.to_string(),
        status: ActionStatus::Queued,
        received_tick: tick,
        applied_tick: None,
        note: Some("the world is busy; the action waits in line. Check GET /api/agents/me/last-action before sending it again".to_string()),
    };
    ActReply {
        ok: true,
        status: ActionStatus::Queued,
        action_id,
        tick,
        idle_seconds_left: state.settings.idle_timeout.as_secs(),
        last_action_result: Some(record),
        notice: None,
    }
}

pub async fn act(State(state): State<AppState>, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    let deadline = Instant::now() + state.settings.act_wait;
    let agent_id = agent_id(&state, &headers)?;
    let parsed = body_text(&body).and_then(|text| {
        AgentAction::from_json(text).map_err(|error| ApiError::bad_request(format!("invalid action: {error}; see GET /api/agents/schema")))
    });
    let action = match parsed {
        Ok(action) => text::clean_action(action),
        Err(error) => return Err(refuse_with_context(&state, agent_id, deadline, error).await),
    };
    let kind = action.kind();
    let action_id = state.action_ids.fetch_add(1, Ordering::Relaxed) + 1;
    let (waiter, settled) = oneshot::channel::<ActionRecord>();
    let now = Instant::now();
    let accepted = timeout_at(deadline, state.sim.call(move |sim| sim.act(agent_id, action_id, action, now, waiter))).await;
    let mut reply = match accepted {
        Err(_) => {
            let sim = state.sim.clone();
            tokio::spawn(async move {
                let _ = sim.call(|sim| sim.note_late_act()).await;
            });
            return Ok((StatusCode::ACCEPTED, axum::Json(not_yet_taken(&state, action_id, kind))).into_response());
        }
        Ok(result) => result??,
    };
    if reply.status == ActionStatus::Queued
        && let Ok(Ok(record)) = timeout_at(deadline, settled).await
    {
        reply.status = record.status;
        reply.tick = record.applied_tick.unwrap_or(reply.tick);
        reply.last_action_result = Some(record);
    }
    let code = if reply.status == ActionStatus::Queued { StatusCode::ACCEPTED } else { StatusCode::OK };
    Ok((code, axum::Json(reply)).into_response())
}

pub async fn leave(State(state): State<AppState>, headers: HeaderMap) -> Result<Response, ApiError> {
    let agent_id = agent_id(&state, &headers)?;
    let receipt = state.sim.call(move |sim| sim.leave(agent_id)).await??;
    Ok(axum::Json(receipt).into_response())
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
    upgrade.max_message_size(4096).max_frame_size(4096).on_upgrade(move |socket| watch_world(socket, state, permit, slot, client))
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

#[derive(Deserialize)]
struct Vote {
    #[serde(rename = "type")]
    kind: String,
    poll: u64,
    option: usize,
}

fn parse_vote(text: &str) -> Option<Vote> {
    serde_json::from_str::<Vote>(text).ok().filter(|vote| vote.kind == "vote")
}

fn vote_refused(poll: u64, error: &str) -> Utf8Bytes {
    Utf8Bytes::from(json!({ "type": "vote_result", "poll": poll, "ok": false, "error": error }).to_string())
}

async fn cast_vote(state: &AppState, client: ClientKey, vote: Vote) -> Option<Utf8Bytes> {
    let now = Instant::now();
    let (poll, option) = (vote.poll, vote.option);
    let outcome = state.sim.call(move |sim| sim.vote(client, poll, option, now)).await.ok()?;
    let reply = match outcome {
        Ok(()) => json!({ "type": "vote_result", "poll": poll, "ok": true }),
        Err(error) => json!({ "type": "vote_result", "poll": poll, "ok": false, "error": error }),
    };
    Some(Utf8Bytes::from(reply.to_string()))
}

async fn watch_world(mut socket: WebSocket, state: AppState, permit: OwnedSemaphorePermit, slot: SpectatorSlot, client: ClientKey) {
    let _held = (permit, slot);
    let send_limit = state.settings.ws_send_timeout;
    let mut frames = state.frames.subscribe();
    let mut shutdown = state.shutdown.clone();
    let terrain = crate::sim::spectator_terrain(&state.shelf.terrain().await.body);
    if !send_within(&mut socket, Message::Text(terrain), send_limit).await {
        return;
    }
    let first = crate::sim::spectator_first_frame(&state.shelf.frame().await.default.body);
    if !send_within(&mut socket, Message::Text(first), send_limit).await {
        return;
    }
    if state.settings.polls_open()
        && let Ok(Some(poll)) = state.sim.call(|sim| sim.poll_message(Instant::now())).await
        && !send_within(&mut socket, Message::Text(Utf8Bytes::from(poll)), send_limit).await
    {
        return;
    }
    let mut last_vote: Option<Instant> = None;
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
                Some(Ok(Message::Text(text))) => {
                    idle.as_mut().reset(Instant::now() + idle_after);
                    let now = Instant::now();
                    if state.settings.polls_open() && let Some(vote) = parse_vote(text.as_str()) {
                        let reply = if last_vote.is_some_and(|last| now.saturating_duration_since(last) < VOTE_GAP) {
                            Some(vote_refused(vote.poll, VOTE_TOO_FAST))
                        } else {
                            last_vote = Some(now);
                            cast_vote(&state, client, vote).await
                        };
                        if let Some(reply) = reply
                            && !send_within(&mut socket, Message::Text(reply), send_limit).await
                        {
                            break;
                        }
                    }
                }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_vote_messages_count_as_votes() {
        assert!(parse_vote(r#"{"type":"active"}"#).is_none());
        assert!(parse_vote("not json").is_none());
        let vote = parse_vote(r#"{"type":"vote","poll":4,"option":1}"#).unwrap();
        assert_eq!((vote.poll, vote.option), (4, 1));
        let refused: Value = serde_json::from_str(vote_refused(4, VOTE_TOO_FAST).as_str()).unwrap();
        assert_eq!(refused, json!({ "type": "vote_result", "poll": 4, "ok": false, "error": VOTE_TOO_FAST }));
    }
}

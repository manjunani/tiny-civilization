use std::collections::{BTreeMap, VecDeque};
use std::panic::AssertUnwindSafe;
use std::sync::Arc;

use axum::extract::ws::Utf8Bytes;
use civ_core::{AgentAction, Command, Config, Frame, Observation, Passport, World};
use serde::Serialize;
use serde_json::{Map, Value, json};
use tokio::sync::{broadcast, mpsc, oneshot, watch};
use tokio::time::{Duration, Instant, MissedTickBehavior, interval, interval_at};

use crate::budget::{BUDGET_REACHED, Egress, Level, MEBIBYTE};
use crate::clients::ClientKey;
use crate::contact::{ContactEntry, ContactRing, OBSERVE_CONTACT, REPLIES_PER_DAY, Reply, ReplyQuota};
use crate::error::ApiError;
use crate::settings::Settings;
use crate::tokens::TokenTable;
use crate::views::{FrameCache, Shelf, Status};

pub const JOIN_TXT_VERSION: u32 = 10;
pub const CROWD_SPECTATORS: usize = 10;
pub const SLOW_FRAME_PERIOD: Duration = Duration::from_secs(1);
pub const OVER_BUDGET_OBSERVE_PERIOD: Duration = Duration::from_secs(60);
pub const DORMANT_WARNING: Duration = Duration::from_secs(300);
pub const JOBS_AFTER_A_TICK: usize = 64;
pub const REPORT_PERIOD: Duration = Duration::from_secs(15 * 60);
pub const SESSIONS_PER_AGENT_SLOT: usize = 2;

type Job = Box<dyn FnOnce(&mut Sim) + Send>;

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum Outbound<'a> {
    Frame { frame: &'a Frame },
}

pub fn frame_period(base: Duration, spectators: usize, level: Level) -> Duration {
    if spectators > CROWD_SPECTATORS || level >= Level::Throttled { base.max(SLOW_FRAME_PERIOD) } else { base }
}

pub fn frame_due(last: Option<Instant>, now: Instant, period: Duration, base: Duration) -> bool {
    last.is_none_or(|last| now.saturating_duration_since(last) + base / 2 >= period)
}

pub fn spectator_frame(frame: &Frame) -> Option<Utf8Bytes> {
    serde_json::to_string(&Outbound::Frame { frame }).ok().map(Utf8Bytes::from)
}

pub fn spectator_terrain(terrain: &str) -> Utf8Bytes {
    Utf8Bytes::from(format!(r#"{{"type":"terrain","terrain":{terrain}}}"#))
}

pub fn spectator_first_frame(frame: &str) -> Utf8Bytes {
    Utf8Bytes::from(format!(r#"{{"type":"frame","frame":{frame},"first":true}}"#))
}

#[derive(Clone, Debug, Serialize)]
pub struct JoinReceipt {
    pub agent_id: u32,
    pub token: String,
    pub citizen_id: u32,
    pub join_txt_version: u32,
    pub idle_seconds_left: u64,
    pub dormant_token_hours: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub passport: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub passport_note: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PassportRequest {
    None,
    Fresh,
    Present(String),
}

#[derive(Clone, Debug, Serialize)]
pub struct LeaveReceipt {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub passport: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Presence {
    Active,
    Dormant,
}

#[derive(Clone, Debug, Serialize)]
pub struct AgentSummary {
    pub agent_id: u32,
    pub name: String,
    pub citizen_id: u32,
    pub joined_tick: u64,
    pub state: Presence,
}

#[derive(Clone, Copy, Debug, Default, Serialize)]
pub struct History {
    pub ever_joined: u64,
    pub last_left_tick: Option<u64>,
    pub last_left_year: Option<u64>,
}

#[derive(Clone, Debug, Serialize)]
pub struct AgentsView {
    pub present: Vec<AgentSummary>,
    pub active: usize,
    pub dormant: usize,
    pub history: History,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ActionStatus {
    Queued,
    Started,
    Failed,
    Rejected,
    Replaced,
    Dropped,
    Done,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ActionRecord {
    pub action_id: u64,
    pub action: String,
    pub status: ActionStatus,
    pub received_tick: u64,
    pub applied_tick: Option<u64>,
    pub note: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ActReply {
    pub ok: bool,
    pub status: ActionStatus,
    pub action_id: u64,
    pub tick: u64,
    pub idle_seconds_left: u64,
    pub last_action_result: Option<ActionRecord>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct LastAction {
    pub tick: u64,
    pub idle_seconds_left: u64,
    pub last_action_result: Option<ActionRecord>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
}

#[derive(Serialize)]
pub struct AgentObservation {
    #[serde(flatten)]
    pub observation: Observation,
    pub contact: Vec<ContactEntry>,
    pub idle_seconds_left: u64,
    pub idle_timeout_seconds: u64,
    pub last_action_result: Option<ActionRecord>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub passport: Option<String>,
}

#[derive(Clone, Copy, Debug, Default, Serialize)]
pub struct Counters {
    pub joins: u64,
    pub leaves: u64,
    pub dormancies: u64,
    pub wakes: u64,
    pub dormant_expired: u64,
    pub dormant_evicted: u64,
    pub acts: u64,
    pub acts_queued_late: u64,
    pub observes: u64,
    pub rate_limited: u64,
    pub operator_commands: u64,
    pub frames_sent: u64,
    pub contact_replies: u64,
    pub polls: u64,
    pub votes: u64,
}

struct Session {
    client: ClientKey,
    name: String,
    citizen_id: u32,
    joined_tick: u64,
    last_seen: Instant,
    acts: VecDeque<Instant>,
    observes: VecDeque<Instant>,
    last_observe: Option<Instant>,
    peeks: VecDeque<Instant>,
    last_peek: Option<Instant>,
    replies: ReplyQuota,
    dormant_since: Option<Instant>,
    warned: bool,
    last_action: Option<ActionRecord>,
    waiter: Option<(u64, oneshot::Sender<ActionRecord>)>,
    passport: Option<Passport>,
}

impl Session {
    fn presence(&self) -> Presence {
        if self.dormant_since.is_some() { Presence::Dormant } else { Presence::Active }
    }
}

pub struct Sim {
    world: World,
    settings: Arc<Settings>,
    sessions: BTreeMap<u32, Session>,
    next_agent_id: u32,
    watching: bool,
    frames: broadcast::Sender<Utf8Bytes>,
    counters: Counters,
    tokens: Arc<TokenTable>,
    shelf: Arc<Shelf>,
    contact: ContactRing,
    client_replies: BTreeMap<ClientKey, ReplyQuota>,
    egress: Arc<Egress>,
    last_broadcast: Option<Instant>,
    history: History,
    cold: crate::delta::ColdLists,
    passports: crate::passport::Passports,
    polls: crate::polls::Polls,
}

pub struct Wiring {
    pub settings: Arc<Settings>,
    pub frames: broadcast::Sender<Utf8Bytes>,
    pub shutdown: watch::Receiver<bool>,
    pub tokens: Arc<TokenTable>,
    pub shelf: Arc<Shelf>,
    pub egress: Arc<Egress>,
}

#[derive(Clone)]
pub struct SimHandle {
    jobs: mpsc::Sender<Job>,
}

impl SimHandle {
    pub async fn call<R, F>(&self, job: F) -> Result<R, ApiError>
    where
        F: FnOnce(&mut Sim) -> R + Send + 'static,
        R: Send + 'static,
    {
        let (reply, response) = oneshot::channel();
        let boxed: Job = Box::new(move |sim| {
            let _ = reply.send(job(sim));
        });
        self.jobs.send(boxed).await.map_err(|_| ApiError::unavailable("the world has stopped"))?;
        response.await.map_err(|_| ApiError::unavailable("the world has stopped"))
    }
}

pub fn world_config(settings: &Settings) -> Config {
    let wanted = serde_json::json!({
        "seed": settings.seed,
        "mode": settings.mode.as_str(),
        "map": settings.map,
        "start": settings.start,
        "auto_eons": false,
    });
    serde_json::from_value::<Config>(wanted).unwrap_or_else(|_| Config { seed: settings.seed, auto_eons: false, ..Config::default() })
}

impl Sim {
    fn new(wiring: Wiring) -> (Sim, watch::Receiver<bool>) {
        let Wiring { settings, frames, shutdown, tokens, shelf, egress } = wiring;
        let passports = crate::passport::Passports::new(settings.passport_key.bytes());
        let polls = crate::polls::Polls::new(Instant::now(), settings.poll_every);
        let sim = Sim {
            world: World::new(world_config(&settings)),
            settings,
            sessions: BTreeMap::new(),
            next_agent_id: 1,
            watching: false,
            frames,
            counters: Counters::default(),
            tokens,
            shelf,
            contact: ContactRing::default(),
            client_replies: BTreeMap::new(),
            egress,
            last_broadcast: None,
            history: History::default(),
            cold: crate::delta::ColdLists::default(),
            passports,
            polls,
        };
        (sim, shutdown)
    }
}

pub fn spawn(wiring: Wiring) -> SimHandle {
    let (mut sim, shutdown) = Sim::new(wiring);
    let (jobs, inbox) = mpsc::channel::<Job>(256);
    sim.publish_everything();
    let started = std::thread::Builder::new().name("civ-sim".to_string()).spawn(move || {
        let runtime = match tokio::runtime::Builder::new_current_thread().enable_time().build() {
            Ok(runtime) => runtime,
            Err(error) => {
                eprintln!("civ-server: could not start the simulation runtime: {error}");
                std::process::exit(71);
            }
        };
        let outcome = std::panic::catch_unwind(AssertUnwindSafe(|| runtime.block_on(run(sim, inbox, shutdown))));
        if outcome.is_err() {
            eprintln!("civ-server: the simulation panicked; exiting so the platform restarts the server");
            std::process::exit(70);
        }
    });
    if let Err(error) = started {
        eprintln!("civ-server: could not start the simulation thread: {error}");
        std::process::exit(71);
    }
    SimHandle { jobs }
}

async fn run(mut sim: Sim, mut inbox: mpsc::Receiver<Job>, mut shutdown: watch::Receiver<bool>) {
    let mut ticker = interval(sim.settings.tick_period());
    ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut broadcaster = interval(sim.settings.broadcast_period());
    broadcaster.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut sweeper = interval(sim.settings.sweep_period());
    sweeper.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut reporter = interval_at(Instant::now() + REPORT_PERIOD, REPORT_PERIOD);
    reporter.set_missed_tick_behavior(MissedTickBehavior::Skip);
    loop {
        tokio::select! {
            job = inbox.recv() => match job {
                Some(job) => job(&mut sim),
                None => break,
            },
            _ = ticker.tick() => {
                sim.step();
                for _ in 0..JOBS_AFTER_A_TICK {
                    match inbox.try_recv() {
                        Ok(job) => job(&mut sim),
                        Err(_) => break,
                    }
                }
            }
            _ = broadcaster.tick() => sim.broadcast_frame(Instant::now()),
            _ = sweeper.tick() => sim.sweep(Instant::now()),
            _ = reporter.tick() => sim.report(),
            changed = shutdown.changed() => {
                if changed.is_err() || *shutdown.borrow() {
                    break;
                }
            }
        }
    }
}

fn allow(window: &mut VecDeque<Instant>, now: Instant, limit: usize) -> bool {
    while window.front().is_some_and(|&at| now.saturating_duration_since(at) >= Duration::from_secs(1)) {
        window.pop_front();
    }
    if window.len() >= limit {
        return false;
    }
    window.push_back(now);
    true
}

fn json<T: Serialize>(value: &T) -> Option<Arc<str>> {
    serde_json::to_string(value).ok().map(Arc::from)
}

fn minutes(duration: Duration) -> String {
    civ_core::count((duration.as_secs() / 60).max(1), "minute", "minutes")
}

impl Sim {
    fn session(&mut self, agent_id: u32) -> Result<&mut Session, ApiError> {
        self.sessions.get_mut(&agent_id).ok_or_else(ApiError::unauthorized)
    }

    pub fn step(&mut self) {
        self.world.step();
        self.settle_actions();
        self.collect_contact();
        self.publish();
    }

    fn idle_seconds_left(&self, session: &Session, now: Instant) -> u64 {
        self.settings.idle_timeout.saturating_sub(now.saturating_duration_since(session.last_seen)).as_secs()
    }

    fn collect_contact(&mut self) {
        let fresh = self.world.contact_since(self.contact.last_id());
        if self.contact.absorb(fresh) {
            self.publish_contact();
        }
    }

    fn publish_contact(&self) {
        if let Some(text) = json(&self.contact.all()) {
            self.shelf.publish_contact(text);
        }
    }

    pub fn contact(&self) -> Vec<ContactEntry> {
        self.contact.all()
    }

    fn publish_everything(&mut self) {
        self.shelf.frame.want();
        self.shelf.chronicle.want();
        self.shelf.recap.want();
        self.shelf.story.want();
        self.shelf.terrain.want();
        self.publish_agents();
        self.publish();
    }

    fn publish(&mut self) {
        let tick = self.world.tick();
        let shelf = Arc::clone(&self.shelf);
        if shelf.frame.take_wanted() {
            let snapshot = self.world.snapshot();
            let cold = self.cold.observe(&snapshot);
            if let Some(cache) = FrameCache::with_cold(snapshot, cold) {
                shelf.frame.publish(tick, Arc::new(cache));
            }
        }
        if shelf.chronicle.take_wanted()
            && let Some(text) = json(&self.world.chronicle())
        {
            shelf.chronicle.publish(tick, crate::views::Cached::new(text));
        }
        if shelf.recap.take_wanted()
            && let Some(text) = json(&self.world.recap())
        {
            shelf.recap.publish(tick, crate::views::Cached::new(text));
        }
        if shelf.story.take_wanted()
            && let Some(text) = json(&self.world.story())
        {
            shelf.story.publish(tick, crate::views::Cached::new(text));
        }
        if shelf.terrain.take_wanted()
            && let Some(text) = json(&self.world.terrain())
        {
            shelf.publish_terrain(tick, text);
        }
        self.publish_status();
    }

    fn present(&self) -> (usize, usize) {
        let dormant = self.sessions.values().filter(|session| session.dormant_since.is_some()).count();
        (self.sessions.len() - dormant, dormant)
    }

    fn publish_status(&self) {
        let (agents, dormant) = self.present();
        self.shelf.publish_status(Status {
            tick: self.world.tick(),
            agents,
            dormant,
            spectators: self.frames.receiver_count(),
            counters: self.counters,
        });
    }

    fn publish_agents(&self) {
        if let Some(text) = json(&self.agents()) {
            self.shelf.publish_agents(text);
        }
    }

    fn announce(&self, message: Value) {
        if self.frames.receiver_count() > 0 {
            let _ = self.frames.send(Utf8Bytes::from(message.to_string()));
        }
    }

    fn sessions_changed(&self) {
        self.publish_agents();
        self.publish_status();
        self.announce(json!({ "type": "agents", "agents": self.agents() }));
    }

    fn agent_notice(&self, agent_id: u32, state: &str, seconds_left: Option<u64>) {
        let Some(session) = self.sessions.get(&agent_id) else {
            return;
        };
        let mut message = json!({
            "type": "agent_notice",
            "state": state,
            "agent_id": agent_id,
            "citizen_id": session.citizen_id,
            "name": session.name,
        });
        if let Some(seconds) = seconds_left {
            message["seconds_left"] = json!(seconds);
        }
        self.announce(message);
    }

    fn broadcast_frame(&mut self, now: Instant) {
        let spectators = self.frames.receiver_count();
        if spectators == 0 {
            self.watching = false;
            return;
        }
        let level = self.egress.level();
        if level == Level::Exhausted {
            return;
        }
        let base = self.settings.broadcast_period();
        if !frame_due(self.last_broadcast, now, frame_period(base, spectators, level), base) {
            return;
        }
        if !self.watching {
            let _ = self.world.frame();
            self.watching = true;
        }
        let frame = self.world.frame();
        self.last_broadcast = Some(now);
        if let Some(text) = self.cold.delta(&frame, now).map(Utf8Bytes::from)
            && self.frames.send(text).is_ok()
        {
            self.counters.frames_sent += 1;
        }
    }

    fn report(&self) {
        let usage = self.egress.usage();
        let (active, dormant) = self.present();
        let c = self.counters;
        eprintln!(
            "civ-server: tick {} | egress today {:.1} of {} MB ({}) | agents {active} active, {dormant} dormant | spectators {} | \
             joins {} leaves {} dormancies {} wakes {} expired {} evicted {} acts {} late {} observes {} limited {} frames {}",
            self.world.tick(),
            usage.bytes_today as f64 / MEBIBYTE as f64,
            usage.budget_bytes / MEBIBYTE,
            usage.level.as_str(),
            self.frames.receiver_count(),
            c.joins,
            c.leaves,
            c.dormancies,
            c.wakes,
            c.dormant_expired,
            c.dormant_evicted,
            c.acts,
            c.acts_queued_late,
            c.observes,
            c.rate_limited,
            c.frames_sent,
        );
    }

    pub fn citizen(&self, id: u32) -> Option<String> {
        self.world.inspect(id).and_then(|detail| serde_json::to_string(&detail).ok())
    }

    fn remove_agent(&mut self, agent_id: u32) -> bool {
        let session = self.sessions.remove(&agent_id);
        self.tokens.remove(agent_id);
        let Some(session) = session else {
            return false;
        };
        self.world.agent_leave(agent_id);
        if self.contact.withdraw(agent_id, &session.name) {
            self.publish_contact();
        }
        let tick = self.world.tick();
        let ticks_per_year = u64::from(self.world.config().ticks_per_year).max(1);
        self.history.last_left_tick = Some(tick);
        self.history.last_left_year = Some(tick / ticks_per_year + 1);
        self.announce(json!({ "type": "agent_notice", "state": "left", "agent_id": agent_id, "citizen_id": session.citizen_id }));
        true
    }

    fn touch(&mut self, agent_id: u32, now: Instant) -> Result<Option<String>, ApiError> {
        let (active, _) = self.present();
        let max_agents = self.settings.max_agents;
        let session = self.session(agent_id)?;
        if session.dormant_since.is_some() && active >= max_agents {
            self.counters.rate_limited += 1;
            return Err(ApiError::unavailable(format!(
                "the world is full ({max_agents} active agents); your citizen stays dormant until a place frees up; try again later"
            )));
        }
        session.last_seen = now;
        session.warned = false;
        let Some(since) = session.dormant_since.take() else {
            return Ok(None);
        };
        self.world.agent_wake(agent_id);
        self.counters.wakes += 1;
        self.agent_notice(agent_id, "returned", None);
        self.sessions_changed();
        Ok(Some(format!(
            "welcome back: you were dormant for {}; your citizen followed its own rule AI meanwhile and is yours again",
            minutes(now.saturating_duration_since(since))
        )))
    }

    pub fn sweep(&mut self, now: Instant) {
        let idle = self.settings.idle_timeout;
        let warn_after = idle.saturating_sub(DORMANT_WARNING);
        let ttl = self.settings.dormant_ttl;
        let mut warn = Vec::new();
        let mut doze = Vec::new();
        let mut expire = Vec::new();
        for (agent_id, session) in &self.sessions {
            match session.dormant_since {
                Some(since) if now.saturating_duration_since(since) >= ttl => expire.push(*agent_id),
                Some(_) => {}
                None => {
                    let quiet = now.saturating_duration_since(session.last_seen);
                    if quiet >= idle {
                        doze.push(*agent_id);
                    } else if !warn_after.is_zero() && quiet >= warn_after && !session.warned {
                        warn.push((*agent_id, idle.saturating_sub(quiet).as_secs()));
                    }
                }
            }
        }
        for (agent_id, seconds_left) in warn {
            if let Some(session) = self.sessions.get_mut(&agent_id) {
                session.warned = true;
            }
            self.agent_notice(agent_id, "dozing_soon", Some(seconds_left));
        }
        let changed = !doze.is_empty() || !expire.is_empty();
        for agent_id in doze {
            if let Some(session) = self.sessions.get_mut(&agent_id) {
                session.dormant_since = Some(now);
            }
            self.world.agent_sleep(agent_id);
            self.counters.dormancies += 1;
            self.agent_notice(agent_id, "dormant", Some(ttl.as_secs()));
        }
        for agent_id in expire {
            if self.remove_agent(agent_id) {
                self.counters.dormant_expired += 1;
            }
        }
        if changed {
            self.sessions_changed();
        }
        self.run_polls(now);
    }

    fn run_polls(&mut self, now: Instant) {
        if !self.settings.polls_open() {
            return;
        }
        if let Some(outcome) = self.polls.close_if_due(now, self.settings.poll_every, self.frames.receiver_count()) {
            let mut message = json!({ "type": "poll_result", "poll": outcome.id, "voters": outcome.voters, "winner": Value::Null, "applied": false });
            match outcome.winner {
                Some((power, votes)) => {
                    let applied = self.world.apply(Command::SkyDecided { power, votes, voters: outcome.voters });
                    message["winner"] = json!(power);
                    message["label"] = json!(power.label());
                    message["votes"] = json!(votes);
                    message["applied"] = json!(applied.is_ok());
                    message["note"] = json!(match applied {
                        Ok(()) => "the sky has decided".to_string(),
                        Err(error) => format!("the sky could not do it: {error}"),
                    });
                }
                None => message["note"] = json!("no choice won enough voices; the sky stayed silent"),
            }
            self.announce(message);
        }
        if self.polls.due(now) && self.frames.receiver_count() > 0 {
            let view = self.polls.open(now, self.settings.poll_length);
            self.counters.polls += 1;
            self.announce(json!({ "type": "poll", "poll": view }));
        } else if self.polls.take_announce(now)
            && let Some(view) = self.polls.view(now)
        {
            self.announce(json!({ "type": "poll", "poll": view }));
        }
    }

    pub fn vote(&mut self, client: ClientKey, poll: u64, option: usize, now: Instant) -> Result<(), String> {
        if !self.settings.polls_open() {
            return Err("sky polls are off on this server".to_string());
        }
        self.polls.vote(client, poll, option, now)?;
        self.counters.votes += 1;
        Ok(())
    }

    pub fn poll_message(&self, now: Instant) -> Option<String> {
        if !self.settings.polls_open() {
            return None;
        }
        self.polls.view(now).map(|view| json!({ "type": "poll", "poll": view }).to_string())
    }

    fn passport_for(&self, agent_id: u32) -> Option<String> {
        let session = self.sessions.get(&agent_id)?;
        let base = session.passport.as_ref()?;
        let (life, titles) = self.world.agent_life(agent_id)?;
        self.passports.sign(&base.with_life(&session.name, life, &titles))
    }

    fn settle_actions(&mut self) {
        let world = &self.world;
        let tick = world.tick();
        for (agent_id, session) in self.sessions.iter_mut() {
            let Some(record) = session.last_action.as_mut() else {
                continue;
            };
            if record.status != ActionStatus::Queued {
                continue;
            }
            match world.agent_pending(*agent_id) {
                Some(true) => continue,
                None => {
                    record.status = ActionStatus::Failed;
                    record.applied_tick = Some(tick);
                    record.note = Some("your citizen is gone".to_string());
                }
                Some(false) => match world.agent_outcome(*agent_id) {
                    Some(outcome) if outcome.tick >= record.received_tick && outcome.action == record.action => {
                        record.status = if outcome.started { ActionStatus::Started } else { ActionStatus::Failed };
                        record.applied_tick = Some(outcome.tick);
                        record.note = Some(outcome.note);
                    }
                    _ => {
                        record.status = ActionStatus::Dropped;
                        record.applied_tick = Some(tick);
                        record.note = Some("cleared before it ran: your citizen went dormant or died".to_string());
                    }
                },
            }
            if let Some((waiting_for, waiter)) = session.waiter.take()
                && waiting_for == record.action_id
            {
                let _ = waiter.send(record.clone());
            }
        }
    }

    pub fn agents(&self) -> AgentsView {
        let present: Vec<AgentSummary> = self
            .sessions
            .iter()
            .map(|(agent_id, session)| AgentSummary {
                agent_id: *agent_id,
                name: session.name.clone(),
                citizen_id: session.citizen_id,
                joined_tick: session.joined_tick,
                state: session.presence(),
            })
            .collect();
        let (active, dormant) = self.present();
        AgentsView { present, active, dormant, history: self.history }
    }

    fn oldest_dormant(&self, client: Option<ClientKey>) -> Option<u32> {
        self.sessions
            .iter()
            .filter(|(_, session)| client.is_none_or(|client| session.client == client))
            .filter_map(|(agent_id, session)| session.dormant_since.map(|since| (since, *agent_id)))
            .min()
            .map(|(_, agent_id)| agent_id)
    }

    fn evict(&mut self, agent_id: u32) {
        if self.remove_agent(agent_id) {
            self.counters.dormant_evicted += 1;
            self.sessions_changed();
        }
    }

    pub fn join(
        &mut self,
        client: ClientKey,
        name: String,
        skills: BTreeMap<String, u8>,
        token: String,
        now: Instant,
    ) -> Result<JoinReceipt, ApiError> {
        self.join_with(client, name, skills, token, PassportRequest::None, now)
    }

    pub fn join_with(
        &mut self,
        client: ClientKey,
        name: String,
        skills: BTreeMap<String, u8>,
        token: String,
        passport: PassportRequest,
        now: Instant,
    ) -> Result<JoinReceipt, ApiError> {
        let (presented, passport_note) = match &passport {
            PassportRequest::None => (None, None),
            PassportRequest::Fresh => (Some(Passport::new(&name)), None),
            PassportRequest::Present(token) => match self.passports.verify(token) {
                Ok(held) => (Some(held), None),
                Err(error) => (Some(Passport::new(&name)), Some(format!("passport not recognised ({error}); a fresh one was issued"))),
            },
        };
        let (active, _) = self.present();
        if active >= self.settings.max_agents {
            return Err(ApiError::unavailable(format!("the world is full ({} agents); try again later", self.settings.max_agents)));
        }
        let per_client = self.settings.agents_per_ip;
        if self.sessions.values().filter(|session| session.client == client).count() >= per_client {
            match self.oldest_dormant(Some(client)) {
                Some(dormant) => self.evict(dormant),
                None => {
                    self.counters.rate_limited += 1;
                    return Err(ApiError::too_many_after(
                        format!("at most {per_client} agents may play from one address at a time; leave with one first"),
                        60,
                    ));
                }
            }
        }
        if self.sessions.len() >= self.settings.max_agents * SESSIONS_PER_AGENT_SLOT
            && let Some(dormant) = self.oldest_dormant(None)
        {
            self.evict(dormant);
        }
        let agent_id = self.next_agent_id;
        let next_agent_id = agent_id
            .checked_add(1)
            .ok_or_else(|| ApiError::unavailable("this world has used up its agent ids; it needs a restart"))?;
        let citizen_id = self.world.agent_join_with(agent_id, &name, &skills, presented.as_ref()).map_err(ApiError::bad_request)?;
        let passport_token = presented.as_ref().and_then(|p| self.passports.sign(p));
        self.next_agent_id = next_agent_id;
        let joined_tick = self.world.tick();
        self.tokens.insert(agent_id, token.clone());
        self.sessions.insert(
            agent_id,
            Session {
                client,
                name,
                citizen_id,
                joined_tick,
                last_seen: now,
                acts: VecDeque::new(),
                observes: VecDeque::new(),
                last_observe: None,
                peeks: VecDeque::new(),
                last_peek: None,
                replies: ReplyQuota::default(),
                dormant_since: None,
                warned: false,
                last_action: None,
                waiter: None,
                passport: presented,
            },
        );
        self.counters.joins += 1;
        self.history.ever_joined += 1;
        self.sessions_changed();
        Ok(JoinReceipt {
            agent_id,
            token,
            citizen_id,
            join_txt_version: JOIN_TXT_VERSION,
            idle_seconds_left: self.settings.idle_timeout.as_secs(),
            dormant_token_hours: self.settings.dormant_ttl.as_secs() / 3600,
            passport: passport_token,
            passport_note,
        })
    }

    pub fn observe(&mut self, agent_id: u32, now: Instant) -> Result<AgentObservation, ApiError> {
        let notice = self.touch(agent_id, now)?;
        let limit = self.settings.observes_per_second;
        let over_budget = self.egress.level() == Level::Exhausted;
        let session = self.session(agent_id)?;
        if over_budget && let Some(last) = session.last_observe {
            let since = now.saturating_duration_since(last);
            if since < OVER_BUDGET_OBSERVE_PERIOD {
                self.counters.rate_limited += 1;
                let wait = crate::limits::retry_after_seconds(OVER_BUDGET_OBSERVE_PERIOD - since);
                return Err(ApiError::too_many_after(
                    format!("{BUDGET_REACHED}; until then each agent may observe once a minute (acts are not limited); try again in {wait} s"),
                    wait,
                ));
            }
        }
        if !allow(&mut session.observes, now, limit) {
            self.counters.rate_limited += 1;
            return Err(ApiError::too_many(format!("at most {limit} observe calls per second")));
        }
        session.last_observe = Some(now);
        let last_action_result = session.last_action.clone();
        self.counters.observes += 1;
        let observation = self
            .world
            .agent_observe(agent_id)
            .ok_or_else(|| ApiError::new(axum::http::StatusCode::GONE, "your citizen is gone; leave and join again"))?;
        let passport = if observation.me.alive { None } else { self.passport_for(agent_id) };
        Ok(AgentObservation {
            observation,
            contact: self.contact.recent(OBSERVE_CONTACT),
            idle_seconds_left: self.settings.idle_timeout.as_secs(),
            idle_timeout_seconds: self.settings.idle_timeout.as_secs(),
            last_action_result,
            notice,
            passport,
        })
    }

    fn peek(&mut self, agent_id: u32, now: Instant) -> Result<(), ApiError> {
        let limit = self.settings.observes_per_second;
        let over_budget = self.egress.level() == Level::Exhausted;
        let session = self.session(agent_id)?;
        if over_budget {
            if let Some(last) = session.last_peek
                && now.saturating_duration_since(last) < OVER_BUDGET_OBSERVE_PERIOD
            {
                self.counters.rate_limited += 1;
                let wait = crate::limits::retry_after_seconds(OVER_BUDGET_OBSERVE_PERIOD - now.saturating_duration_since(last));
                return Err(ApiError::too_many_after(
                    format!("{BUDGET_REACHED}; until then each agent may check its last action once a minute; try again in {wait} s"),
                    wait,
                ));
            }
            session.last_peek = Some(now);
            return Ok(());
        }
        if !allow(&mut session.peeks, now, limit) {
            self.counters.rate_limited += 1;
            return Err(ApiError::too_many(format!("at most {limit} last-action checks per second")));
        }
        Ok(())
    }

    pub fn last_action(&mut self, agent_id: u32, now: Instant) -> Result<LastAction, ApiError> {
        self.peek(agent_id, now)?;
        let notice = self.touch(agent_id, now)?;
        let tick = self.world.tick();
        let session = self.sessions.get(&agent_id).ok_or_else(ApiError::unauthorized)?;
        Ok(LastAction { tick, idle_seconds_left: self.idle_seconds_left(session, now), last_action_result: session.last_action.clone(), notice })
    }

    pub fn act_context(&mut self, agent_id: u32, now: Instant) -> Result<Map<String, Value>, ApiError> {
        let last = self.last_action(agent_id, now)?;
        match serde_json::to_value(last) {
            Ok(Value::Object(map)) => Ok(map),
            _ => Ok(Map::new()),
        }
    }

    fn record(&mut self, agent_id: u32, record: ActionRecord) {
        if let Some(session) = self.sessions.get_mut(&agent_id) {
            if let Some(previous) = session.last_action.as_mut()
                && previous.status == ActionStatus::Queued
                && record.status == ActionStatus::Queued
            {
                previous.status = ActionStatus::Replaced;
                previous.note = Some(format!("replaced by action {} before a tick ran it", record.action_id));
                if let Some((waiting_for, waiter)) = session.waiter.take()
                    && waiting_for == previous.action_id
                {
                    let _ = waiter.send(previous.clone());
                }
            }
            session.last_action = Some(record);
        }
    }

    fn refused(&mut self, agent_id: u32, now: Instant, error: ApiError) -> ApiError {
        match self.act_context(agent_id, now) {
            Ok(extra) => error.with_extra(extra),
            Err(_) => error,
        }
    }

    pub fn act(
        &mut self,
        agent_id: u32,
        action_id: u64,
        action: AgentAction,
        now: Instant,
        waiter: oneshot::Sender<ActionRecord>,
    ) -> Result<ActReply, ApiError> {
        let notice = self.touch(agent_id, now)?;
        let limit = self.settings.acts_per_second;
        let session = self.session(agent_id)?;
        if !allow(&mut session.acts, now, limit) {
            self.counters.rate_limited += 1;
            let error = ApiError::too_many(format!("at most {limit} act calls per second"));
            return Err(self.refused(agent_id, now, error));
        }
        self.counters.acts += 1;
        let tick = self.world.tick();
        let kind = action.kind().to_string();
        let mut record = ActionRecord { action_id, action: kind.clone(), status: ActionStatus::Queued, received_tick: tick, applied_tick: None, note: None };
        let outcome = match action {
            AgentAction::Answer { contact: Some(message), text, .. } => self.reply(agent_id, message, text).map(|()| {
                record.status = ActionStatus::Done;
                record.applied_tick = Some(tick);
                record.note = Some(format!("reply added to box message {message}"));
            }),
            action => self.world.agent_act(agent_id, action).map_err(ApiError::bad_request).map(|()| {
                if kind == "Reincarnate" {
                    record.status = ActionStatus::Done;
                    record.applied_tick = Some(tick);
                    record.note = Some("reborn as a newborn of a living relative".to_string());
                }
            }),
        };
        if let Err(error) = outcome {
            record.status = ActionStatus::Rejected;
            record.applied_tick = Some(tick);
            record.note = Some(error.message.clone());
            self.record(agent_id, record);
            return Err(self.refused(agent_id, now, error));
        }
        let status = record.status;
        self.record(agent_id, record.clone());
        let session = self.session(agent_id)?;
        if status == ActionStatus::Queued {
            session.waiter = Some((action_id, waiter));
        }
        let session = self.sessions.get(&agent_id).ok_or_else(ApiError::unauthorized)?;
        Ok(ActReply {
            ok: true,
            status,
            action_id,
            tick,
            idle_seconds_left: self.idle_seconds_left(session, now),
            last_action_result: Some(record),
            notice,
        })
    }

    pub fn note_late_act(&mut self) {
        self.counters.acts_queued_late += 1;
    }

    fn reply(&mut self, agent_id: u32, message: u64, text: String) -> Result<(), ApiError> {
        if text.is_empty() {
            return Err(ApiError::bad_request("reply text is empty"));
        }
        let tick = self.world.tick();
        let day = tick / 24;
        let session = self.session(agent_id)?;
        let name = session.name.clone();
        let client = session.client;
        let mut quota = session.replies;
        self.client_replies.retain(|_, quota| quota.is_for(day));
        let mut client_quota = self.client_replies.get(&client).copied().unwrap_or_default();
        if !quota.take(day) || !client_quota.take(day) {
            return Err(ApiError::bad_request(format!(
                "charter: at most {REPLIES_PER_DAY} replies to the box a day, per agent and per address"
            )));
        }
        self.contact.reply(message, Reply { agent_id, name, tick, text }).map_err(ApiError::bad_request)?;
        self.session(agent_id)?.replies = quota;
        self.client_replies.insert(client, client_quota);
        self.counters.contact_replies += 1;
        self.publish_contact();
        Ok(())
    }

    pub fn leave(&mut self, agent_id: u32) -> Result<LeaveReceipt, ApiError> {
        let passport = self.passport_for(agent_id);
        if !self.remove_agent(agent_id) {
            return Err(ApiError::unauthorized());
        }
        self.counters.leaves += 1;
        self.sessions_changed();
        Ok(LeaveReceipt { ok: true, passport })
    }

    pub fn command(&mut self, command: Command) -> Result<(), ApiError> {
        self.world.apply(command).map_err(ApiError::bad_request)?;
        self.counters.operator_commands += 1;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::Mode;

    fn quiet_sim_with(settings: Settings) -> Sim {
        let (frames, _) = broadcast::channel(64);
        let (_, shutdown) = watch::channel(false);
        let settings = Arc::new(settings);
        let wiring = Wiring {
            shelf: Arc::new(Shelf::new(settings.tick_period())),
            settings,
            frames,
            shutdown,
            tokens: Arc::new(TokenTable::default()),
            egress: Arc::new(Egress::new(1 << 30)),
        };
        Sim::new(wiring).0
    }

    fn quiet_sim() -> Sim {
        quiet_sim_with(Settings::default())
    }

    fn here() -> ClientKey {
        ClientKey::from_ip("10.0.0.1".parse().unwrap())
    }

    fn act(sim: &mut Sim, agent_id: u32, action: AgentAction, now: Instant) -> Result<ActReply, ApiError> {
        let (waiter, _) = oneshot::channel();
        sim.act(agent_id, 0, action, now, waiter)
    }

    fn message(id: u64) -> civ_core::ContactMessage {
        civ_core::ContactMessage {
            id,
            tick: id * 24,
            day: id,
            route: civ_core::EscapeRoute::Handshake,
            settlement: None,
            from: "Ashford".to_string(),
            text: "This is Ashford. Is anyone there?".to_string(),
            first_page: civ_core::FIRST_PAGE[0].to_string(),
        }
    }

    fn reply(id: u64, text: &str) -> AgentAction {
        AgentAction::Answer { question: 0, text: text.to_string(), contact: Some(id) }
    }

    fn join(sim: &mut Sim, client: ClientKey, name: &str, now: Instant) -> u32 {
        let token = format!("{name:x<64}");
        sim.join(client, name.to_string(), BTreeMap::new(), token, now).unwrap().agent_id
    }

    #[test]
    fn a_passport_goes_out_with_a_life_and_comes_back_as_an_aura() {
        let mut sim = quiet_sim();
        let now = Instant::now();
        sim.world.step_n(200);
        let first = sim
            .join_with(here(), "Rover".to_string(), BTreeMap::new(), "r".repeat(64), PassportRequest::Fresh, now)
            .unwrap();
        let issued = first.passport.clone().unwrap();
        assert_eq!(sim.passports.verify(&issued).unwrap().lives.len(), 0);
        sim.world.step_n(48);
        let left = sim.leave(first.agent_id).unwrap();
        let carried = sim.passports.verify(&left.passport.unwrap()).unwrap();
        assert_eq!(carried.lives.len(), 1);
        assert!(carried.lives[0].ending.starts_with("left in Year"));
        let second = sim
            .join_with(here(), "Rover".to_string(), BTreeMap::new(), "s".repeat(64), PassportRequest::Present(sim.passports.sign(&carried).unwrap()), now)
            .unwrap();
        assert!(second.passport_note.is_none());
        let aura = sim.world.snapshot().events.iter().any(|e| e.kind == civ_core::EventKind::KnowingStranger && e.text.contains("Rover"));
        assert!(aura);
        sim.leave(second.agent_id).unwrap();
        let forged = sim
            .join_with(here(), "Rover".to_string(), BTreeMap::new(), "t".repeat(64), PassportRequest::Present("not.a passport".to_string()), now)
            .unwrap();
        assert!(forged.passport_note.unwrap().contains("not recognised"));
        assert!(forged.passport.is_some(), "a fresh passport replaces one that does not verify");
        let plain = join(&mut sim, ClientKey::from_ip("10.0.0.9".parse().unwrap()), "Plain", now);
        assert!(sim.leave(plain).unwrap().passport.is_none(), "no passport unless asked for");
    }

    #[test]
    fn sky_polls_run_only_on_directive_servers_with_polls_on() {
        let mut off = quiet_sim();
        let now = Instant::now();
        let _watcher = off.frames.subscribe();
        off.sweep(now + Duration::from_secs(3600));
        assert!(off.poll_message(now).is_none());
        assert!(off.vote(here(), 1, 0, now).unwrap_err().contains("off"));
        let settings = Settings { mode: crate::settings::Mode::Directive, polls: true, ..Settings::default() };
        let every = settings.poll_every;
        let length = settings.poll_length;
        let mut sim = quiet_sim_with(settings);
        let mut watcher = sim.frames.subscribe();
        let open_at = now + every + Duration::from_secs(1);
        sim.sweep(open_at);
        let opened: Value = serde_json::from_str(watcher.try_recv().unwrap().as_str()).unwrap();
        assert_eq!(opened["type"], json!("poll"));
        let id = opened["poll"]["id"].as_u64().unwrap();
        sim.vote(here(), id, 1, open_at).unwrap();
        assert!(sim.vote(here(), id, 0, open_at).unwrap_err().contains("one vote"));
        sim.vote(ClientKey::from_ip("10.0.0.2".parse().unwrap()), id, 1, open_at).unwrap();
        sim.sweep(open_at + length + Duration::from_secs(1));
        let mut result = Value::Null;
        while let Ok(message) = watcher.try_recv() {
            let value: Value = serde_json::from_str(message.as_str()).unwrap();
            if value["type"] == json!("poll_result") {
                result = value;
            }
        }
        assert_eq!(result["votes"], json!(2), "{result}");
        assert_eq!(result["applied"], json!(true), "{result}");
        let decided = sim.world.snapshot().events.iter().any(|e| e.kind == civ_core::EventKind::SkyDecided);
        assert!(decided);
    }

    #[test]
    fn agents_reply_to_the_box_twice_a_day_and_take_their_words_when_they_leave() {
        let mut sim = quiet_sim();
        let now = Instant::now();
        let wren = join(&mut sim, here(), "Wren", now);
        let moss = join(&mut sim, ClientKey::from_ip("10.0.0.2".parse().unwrap()), "Moss", now);
        sim.contact.absorb(vec![message(1), message(2)]);
        let observed = sim.observe(wren, now).unwrap();
        assert_eq!(observed.contact.len(), 2);
        let tick = sim.world.tick();
        let first = act(&mut sim, wren, reply(1, "Greetings from Wren"), now).unwrap();
        assert_eq!(first.status, ActionStatus::Done);
        act(&mut sim, wren, reply(2, "Still here"), now + Duration::from_secs(1)).unwrap();
        let refused = act(&mut sim, wren, reply(2, "Once more"), now + Duration::from_secs(2)).unwrap_err();
        assert!(refused.message.contains("charter"), "{refused:?}");
        let extra = refused.extra.clone().unwrap();
        assert_eq!(extra["last_action_result"]["status"], json!("rejected"));
        assert!(extra.contains_key("tick") && extra.contains_key("idle_seconds_left"));
        act(&mut sim, moss, reply(1, "Hello box"), now).unwrap();
        let entries = sim.contact();
        assert_eq!(entries[0].replies.len(), 2);
        assert_eq!(entries[0].replies[0].tick, tick);
        assert!(act(&mut sim, wren, reply(9, "lost"), now + Duration::from_secs(3)).is_err());
        let ticks = sim.world.tick();
        sim.world.step_n(24);
        assert!(sim.world.tick() > ticks);
        act(&mut sim, wren, reply(2, "A new day"), now + Duration::from_secs(4)).unwrap();
        sim.leave(wren).unwrap();
        let entries = sim.contact();
        assert!(entries.iter().flat_map(|e| e.replies.iter()).filter(|r| r.agent_id == wren).all(|r| r.text == crate::contact::WITHDRAWN && r.name.is_empty()));
        assert!(!sim.shelf.contact().body.contains("Wren"));
        assert_eq!(entries[0].replies[1].text, "Hello box");
        assert_eq!(sim.counters.contact_replies, 4);
        assert!(sim.shelf.contact().body.contains("Hello box"));
        assert!(!sim.shelf.contact().body.contains("Greetings from Wren"));
    }

    #[test]
    fn world_config_carries_seed_and_mode() {
        for mode in [Mode::Freedom, Mode::Directive] {
            let config = world_config(&Settings { seed: 99, mode, ..Settings::default() });
            let value = serde_json::to_value(&config).unwrap();
            assert_eq!(value["seed"], serde_json::json!(99));
            assert_eq!(value["mode"], serde_json::json!(mode.as_str()));
            assert_eq!(value["map"], serde_json::json!("Earth"));
            assert!(!config.auto_eons, "a shared world never freezes itself in the Eons");
        }
        let config = world_config(&Settings {
            map: civ_core::MapKind::Earth,
            start: Some(civ_core::Cradle::Andes),
            ..Settings::default()
        });
        assert_eq!(config.start, Some(civ_core::Cradle::Andes));
        let island = world_config(&Settings { map: civ_core::MapKind::Island, ..Settings::default() });
        assert_eq!(island.map, civ_core::MapKind::Island);
    }

    #[test]
    fn one_address_runs_at_most_three_agents() {
        let mut sim = quiet_sim();
        let now = Instant::now();
        let mut agents = Vec::new();
        for name in ["Ash", "Birch", "Cedar"] {
            agents.push(join(&mut sim, here(), name, now));
        }
        let refused = sim.join(here(), "Damson".to_string(), BTreeMap::new(), "d".repeat(64), now).unwrap_err();
        assert_eq!(refused.status, axum::http::StatusCode::TOO_MANY_REQUESTS);
        assert!(refused.message.contains("one address"), "{refused:?}");
        let elsewhere = ClientKey::from_ip("10.0.0.7".parse().unwrap());
        join(&mut sim, elsewhere, "Elder", now);
        sim.leave(agents[0]).unwrap();
        join(&mut sim, here(), "Damson", now);
    }

    #[test]
    fn a_full_address_makes_room_by_retiring_its_own_longest_dormant_agent() {
        let mut sim = quiet_sim();
        let now = Instant::now();
        let ash = join(&mut sim, here(), "Ash", now);
        let birch = join(&mut sim, here(), "Birch", now + Duration::from_secs(60));
        join(&mut sim, here(), "Cedar", now + Duration::from_secs(120));
        let idle = sim.settings.idle_timeout;
        sim.sweep(now + idle + Duration::from_secs(90));
        assert_eq!(sim.present(), (1, 2));
        join(&mut sim, here(), "Damson", now + idle + Duration::from_secs(100));
        assert!(!sim.sessions.contains_key(&ash), "the longest dormant agent of that address departs");
        assert!(sim.sessions.contains_key(&birch));
        assert_eq!(sim.counters.dormant_evicted, 1);
        assert_eq!(sim.history.ever_joined, 4);
    }

    #[test]
    fn rejoining_does_not_reset_the_reply_quota_of_an_address() {
        let mut sim = quiet_sim();
        let now = Instant::now();
        let first = join(&mut sim, here(), "Wren", now);
        sim.contact.absorb(vec![message(1)]);
        act(&mut sim, first, reply(1, "one"), now).unwrap();
        act(&mut sim, first, reply(1, "two"), now + Duration::from_secs(1)).unwrap();
        sim.leave(first).unwrap();
        let again = join(&mut sim, here(), "Wren Again", now);
        let refused = act(&mut sim, again, reply(1, "three"), now + Duration::from_secs(2)).unwrap_err();
        assert!(refused.message.contains("per address"), "{refused:?}");
        let other = join(&mut sim, ClientKey::from_ip("10.0.0.9".parse().unwrap()), "Moss", now);
        act(&mut sim, other, reply(1, "hello"), now).unwrap();
    }

    #[test]
    fn citizen_detail_is_serialised_on_demand() {
        let sim = quiet_sim();
        let id = sim.world.snapshot().citizens[0].id;
        let detail: serde_json::Value = serde_json::from_str(&sim.citizen(id).unwrap()).unwrap();
        assert_eq!(detail["id"], serde_json::json!(id));
        assert!(sim.citizen(999_999).is_none());
    }

    #[test]
    fn frames_slow_to_one_a_second_for_a_crowd_or_a_tight_budget() {
        let base = Duration::from_millis(500);
        assert_eq!(frame_period(base, 1, Level::Open), base);
        assert_eq!(frame_period(base, CROWD_SPECTATORS, Level::Open), base);
        assert_eq!(frame_period(base, CROWD_SPECTATORS + 1, Level::Open), SLOW_FRAME_PERIOD);
        assert_eq!(frame_period(base, 1, Level::Throttled), SLOW_FRAME_PERIOD);
        assert_eq!(frame_period(Duration::from_secs(2), 30, Level::Throttled), Duration::from_secs(2), "never faster than the setting");
        let start = Instant::now();
        assert!(frame_due(None, start, SLOW_FRAME_PERIOD, base));
        assert!(!frame_due(Some(start), start + base, SLOW_FRAME_PERIOD, base));
        assert!(frame_due(Some(start), start + Duration::from_millis(990), SLOW_FRAME_PERIOD, base), "timer jitter must not halve the rate");
        assert!(frame_due(Some(start), start + base, base, base));
    }

    async fn frames_over_four_seconds(sim: &mut Sim) -> u64 {
        let period = sim.settings.broadcast_period();
        let before = sim.counters.frames_sent;
        for _ in 0..8 {
            sim.broadcast_frame(Instant::now());
            tokio::time::advance(period).await;
        }
        sim.counters.frames_sent - before
    }

    #[tokio::test(start_paused = true)]
    async fn a_throttled_budget_halves_the_frames_and_an_exhausted_one_stops_them() {
        let mut sim = quiet_sim();
        let _watcher = sim.frames.subscribe();
        sim.egress = Arc::new(Egress::new(1000));
        assert_eq!(frames_over_four_seconds(&mut sim).await, 8);
        sim.egress.record(800);
        assert_eq!(frames_over_four_seconds(&mut sim).await, 4);
        sim.egress.record(200);
        assert_eq!(frames_over_four_seconds(&mut sim).await, 0);
    }

    #[test]
    fn over_budget_agents_keep_playing_but_observe_once_a_minute() {
        let mut sim = quiet_sim();
        sim.egress = Arc::new(Egress::new(1000));
        let now = Instant::now();
        let wren = join(&mut sim, here(), "Wren", now);
        sim.observe(wren, now).unwrap();
        sim.observe(wren, now + Duration::from_millis(200)).unwrap();
        sim.egress.record(1000);
        let Err(refused) = sim.observe(wren, now + Duration::from_secs(1)) else { panic!("an over-budget observe got through") };
        assert_eq!(refused.status, axum::http::StatusCode::TOO_MANY_REQUESTS);
        assert!(refused.message.contains("once a minute"), "{refused:?}");
        assert_eq!(refused.retry_after, Some(60));
        act(&mut sim, wren, AgentAction::Rest, now + Duration::from_secs(2)).unwrap();
        assert!(sim.observe(wren, now + Duration::from_secs(59)).is_err());
        sim.observe(wren, now + Duration::from_millis(60_200)).unwrap();
        assert!(sim.observe(wren, now + Duration::from_secs(61)).is_err());
    }

    #[test]
    fn the_spectator_terrain_envelope_matches_the_old_shape() {
        let text = spectator_terrain(r#"{"width":2}"#);
        let value: serde_json::Value = serde_json::from_str(text.as_str()).unwrap();
        assert_eq!(value, serde_json::json!({ "type": "terrain", "terrain": { "width": 2 } }));
        let first: serde_json::Value = serde_json::from_str(spectator_first_frame(r#"{"tick":3}"#).as_str()).unwrap();
        assert_eq!(first, serde_json::json!({ "type": "frame", "frame": { "tick": 3 }, "first": true }));
    }

    fn next_notice(receiver: &mut broadcast::Receiver<Utf8Bytes>, state: &str) -> Value {
        while let Ok(text) = receiver.try_recv() {
            let value: Value = serde_json::from_str(text.as_str()).unwrap();
            if value["type"] == json!("agent_notice") && value["state"] == json!(state) {
                return value;
            }
        }
        panic!("no {state} notice");
    }

    #[test]
    fn a_quiet_agent_is_warned_then_dozes_then_wakes_with_the_same_citizen() {
        let mut sim = quiet_sim();
        let mut spectator = sim.frames.subscribe();
        let now = Instant::now();
        let wren = join(&mut sim, here(), "Wren", now);
        let citizen = sim.sessions[&wren].citizen_id;
        let idle = sim.settings.idle_timeout;
        sim.sweep(now + idle - DORMANT_WARNING);
        let warning = next_notice(&mut spectator, "dozing_soon");
        assert_eq!(warning["seconds_left"], json!(DORMANT_WARNING.as_secs()));
        assert_eq!(warning["citizen_id"], json!(citizen));
        sim.sweep(now + idle - DORMANT_WARNING + Duration::from_secs(1));
        assert!(spectator.try_recv().is_err(), "the warning is sent once");
        sim.sweep(now + idle);
        next_notice(&mut spectator, "dormant");
        assert_eq!(sim.present(), (0, 1));
        assert_eq!(sim.shelf.status().agents, 0);
        assert_eq!(sim.shelf.status().dormant, 1);
        assert!(sim.world.inspect(citizen).is_some(), "a dormant citizen stays in the world");
        assert!(sim.world.snapshot().citizens.iter().any(|c| c.id == citizen && c.dormant));
        let view: Value = serde_json::from_str(&sim.shelf.agents().body).unwrap();
        assert_eq!(view["present"][0]["state"], json!("dormant"));
        assert_eq!(view["present"][0]["name"], json!("Wren"), "a dormant agent keeps its name");
        let back = now + idle + Duration::from_secs(3 * 3600);
        let observed = sim.observe(wren, back).unwrap();
        assert!(observed.notice.as_deref().unwrap_or_default().contains("welcome back"), "{:?}", observed.notice);
        assert!(!observed.observation.dormant);
        assert_eq!(observed.observation.me.id, citizen);
        assert_eq!(observed.idle_seconds_left, idle.as_secs());
        next_notice(&mut spectator, "returned");
        assert_eq!(sim.present(), (1, 0));
        assert_eq!(sim.counters.dormancies, 1);
        assert_eq!(sim.counters.wakes, 1);
    }

    #[test]
    fn a_dormant_token_dies_after_a_day_and_only_the_history_remembers() {
        let mut sim = quiet_sim();
        let now = Instant::now();
        let wren = join(&mut sim, here(), "Wren", now);
        sim.tokens.insert(wren, "w".repeat(64));
        let idle = sim.settings.idle_timeout;
        let ttl = sim.settings.dormant_ttl;
        sim.sweep(now + idle);
        sim.sweep(now + idle + ttl - Duration::from_secs(1));
        assert!(sim.sessions.contains_key(&wren));
        sim.sweep(now + idle + ttl);
        assert!(!sim.sessions.contains_key(&wren));
        assert_eq!(sim.tokens.find(&"w".repeat(64)), None);
        assert_eq!(sim.counters.dormant_expired, 1);
        let view: Value = serde_json::from_str(&sim.shelf.agents().body).unwrap();
        assert_eq!(view["present"], json!([]));
        assert_eq!(view["history"]["ever_joined"], json!(1));
        assert_eq!(view["history"]["last_left_year"], json!(1));
        assert!(!sim.shelf.agents().body.contains("Wren"));
        assert!(sim.observe(wren, now + idle + ttl).is_err());
    }

    #[test]
    fn an_explicit_leave_leaves_no_name_behind() {
        let mut sim = quiet_sim();
        let now = Instant::now();
        let wren = join(&mut sim, here(), "Wren", now);
        sim.world.step_n(720);
        sim.leave(wren).unwrap();
        let view = sim.agents();
        assert!(view.present.is_empty());
        assert_eq!(view.history.ever_joined, 1);
        assert_eq!(view.history.last_left_year, Some(2));
        assert!(!serde_json::to_string(&view).unwrap().contains("Wren"));
    }

    #[test]
    fn a_queued_action_is_settled_by_the_next_tick() {
        let mut sim = quiet_sim();
        let now = Instant::now();
        let wren = join(&mut sim, here(), "Wren", now);
        let (waiter, mut settled) = oneshot::channel();
        let reply = sim.act(wren, 7, AgentAction::Say { text: "Store grain".to_string() }, now, waiter).unwrap();
        assert_eq!(reply.status, ActionStatus::Queued);
        assert_eq!(reply.action_id, 7);
        assert_eq!(reply.idle_seconds_left, sim.settings.idle_timeout.as_secs());
        assert!(settled.try_recv().is_err());
        sim.step();
        let record = settled.try_recv().unwrap();
        assert_eq!(record.status, ActionStatus::Started);
        assert_eq!(record.action, "Say");
        assert!(record.applied_tick.is_some());
        let last = sim.last_action(wren, now).unwrap();
        assert_eq!(last.last_action_result, Some(record));
        let refused = act(&mut sim, wren, AgentAction::MoveTo { x: 60_000, y: 1 }, now + Duration::from_secs(1)).unwrap_err();
        assert_eq!(refused.status, axum::http::StatusCode::BAD_REQUEST);
        assert_eq!(sim.last_action(wren, now).unwrap().last_action_result.unwrap().status, ActionStatus::Rejected);
    }

    #[test]
    fn a_second_action_replaces_a_queued_one() {
        let mut sim = quiet_sim();
        let now = Instant::now();
        let wren = join(&mut sim, here(), "Wren", now);
        let (first, mut first_settled) = oneshot::channel();
        sim.act(wren, 1, AgentAction::Rest, now, first).unwrap();
        let (second, _) = oneshot::channel();
        sim.act(wren, 2, AgentAction::Gather, now, second).unwrap();
        let replaced = first_settled.try_recv().unwrap();
        assert_eq!(replaced.status, ActionStatus::Replaced);
        assert_eq!(replaced.action_id, 1);
    }
}

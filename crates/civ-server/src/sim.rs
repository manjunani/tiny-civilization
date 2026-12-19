use std::collections::{BTreeMap, VecDeque};
use std::sync::Arc;

use axum::extract::ws::Utf8Bytes;
use civ_core::{AgentAction, Command, Config, Frame, Observation, World};
use serde::Serialize;
use tokio::sync::{broadcast, mpsc, oneshot, watch};
use tokio::time::{Duration, Instant, MissedTickBehavior, interval};

use crate::budget::{BUDGET_REACHED, Egress, Level};
use crate::clients::ClientKey;
use crate::contact::{ContactEntry, ContactRing, OBSERVE_CONTACT, REPLIES_PER_DAY, Reply, ReplyQuota};
use crate::error::ApiError;
use crate::settings::Settings;
use crate::tokens::TokenTable;
use crate::views::{Shelf, Status};

pub const JOIN_TXT_VERSION: u32 = 7;
pub const CROWD_SPECTATORS: usize = 10;
pub const SLOW_FRAME_PERIOD: Duration = Duration::from_secs(1);
pub const OVER_BUDGET_OBSERVE_PERIOD: Duration = Duration::from_secs(60);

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

#[derive(Clone, Debug, Serialize)]
pub struct JoinReceipt {
    pub agent_id: u32,
    pub token: String,
    pub citizen_id: u32,
    pub join_txt_version: u32,
}

#[derive(Clone, Debug, Serialize)]
pub struct AgentSummary {
    pub agent_id: u32,
    pub name: String,
    pub citizen_id: u32,
    pub joined_tick: u64,
}

#[derive(Serialize)]
pub struct AgentObservation {
    #[serde(flatten)]
    pub observation: Observation,
    pub contact: Vec<ContactEntry>,
}

#[derive(Clone, Copy, Debug, Default, Serialize)]
pub struct Counters {
    pub joins: u64,
    pub leaves: u64,
    pub idle_timeouts: u64,
    pub acts: u64,
    pub observes: u64,
    pub rate_limited: u64,
    pub operator_commands: u64,
    pub frames_sent: u64,
    pub contact_replies: u64,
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
    replies: ReplyQuota,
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

pub fn spawn(wiring: Wiring) -> SimHandle {
    let Wiring { settings, frames, shutdown, tokens, shelf, egress } = wiring;
    let (jobs, inbox) = mpsc::channel::<Job>(256);
    let mut sim = Sim {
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
    };
    sim.publish_everything();
    let task = tokio::spawn(run(sim, inbox, shutdown));
    tokio::spawn(async move {
        if let Err(error) = task.await
            && error.is_panic()
        {
            eprintln!("civ-server: the simulation panicked; exiting so the platform restarts the server");
            std::process::exit(70);
        }
    });
    SimHandle { jobs }
}

async fn run(mut sim: Sim, mut inbox: mpsc::Receiver<Job>, mut shutdown: watch::Receiver<bool>) {
    let mut ticker = interval(sim.settings.tick_period());
    ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut broadcaster = interval(sim.settings.broadcast_period());
    broadcaster.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut sweeper = interval(sim.settings.sweep_period());
    sweeper.set_missed_tick_behavior(MissedTickBehavior::Skip);
    loop {
        tokio::select! {
            job = inbox.recv() => match job {
                Some(job) => job(&mut sim),
                None => break,
            },
            _ = ticker.tick() => {
                sim.world.step();
                sim.collect_contact();
                sim.publish();
            }
            _ = broadcaster.tick() => sim.broadcast_frame(Instant::now()),
            _ = sweeper.tick() => sim.expire_idle(Instant::now()),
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

impl Sim {
    fn session(&mut self, agent_id: u32) -> Result<&mut Session, ApiError> {
        self.sessions.get_mut(&agent_id).ok_or_else(ApiError::unauthorized)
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
        self.shelf.terrain.want();
        self.publish_agents();
        self.publish();
    }

    fn publish(&mut self) {
        let tick = self.world.tick();
        let shelf = Arc::clone(&self.shelf);
        if shelf.frame.take_wanted() {
            if let Some(text) = json(&self.world.snapshot()) {
                shelf.frame.publish(tick, text);
            }
        }
        if shelf.chronicle.take_wanted() {
            if let Some(text) = json(&self.world.chronicle()) {
                shelf.chronicle.publish(tick, text);
            }
        }
        if shelf.terrain.take_wanted() {
            if let Some(text) = json(&self.world.terrain()) {
                shelf.terrain.publish(tick, text);
            }
        }
        self.publish_status();
    }

    fn publish_status(&self) {
        self.shelf.publish_status(Status {
            tick: self.world.tick(),
            agents: self.sessions.len(),
            spectators: self.frames.receiver_count(),
            counters: self.counters,
        });
    }

    fn publish_agents(&self) {
        if let Some(text) = json(&self.agents()) {
            self.shelf.publish_agents(text);
        }
    }

    fn sessions_changed(&self) {
        self.publish_agents();
        self.publish_status();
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
        if let Some(text) = spectator_frame(&frame) {
            if self.frames.send(text).is_ok() {
                self.counters.frames_sent += 1;
            }
        }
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
        true
    }

    pub fn expire_idle(&mut self, now: Instant) {
        let timeout = self.settings.idle_timeout;
        let expired: Vec<u32> = self
            .sessions
            .iter()
            .filter(|(_, session)| now.saturating_duration_since(session.last_seen) >= timeout)
            .map(|(agent_id, _)| *agent_id)
            .collect();
        if expired.is_empty() {
            return;
        }
        for agent_id in expired {
            if self.remove_agent(agent_id) {
                self.counters.idle_timeouts += 1;
            }
        }
        self.sessions_changed();
    }

    pub fn agents(&self) -> Vec<AgentSummary> {
        self.sessions
            .iter()
            .map(|(agent_id, session)| AgentSummary {
                agent_id: *agent_id,
                name: session.name.clone(),
                citizen_id: session.citizen_id,
                joined_tick: session.joined_tick,
            })
            .collect()
    }

    pub fn join(
        &mut self,
        client: ClientKey,
        name: String,
        skills: BTreeMap<String, u8>,
        token: String,
        now: Instant,
    ) -> Result<JoinReceipt, ApiError> {
        if self.sessions.len() >= self.settings.max_agents {
            return Err(ApiError::unavailable(format!("the world is full ({} agents); try again later", self.settings.max_agents)));
        }
        let per_client = self.settings.agents_per_ip;
        if self.sessions.values().filter(|session| session.client == client).count() >= per_client {
            self.counters.rate_limited += 1;
            return Err(ApiError::too_many_after(
                format!("at most {per_client} agents may play from one address at a time; leave with one first"),
                60,
            ));
        }
        let agent_id = self.next_agent_id;
        let next_agent_id = agent_id
            .checked_add(1)
            .ok_or_else(|| ApiError::unavailable("this world has used up its agent ids; it needs a restart"))?;
        let citizen_id = self.world.agent_join(agent_id, &name, &skills).map_err(ApiError::bad_request)?;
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
                replies: ReplyQuota::default(),
            },
        );
        self.counters.joins += 1;
        self.sessions_changed();
        Ok(JoinReceipt { agent_id, token, citizen_id, join_txt_version: JOIN_TXT_VERSION })
    }

    pub fn observe(&mut self, agent_id: u32, now: Instant) -> Result<AgentObservation, ApiError> {
        let limit = self.settings.observes_per_second;
        let over_budget = self.egress.level() == Level::Exhausted;
        let session = self.session(agent_id)?;
        session.last_seen = now;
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
        self.counters.observes += 1;
        let observation = self
            .world
            .agent_observe(agent_id)
            .ok_or_else(|| ApiError::new(axum::http::StatusCode::GONE, "your citizen is gone; leave and join again"))?;
        Ok(AgentObservation { observation, contact: self.contact.recent(OBSERVE_CONTACT) })
    }

    pub fn act(&mut self, agent_id: u32, action: AgentAction, now: Instant) -> Result<(), ApiError> {
        let limit = self.settings.acts_per_second;
        let session = self.session(agent_id)?;
        session.last_seen = now;
        if !allow(&mut session.acts, now, limit) {
            self.counters.rate_limited += 1;
            return Err(ApiError::too_many(format!("at most {limit} act calls per second")));
        }
        self.counters.acts += 1;
        if let AgentAction::Answer { contact: Some(message), text, .. } = action {
            return self.reply(agent_id, message, text);
        }
        self.world.agent_act(agent_id, action).map_err(ApiError::bad_request)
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

    pub fn leave(&mut self, agent_id: u32) -> Result<(), ApiError> {
        if !self.remove_agent(agent_id) {
            return Err(ApiError::unauthorized());
        }
        self.counters.leaves += 1;
        self.sessions_changed();
        Ok(())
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

    fn quiet_sim() -> Sim {
        let settings = Arc::new(Settings::default());
        let (frames, _) = broadcast::channel(4);
        Sim {
            world: World::new(world_config(&settings)),
            shelf: Arc::new(Shelf::new(settings.tick_period())),
            settings,
            sessions: BTreeMap::new(),
            next_agent_id: 1,
            watching: false,
            frames,
            counters: Counters::default(),
            tokens: Arc::new(TokenTable::default()),
            contact: ContactRing::default(),
            client_replies: BTreeMap::new(),
            egress: Arc::new(Egress::new(1 << 30)),
            last_broadcast: None,
        }
    }

    fn here() -> ClientKey {
        ClientKey::from_ip("10.0.0.1".parse().unwrap())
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

    #[test]
    fn agents_reply_to_the_box_twice_a_day_and_take_their_words_when_they_leave() {
        let mut sim = quiet_sim();
        let now = Instant::now();
        let wren = sim.join(here(), "Wren".to_string(), BTreeMap::new(), "a".repeat(64), now).unwrap().agent_id;
        let moss = sim.join(ClientKey::from_ip("10.0.0.2".parse().unwrap()), "Moss".to_string(), BTreeMap::new(), "b".repeat(64), now).unwrap().agent_id;
        sim.contact.absorb(vec![message(1), message(2)]);
        let observed = sim.observe(wren, now).unwrap();
        assert_eq!(observed.contact.len(), 2);
        let tick = sim.world.tick();
        sim.act(wren, reply(1, "Greetings from Wren"), now).unwrap();
        sim.act(wren, reply(2, "Still here"), now + Duration::from_secs(1)).unwrap();
        let refused = sim.act(wren, reply(2, "Once more"), now + Duration::from_secs(2)).unwrap_err();
        assert!(refused.message.contains("charter"), "{refused:?}");
        sim.act(moss, reply(1, "Hello box"), now).unwrap();
        let entries = sim.contact();
        assert_eq!(entries[0].replies.len(), 2);
        assert_eq!(entries[0].replies[0].tick, tick);
        assert!(sim.act(wren, reply(9, "lost"), now + Duration::from_secs(3)).is_err());
        let ticks = sim.world.tick();
        sim.world.step_n(24);
        assert!(sim.world.tick() > ticks);
        sim.act(wren, reply(2, "A new day"), now + Duration::from_secs(4)).unwrap();
        sim.leave(wren).unwrap();
        let entries = sim.contact();
        assert!(entries.iter().flat_map(|e| e.replies.iter()).filter(|r| r.agent_id == wren).all(|r| r.text == crate::contact::WITHDRAWN && r.name.is_empty()));
        assert!(!sim.shelf.contact().contains("Wren"));
        assert_eq!(entries[0].replies[1].text, "Hello box");
        assert_eq!(sim.counters.contact_replies, 4);
        assert!(sim.shelf.contact().contains("Hello box"));
        assert!(!sim.shelf.contact().contains("Greetings from Wren"));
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
        for (n, name) in ["Ash", "Birch", "Cedar"].into_iter().enumerate() {
            agents.push(sim.join(here(), name.to_string(), BTreeMap::new(), format!("{n}").repeat(64), now).unwrap().agent_id);
        }
        let refused = sim.join(here(), "Damson".to_string(), BTreeMap::new(), "d".repeat(64), now).unwrap_err();
        assert_eq!(refused.status, axum::http::StatusCode::TOO_MANY_REQUESTS);
        assert!(refused.message.contains("one address"), "{refused:?}");
        let elsewhere = ClientKey::from_ip("10.0.0.7".parse().unwrap());
        sim.join(elsewhere, "Elder".to_string(), BTreeMap::new(), "e".repeat(64), now).unwrap();
        sim.leave(agents[0]).unwrap();
        sim.join(here(), "Damson".to_string(), BTreeMap::new(), "d".repeat(64), now).unwrap();
    }

    #[test]
    fn rejoining_does_not_reset_the_reply_quota_of_an_address() {
        let mut sim = quiet_sim();
        let now = Instant::now();
        let first = sim.join(here(), "Wren".to_string(), BTreeMap::new(), "a".repeat(64), now).unwrap().agent_id;
        sim.contact.absorb(vec![message(1)]);
        sim.act(first, reply(1, "one"), now).unwrap();
        sim.act(first, reply(1, "two"), now + Duration::from_secs(1)).unwrap();
        sim.leave(first).unwrap();
        let again = sim.join(here(), "Wren Again".to_string(), BTreeMap::new(), "b".repeat(64), now).unwrap().agent_id;
        let refused = sim.act(again, reply(1, "three"), now + Duration::from_secs(2)).unwrap_err();
        assert!(refused.message.contains("per address"), "{refused:?}");
        let other = sim.join(ClientKey::from_ip("10.0.0.9".parse().unwrap()), "Moss".to_string(), BTreeMap::new(), "c".repeat(64), now).unwrap().agent_id;
        sim.act(other, reply(1, "hello"), now).unwrap();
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
        let wren = sim.join(here(), "Wren".to_string(), BTreeMap::new(), "a".repeat(64), now).unwrap().agent_id;
        sim.observe(wren, now).unwrap();
        sim.observe(wren, now + Duration::from_millis(200)).unwrap();
        sim.egress.record(1000);
        let Err(refused) = sim.observe(wren, now + Duration::from_secs(1)) else { panic!("an over-budget observe got through") };
        assert_eq!(refused.status, axum::http::StatusCode::TOO_MANY_REQUESTS);
        assert!(refused.message.contains("once a minute"), "{refused:?}");
        assert_eq!(refused.retry_after, Some(60));
        sim.act(wren, AgentAction::Rest, now + Duration::from_secs(2)).unwrap();
        assert!(sim.observe(wren, now + Duration::from_secs(59)).is_err());
        sim.observe(wren, now + Duration::from_millis(60_200)).unwrap();
        assert!(sim.observe(wren, now + Duration::from_secs(61)).is_err());
    }

    #[test]
    fn the_spectator_terrain_envelope_matches_the_old_shape() {
        let text = spectator_terrain(r#"{"width":2}"#);
        let value: serde_json::Value = serde_json::from_str(text.as_str()).unwrap();
        assert_eq!(value, serde_json::json!({ "type": "terrain", "terrain": { "width": 2 } }));
    }
}

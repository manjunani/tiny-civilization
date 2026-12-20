use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

use civ_core::{Event, FRAME_EVENT_LIMIT, Frame, SNAPSHOT_EVENT_LIMIT};
use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};
use serde_json::{Map, Value};
use tokio::sync::watch;
use tokio::time::{Duration, Instant, timeout};

use crate::delta::ColdState;
use crate::sim::Counters;

pub const EVENT_RING: usize = 500;

#[derive(Clone, Copy, Debug, Default)]
pub struct Status {
    pub tick: u64,
    pub agents: usize,
    pub dormant: usize,
    pub spectators: usize,
    pub counters: Counters,
}

#[derive(Clone, Debug)]
pub struct Cached {
    pub body: Arc<str>,
    pub etag: Arc<str>,
}

pub fn etag_of(bytes: &[u8]) -> String {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100_0000_01b3);
    }
    format!("\"{hash:016x}-{:x}\"", bytes.len())
}

impl Cached {
    pub fn new(body: Arc<str>) -> Cached {
        let etag = Arc::from(etag_of(body.as_bytes()));
        Cached { body, etag }
    }

    pub fn from_text(text: &str) -> Cached {
        Cached::new(Arc::from(text))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Since {
    Event(u64),
    Tick(u64),
}

#[derive(Serialize)]
pub struct FrameReply<'a> {
    #[serde(flatten)]
    pub frame: &'a Frame,
    pub last_event_id: u64,
    pub oldest_event_id: Option<u64>,
    pub events_truncated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cold_versions: Option<&'a serde_json::Value>,
}

pub struct FrameCache {
    pub default: Cached,
    pub frame: Option<Frame>,
    pub cold: Option<ColdState>,
    fields: OnceLock<Option<Map<String, Value>>>,
}

struct SinceReply<'a> {
    fields: &'a Map<String, Value>,
    unchanged: &'a [&'static str],
    events: &'a [Event],
    last_event_id: u64,
    oldest_event_id: Option<u64>,
    events_truncated: bool,
    cold_versions: Option<&'a Value>,
}

impl Serialize for SinceReply<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(None)?;
        for (key, value) in self.fields {
            if key != "events" && !self.unchanged.contains(&key.as_str()) {
                map.serialize_entry(key, value)?;
            }
        }
        map.serialize_entry("events", self.events)?;
        map.serialize_entry("last_event_id", &self.last_event_id)?;
        map.serialize_entry("oldest_event_id", &self.oldest_event_id)?;
        map.serialize_entry("events_truncated", &self.events_truncated)?;
        if let Some(versions) = self.cold_versions {
            map.serialize_entry("cold_versions", versions)?;
        }
        map.serialize_entry("unchanged_lists", self.unchanged)?;
        map.end()
    }
}

fn since_tick(events: &[Event], since: Since) -> Option<u64> {
    match since {
        Since::Tick(tick) => Some(tick),
        Since::Event(id) => events.iter().find(|event| event.id == id).map(|event| event.tick),
    }
}

pub fn select_events(all: &[Event], since: Option<Since>) -> (Vec<Event>, bool) {
    match since {
        None => {
            let skip = all.len().saturating_sub(SNAPSHOT_EVENT_LIMIT);
            (all[skip..].to_vec(), skip > 0)
        }
        Some(Since::Event(id)) => {
            let gap = all.first().is_some_and(|first| first.id > id.saturating_add(1));
            let after: Vec<&Event> = all.iter().filter(|event| event.id > id).collect();
            let truncated = gap || after.len() > FRAME_EVENT_LIMIT;
            (after.into_iter().take(FRAME_EVENT_LIMIT).cloned().collect(), truncated)
        }
        Some(Since::Tick(tick)) => {
            let gap = all.len() >= EVENT_RING && all.first().is_some_and(|first| first.tick > tick);
            let after: Vec<&Event> = all.iter().filter(|event| event.tick > tick).collect();
            let truncated = gap || after.len() > FRAME_EVENT_LIMIT;
            (after.into_iter().take(FRAME_EVENT_LIMIT).cloned().collect(), truncated)
        }
    }
}

pub fn frame_reply(full: &Frame, since: Option<Since>) -> Option<String> {
    frame_reply_with(full, since, None)
}

pub fn frame_reply_with(full: &Frame, since: Option<Since>, cold_versions: Option<&serde_json::Value>) -> Option<String> {
    let (events, truncated) = select_events(&full.events, since);
    let last_event_id = full.events.last().map_or(0, |event| event.id);
    let oldest_event_id = full.events.first().map(|event| event.id);
    let frame = Frame { events, ..full.clone() };
    serde_json::to_string(&FrameReply { frame: &frame, last_event_id, oldest_event_id, events_truncated: truncated, cold_versions }).ok()
}

impl FrameCache {
    pub fn empty() -> FrameCache {
        FrameCache { default: Cached::from_text("null"), frame: None, cold: None, fields: OnceLock::new() }
    }

    pub fn of(frame: Frame) -> Option<FrameCache> {
        let default = Cached::new(Arc::from(frame_reply(&frame, None)?));
        Some(FrameCache { default, frame: Some(frame), cold: None, fields: OnceLock::new() })
    }

    pub fn with_cold(frame: Frame, cold: ColdState) -> Option<FrameCache> {
        let default = Cached::new(Arc::from(frame_reply_with(&frame, None, Some(&cold.versions))?));
        Some(FrameCache { default, frame: Some(frame), cold: Some(cold), fields: OnceLock::new() })
    }

    pub fn since_reply(&self, since: Since) -> Option<String> {
        let full = self.frame.as_ref()?;
        let fields = self
            .fields
            .get_or_init(|| match serde_json::to_value(full) {
                Ok(Value::Object(map)) => Some(map),
                _ => None,
            })
            .as_ref()?;
        let unchanged = match (&self.cold, since_tick(&full.events, since)) {
            (Some(cold), Some(tick)) => cold.unchanged_since(tick),
            _ => Vec::new(),
        };
        let (events, events_truncated) = select_events(&full.events, Some(since));
        let reply = SinceReply {
            fields,
            unchanged: &unchanged,
            events: &events,
            last_event_id: full.events.last().map_or(0, |event| event.id),
            oldest_event_id: full.events.first().map(|event| event.id),
            events_truncated,
            cold_versions: self.cold.as_ref().map(|cold| &cold.versions),
        };
        serde_json::to_string(&reply).ok()
    }
}

pub struct Lazy<T> {
    wanted: AtomicBool,
    value: watch::Sender<Stamped<T>>,
}

#[derive(Clone)]
struct Stamped<T> {
    tick: u64,
    value: T,
}

impl<T: Clone> Lazy<T> {
    fn new(value: T) -> Lazy<T> {
        let (value, _) = watch::channel(Stamped { tick: 0, value });
        Lazy { wanted: AtomicBool::new(false), value }
    }

    pub(crate) fn want(&self) {
        self.wanted.store(true, Ordering::Release);
    }

    pub(crate) fn take_wanted(&self) -> bool {
        self.wanted.swap(false, Ordering::AcqRel)
    }

    pub(crate) fn publish(&self, tick: u64, value: T) {
        self.value.send_replace(Stamped { tick, value });
    }

    async fn read(&self, tick: u64, patience: Duration) -> T {
        self.want();
        let mut receiver = self.value.subscribe();
        if receiver.borrow_and_update().tick >= tick {
            return receiver.borrow().value.clone();
        }
        let _ = timeout(patience, receiver.changed()).await;
        receiver.borrow().value.clone()
    }
}

pub struct Shelf {
    status: watch::Sender<Status>,
    agents: watch::Sender<Cached>,
    contact: watch::Sender<Cached>,
    pub(crate) frame: Lazy<Arc<FrameCache>>,
    pub(crate) chronicle: Lazy<Cached>,
    pub(crate) recap: Lazy<Cached>,
    pub(crate) story: Lazy<Cached>,
    pub(crate) terrain: Lazy<Cached>,
    advanced: Mutex<(u64, Instant)>,
    patience: Duration,
}

impl Shelf {
    pub fn new(tick_period: Duration) -> Shelf {
        let empty = Cached::from_text("null");
        let (status, _) = watch::channel(Status::default());
        let (agents, _) = watch::channel(Cached::from_text("{}"));
        let (contact, _) = watch::channel(Cached::from_text("[]"));
        Shelf {
            status,
            agents,
            contact,
            frame: Lazy::new(Arc::new(FrameCache::empty())),
            chronicle: Lazy::new(empty.clone()),
            recap: Lazy::new(empty.clone()),
            story: Lazy::new(empty.clone()),
            terrain: Lazy::new(empty),
            advanced: Mutex::new((0, Instant::now())),
            patience: (tick_period * 2).clamp(Duration::from_millis(50), Duration::from_secs(1)),
        }
    }

    pub fn status(&self) -> Status {
        *self.status.borrow()
    }

    pub fn agents(&self) -> Cached {
        self.agents.borrow().clone()
    }

    pub fn contact(&self) -> Cached {
        self.contact.borrow().clone()
    }

    pub async fn frame(&self) -> Arc<FrameCache> {
        self.frame.read(self.status().tick, self.patience).await
    }

    pub async fn chronicle(&self) -> Cached {
        self.chronicle.read(self.status().tick, self.patience).await
    }

    pub async fn recap(&self) -> Cached {
        self.recap.read(self.status().tick, self.patience).await
    }

    pub async fn story(&self) -> Cached {
        self.story.read(self.status().tick, self.patience).await
    }

    pub async fn terrain(&self) -> Cached {
        self.terrain.read(self.status().tick, self.patience).await
    }

    pub fn stalled_for(&self, now: Instant) -> Duration {
        let (_, at) = *self.advanced.lock().unwrap_or_else(PoisonError::into_inner);
        now.saturating_duration_since(at)
    }

    pub(crate) fn publish_status(&self, status: Status) {
        {
            let mut advanced = self.advanced.lock().unwrap_or_else(PoisonError::into_inner);
            if advanced.0 != status.tick {
                *advanced = (status.tick, Instant::now());
            }
        }
        self.status.send_replace(status);
    }

    pub(crate) fn publish_agents(&self, agents: Arc<str>) {
        self.agents.send_replace(Cached::new(agents));
    }

    pub(crate) fn publish_contact(&self, contact: Arc<str>) {
        self.contact.send_replace(Cached::new(contact));
    }

    pub(crate) fn publish_terrain(&self, tick: u64, terrain: Arc<str>) {
        let unchanged = self.terrain.value.borrow().value.body == terrain;
        if unchanged {
            self.terrain.value.send_modify(|stamped| stamped.tick = tick);
        } else {
            self.terrain.publish(tick, Cached::new(terrain));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(id: u64, tick: u64) -> Event {
        serde_json::from_value(serde_json::json!({
            "id": id, "tick": tick, "kind": "Birth", "text": format!("event {id}"), "citizens": [], "x": 0, "y": 0
        }))
        .unwrap()
    }

    #[tokio::test]
    async fn a_read_waits_for_a_fresh_publish_and_never_blocks_long() {
        let shelf = Arc::new(Shelf::new(Duration::from_millis(20)));
        shelf.chronicle.publish(1, Cached::from_text("old"));
        shelf.publish_status(Status { tick: 1, ..Status::default() });
        assert_eq!(&*shelf.chronicle().await.body, "old");
        shelf.publish_status(Status { tick: 2, ..Status::default() });
        let reader = {
            let shelf = Arc::clone(&shelf);
            tokio::spawn(async move { shelf.chronicle().await })
        };
        tokio::time::sleep(Duration::from_millis(5)).await;
        assert!(shelf.chronicle.take_wanted());
        shelf.chronicle.publish(2, Cached::from_text("new"));
        assert_eq!(&*reader.await.unwrap().body, "new");
        shelf.publish_status(Status { tick: 3, ..Status::default() });
        assert_eq!(&*shelf.chronicle().await.body, "new", "a missed publish falls back to the last value");
    }

    #[tokio::test(start_paused = true)]
    async fn the_shelf_knows_how_long_the_tick_has_stood_still() {
        let shelf = Shelf::new(Duration::from_millis(250));
        shelf.publish_status(Status { tick: 1, ..Status::default() });
        tokio::time::advance(Duration::from_secs(2)).await;
        assert_eq!(shelf.stalled_for(Instant::now()), Duration::from_secs(2));
        shelf.publish_status(Status { tick: 1, agents: 3, ..Status::default() });
        assert_eq!(shelf.stalled_for(Instant::now()), Duration::from_secs(2), "a status without a new tick is not progress");
        shelf.publish_status(Status { tick: 2, ..Status::default() });
        assert_eq!(shelf.stalled_for(Instant::now()), Duration::ZERO);
    }

    #[test]
    fn etags_follow_the_bytes() {
        assert_eq!(etag_of(b"abc"), etag_of(b"abc"));
        assert_ne!(etag_of(b"abc"), etag_of(b"abd"));
        assert!(etag_of(b"").starts_with('"') && etag_of(b"").ends_with('"'));
        let terrain = Shelf::new(Duration::from_millis(250));
        terrain.publish_terrain(1, Arc::from("tiles"));
        let first = terrain.terrain.value.borrow().value.etag.clone();
        terrain.publish_terrain(2, Arc::from("tiles"));
        assert_eq!(terrain.terrain.value.borrow().value.etag, first);
        assert_eq!(terrain.terrain.value.borrow().tick, 2);
    }

    #[test]
    fn events_are_chosen_by_cursor_and_bounded() {
        let all: Vec<Event> = (1..=300).map(|id| event(id, id * 2)).collect();
        let (latest, truncated) = select_events(&all, None);
        assert_eq!(latest.len(), SNAPSHOT_EVENT_LIMIT);
        assert_eq!(latest.last().unwrap().id, 300);
        assert!(truncated);
        let (after, truncated) = select_events(&all, Some(Since::Event(290)));
        assert_eq!(after.iter().map(|e| e.id).collect::<Vec<_>>(), (291..=300).collect::<Vec<_>>());
        assert!(!truncated);
        let (none, truncated) = select_events(&all, Some(Since::Event(300)));
        assert!(none.is_empty() && !truncated);
        let (paged, truncated) = select_events(&all, Some(Since::Event(0)));
        assert_eq!(paged.len(), FRAME_EVENT_LIMIT);
        assert_eq!(paged[0].id, 1);
        assert!(truncated);
        let ring: Vec<Event> = all[100..].to_vec();
        let (_, gap) = select_events(&ring, Some(Since::Event(50)));
        assert!(gap, "events lost from the ring are reported");
        let (by_tick, truncated) = select_events(&all, Some(Since::Tick(590)));
        assert_eq!(by_tick.iter().map(|e| e.id).collect::<Vec<_>>(), (296..=300).collect::<Vec<_>>());
        assert!(!truncated);
    }
}

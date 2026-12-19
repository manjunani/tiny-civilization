use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use tokio::sync::watch;
use tokio::time::{Duration, Instant, timeout};

use crate::sim::Counters;

#[derive(Clone, Copy, Debug, Default)]
pub struct Status {
    pub tick: u64,
    pub agents: usize,
    pub spectators: usize,
    pub counters: Counters,
}

#[derive(Clone)]
struct Stamped<T> {
    tick: u64,
    value: T,
}

pub struct Lazy<T> {
    wanted: AtomicBool,
    value: watch::Sender<Stamped<T>>,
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
    agents: watch::Sender<Arc<str>>,
    contact: watch::Sender<Arc<str>>,
    pub(crate) frame: Lazy<Arc<str>>,
    pub(crate) chronicle: Lazy<Arc<str>>,
    pub(crate) terrain: Lazy<Arc<str>>,
    advanced: Mutex<(u64, Instant)>,
    patience: Duration,
}

impl Shelf {
    pub fn new(tick_period: Duration) -> Shelf {
        let empty: Arc<str> = Arc::from("null");
        let (status, _) = watch::channel(Status::default());
        let (agents, _) = watch::channel(Arc::from("[]"));
        let (contact, _) = watch::channel(Arc::from("[]"));
        Shelf {
            status,
            agents,
            contact,
            frame: Lazy::new(Arc::clone(&empty)),
            chronicle: Lazy::new(Arc::clone(&empty)),
            terrain: Lazy::new(empty),
            advanced: Mutex::new((0, Instant::now())),
            patience: (tick_period * 2).clamp(Duration::from_millis(50), Duration::from_secs(1)),
        }
    }

    pub fn status(&self) -> Status {
        *self.status.borrow()
    }

    pub fn agents(&self) -> Arc<str> {
        Arc::clone(&self.agents.borrow())
    }

    pub fn contact(&self) -> Arc<str> {
        Arc::clone(&self.contact.borrow())
    }

    pub async fn frame(&self) -> Arc<str> {
        self.frame.read(self.status().tick, self.patience).await
    }

    pub async fn chronicle(&self) -> Arc<str> {
        self.chronicle.read(self.status().tick, self.patience).await
    }

    pub async fn terrain(&self) -> Arc<str> {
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
        self.agents.send_replace(agents);
    }

    pub(crate) fn publish_contact(&self, contact: Arc<str>) {
        self.contact.send_replace(contact);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_read_waits_for_a_fresh_publish_and_never_blocks_long() {
        let shelf = Arc::new(Shelf::new(Duration::from_millis(20)));
        shelf.frame.publish(1, Arc::from("old"));
        shelf.publish_status(Status { tick: 1, ..Status::default() });
        assert_eq!(&*shelf.frame().await, "old");
        shelf.publish_status(Status { tick: 2, ..Status::default() });
        let reader = {
            let shelf = Arc::clone(&shelf);
            tokio::spawn(async move { shelf.frame().await })
        };
        tokio::time::sleep(Duration::from_millis(5)).await;
        assert!(shelf.frame.take_wanted());
        shelf.frame.publish(2, Arc::from("new"));
        assert_eq!(&*reader.await.unwrap(), "new");
        shelf.publish_status(Status { tick: 3, ..Status::default() });
        assert_eq!(&*shelf.frame().await, "new", "a missed publish falls back to the last value");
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
}

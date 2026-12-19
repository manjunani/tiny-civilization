use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

pub const MEBIBYTE: u64 = 1024 * 1024;
pub const SECONDS_PER_DAY: u64 = 86_400;
pub const BUDGET_REACHED: &str = "daily bandwidth budget reached, back tomorrow (UTC)";
pub const BUDGET_REASON: &str = "budget";
pub const THROTTLE_PERCENT: u64 = 80;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Open,
    Throttled,
    Exhausted,
}

impl Level {
    pub fn as_str(self) -> &'static str {
        match self {
            Level::Open => "open",
            Level::Throttled => "throttled",
            Level::Exhausted => "exhausted",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Usage {
    pub bytes_today: u64,
    pub budget_bytes: u64,
    pub level: Level,
}

pub struct Egress {
    budget_bytes: u64,
    day: AtomicU64,
    bytes: AtomicU64,
}

pub fn utc_day(now: SystemTime) -> u64 {
    now.duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs() / SECONDS_PER_DAY)
}

pub fn seconds_to_utc_midnight(now: SystemTime) -> u64 {
    let seconds = now.duration_since(UNIX_EPOCH).map_or(0, |since| since.as_secs());
    SECONDS_PER_DAY - seconds % SECONDS_PER_DAY
}

pub fn today() -> u64 {
    utc_day(SystemTime::now())
}

pub fn level_of(bytes: u64, budget_bytes: u64) -> Level {
    if bytes >= budget_bytes {
        Level::Exhausted
    } else if bytes.saturating_mul(100) >= budget_bytes.saturating_mul(THROTTLE_PERCENT) {
        Level::Throttled
    } else {
        Level::Open
    }
}

impl Egress {
    pub fn new(budget_bytes: u64) -> Egress {
        Egress::starting_on(budget_bytes, today())
    }

    pub fn starting_on(budget_bytes: u64, day: u64) -> Egress {
        Egress { budget_bytes: budget_bytes.max(1), day: AtomicU64::new(day), bytes: AtomicU64::new(0) }
    }

    pub fn budget_bytes(&self) -> u64 {
        self.budget_bytes
    }

    fn roll(&self, day: u64) {
        let seen = self.day.load(Ordering::Acquire);
        if day > seen && self.day.compare_exchange(seen, day, Ordering::AcqRel, Ordering::Acquire).is_ok() {
            self.bytes.store(0, Ordering::Release);
        }
    }

    pub fn record(&self, bytes: u64) {
        self.record_on(today(), bytes);
    }

    pub fn record_on(&self, day: u64, bytes: u64) {
        self.roll(day);
        self.bytes.fetch_add(bytes, Ordering::AcqRel);
    }

    pub fn level(&self) -> Level {
        self.level_on(today())
    }

    pub fn level_on(&self, day: u64) -> Level {
        self.usage_on(day).level
    }

    pub fn usage(&self) -> Usage {
        self.usage_on(today())
    }

    pub fn usage_on(&self, day: u64) -> Usage {
        self.roll(day);
        let bytes_today = self.bytes.load(Ordering::Acquire);
        Usage { bytes_today, budget_bytes: self.budget_bytes, level: level_of(bytes_today, self.budget_bytes) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn the_budget_opens_then_throttles_at_eighty_percent_then_refuses() {
        let egress = Egress::starting_on(1000, 7);
        assert_eq!(egress.level_on(7), Level::Open);
        egress.record_on(7, 799);
        assert_eq!(egress.level_on(7), Level::Open);
        egress.record_on(7, 1);
        assert_eq!(egress.level_on(7), Level::Throttled);
        egress.record_on(7, 199);
        assert_eq!(egress.level_on(7), Level::Throttled);
        egress.record_on(7, 1);
        assert_eq!(egress.level_on(7), Level::Exhausted);
        assert_eq!(egress.usage_on(7), Usage { bytes_today: 1000, budget_bytes: 1000, level: Level::Exhausted });
    }

    #[test]
    fn a_new_utc_day_resets_the_count_and_a_clock_step_back_does_not() {
        let egress = Egress::starting_on(1000, 7);
        egress.record_on(7, 5000);
        assert_eq!(egress.level_on(7), Level::Exhausted);
        assert_eq!(egress.level_on(6), Level::Exhausted, "a clock that steps back must not reopen the day");
        assert_eq!(egress.level_on(8), Level::Open);
        assert_eq!(egress.usage_on(8).bytes_today, 0);
        egress.record_on(8, 900);
        assert_eq!(egress.level_on(8), Level::Throttled);
        egress.record_on(7, 50);
        assert_eq!(egress.usage_on(8).bytes_today, 950, "late writes from yesterday count toward today");
    }

    #[test]
    fn utc_days_and_the_wait_until_midnight_come_from_the_wall_clock() {
        let noon = UNIX_EPOCH + Duration::from_secs(3 * SECONDS_PER_DAY + 12 * 3600);
        assert_eq!(utc_day(noon), 3);
        assert_eq!(seconds_to_utc_midnight(noon), 12 * 3600);
        let midnight = UNIX_EPOCH + Duration::from_secs(4 * SECONDS_PER_DAY);
        assert_eq!(utc_day(midnight), 4);
        assert_eq!(seconds_to_utc_midnight(midnight), SECONDS_PER_DAY);
    }

    #[test]
    fn a_zero_budget_is_treated_as_one_byte() {
        let egress = Egress::starting_on(0, 1);
        assert_eq!(egress.budget_bytes(), 1);
        assert_eq!(egress.level_on(1), Level::Open);
        egress.record_on(1, 1);
        assert_eq!(egress.level_on(1), Level::Exhausted);
    }
}

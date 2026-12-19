use std::sync::{Mutex, PoisonError};

use tokio::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rate {
    per_second: f64,
    burst: f64,
}

impl Rate {
    pub fn new(per_second: f64, burst: u32) -> Rate {
        Rate { per_second: per_second.max(f64::MIN_POSITIVE), burst: f64::from(burst.max(1)) }
    }

    pub fn per_minute(count: u32, burst: u32) -> Rate {
        Rate::new(f64::from(count.max(1)) / 60.0, burst)
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Bucket {
    tokens: f64,
    refilled: Instant,
}

impl Bucket {
    pub fn full(rate: Rate, now: Instant) -> Bucket {
        Bucket { tokens: rate.burst, refilled: now }
    }

    fn refill(&mut self, rate: Rate, now: Instant) {
        if now > self.refilled {
            let elapsed = now.duration_since(self.refilled).as_secs_f64();
            self.tokens = (self.tokens + elapsed * rate.per_second).min(rate.burst);
            self.refilled = now;
        }
    }

    pub fn take(&mut self, rate: Rate, now: Instant) -> Result<(), Duration> {
        self.refill(rate, now);
        if self.tokens >= 1.0 {
            self.tokens -= 1.0;
            return Ok(());
        }
        Err(Duration::from_secs_f64((1.0 - self.tokens) / rate.per_second))
    }

    pub fn is_full(&mut self, rate: Rate, now: Instant) -> bool {
        self.refill(rate, now);
        self.tokens >= rate.burst
    }
}

pub struct TokenBucket {
    rate: Rate,
    state: Mutex<Bucket>,
}

impl TokenBucket {
    pub fn new(per_second: f64, burst: u32) -> TokenBucket {
        TokenBucket::with_rate(Rate::new(per_second, burst))
    }

    pub fn per_minute(count: u32, burst: u32) -> TokenBucket {
        TokenBucket::with_rate(Rate::per_minute(count, burst))
    }

    fn with_rate(rate: Rate) -> TokenBucket {
        TokenBucket { rate, state: Mutex::new(Bucket::full(rate, Instant::now())) }
    }

    pub fn take(&self, now: Instant) -> Result<(), Duration> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner).take(self.rate, now)
    }
}

pub fn retry_after_seconds(wait: Duration) -> u64 {
    (wait.as_secs_f64().ceil() as u64).max(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bucket_allows_its_burst_then_refills_at_its_rate() {
        let bucket = TokenBucket::per_minute(6, 3);
        let start = Instant::now();
        for _ in 0..3 {
            assert!(bucket.take(start).is_ok());
        }
        let wait = bucket.take(start).unwrap_err();
        assert!(wait > Duration::from_secs(9) && wait <= Duration::from_secs(10), "{wait:?}");
        assert_eq!(retry_after_seconds(wait), 10);
        assert!(bucket.take(start + Duration::from_secs(10)).is_ok());
        assert!(bucket.take(start + Duration::from_secs(10)).is_err());
    }

    #[test]
    fn a_bucket_reports_when_it_is_full_again() {
        let rate = Rate::new(1.0, 2);
        let start = Instant::now();
        let mut bucket = Bucket::full(rate, start);
        assert!(bucket.take(rate, start).is_ok());
        assert!(!bucket.is_full(rate, start));
        assert!(bucket.is_full(rate, start + Duration::from_secs(1)));
    }
}

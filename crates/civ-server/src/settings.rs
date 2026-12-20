use std::time::Duration;

use civ_core::{CRADLES, Cradle, MapKind};

use crate::random;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Freedom,
    Directive,
}

impl Mode {
    pub fn parse(value: &str) -> Option<Mode> {
        match value.trim().to_ascii_lowercase().as_str() {
            "freedom" => Some(Mode::Freedom),
            "directive" => Some(Mode::Directive),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Mode::Freedom => "Freedom",
            Mode::Directive => "Directive",
        }
    }
}

#[derive(Clone, PartialEq, Eq)]
pub struct Secret(Vec<u8>);

impl Secret {
    pub fn new(bytes: Vec<u8>) -> Secret {
        Secret(bytes)
    }

    pub fn bytes(&self) -> &[u8] {
        &self.0
    }
}

impl std::fmt::Debug for Secret {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("Secret(redacted)")
    }
}

#[derive(Clone, Debug)]
pub struct Settings {
    pub port: u16,
    pub seed: u64,
    pub ticks_per_second: u32,
    pub max_agents: usize,
    pub operator_token: Option<String>,
    pub mode: Mode,
    pub map: MapKind,
    pub start: Option<Cradle>,
    pub spectator_fps: u32,
    pub public_url: String,
    pub public_url_configured: bool,
    pub idle_timeout: Duration,
    pub dormant_ttl: Duration,
    pub act_wait: Duration,
    pub acts_per_second: usize,
    pub observes_per_second: usize,
    pub max_spectators: usize,
    pub joins_per_minute: u32,
    pub join_burst: u32,
    pub reads_per_second: u32,
    pub read_burst: u32,
    pub max_concurrent_requests: usize,
    pub trusted_proxy_hops: usize,
    pub agents_per_ip: usize,
    pub spectators_per_ip: usize,
    pub reads_per_ip_per_second: u32,
    pub read_burst_per_ip: u32,
    pub joins_per_ip_per_minute: u32,
    pub join_burst_per_ip: u32,
    pub operator_attempts_per_minute: u32,
    pub operator_burst: u32,
    pub request_timeout: Duration,
    pub header_read_timeout: Duration,
    pub idle_connection_timeout: Duration,
    pub max_connections: usize,
    pub ws_send_timeout: Duration,
    pub ws_ping_interval: Duration,
    pub stall_floor: Duration,
    pub egress_budget_mb_per_day: u64,
    pub spectator_idle: Duration,
    pub polls: bool,
    pub poll_every: Duration,
    pub poll_length: Duration,
    pub passport_key: Secret,
    pub passport_key_configured: bool,
}

pub const MIN_PASSPORT_KEY_LEN: usize = 32;
pub const DEFAULT_POLL_MINUTES: u64 = 10;
pub const DEFAULT_POLL_SECONDS: u64 = 60;

pub const MIN_OPERATOR_TOKEN_LEN: usize = 32;
pub const MAX_TRUSTED_PROXY_HOPS: usize = 8;
pub const STALL_TICKS: u32 = 8;
pub const MAX_TOKEN_LEN: usize = 256;
pub const DEFAULT_EGRESS_BUDGET_MB_PER_DAY: u64 = 2048;
pub const MAX_EGRESS_BUDGET_MB_PER_DAY: u64 = 1_048_576;
pub const DEFAULT_MAX_SPECTATORS: usize = 30;
pub const DEFAULT_SPECTATOR_IDLE_MINUTES: u64 = 15;
pub const DEFAULT_AGENT_IDLE_MINUTES: u64 = 45;
pub const DORMANT_TTL: Duration = Duration::from_secs(24 * 3600);
pub const DEFAULT_ACT_WAIT: Duration = Duration::from_millis(1500);

impl Default for Settings {
    fn default() -> Settings {
        Settings {
            port: 8787,
            seed: 42,
            ticks_per_second: 4,
            max_agents: 24,
            operator_token: None,
            mode: Mode::Freedom,
            map: MapKind::Earth,
            start: None,
            spectator_fps: 2,
            public_url: "http://localhost:8787".to_string(),
            public_url_configured: false,
            idle_timeout: Duration::from_secs(DEFAULT_AGENT_IDLE_MINUTES * 60),
            dormant_ttl: DORMANT_TTL,
            act_wait: DEFAULT_ACT_WAIT,
            acts_per_second: 5,
            observes_per_second: 10,
            max_spectators: DEFAULT_MAX_SPECTATORS,
            joins_per_minute: 6,
            join_burst: 3,
            reads_per_second: 100,
            read_burst: 200,
            max_concurrent_requests: 256,
            trusted_proxy_hops: 0,
            agents_per_ip: 3,
            spectators_per_ip: 4,
            reads_per_ip_per_second: 5,
            read_burst_per_ip: 20,
            joins_per_ip_per_minute: 2,
            join_burst_per_ip: 2,
            operator_attempts_per_minute: 3,
            operator_burst: 3,
            request_timeout: Duration::from_secs(10),
            header_read_timeout: Duration::from_secs(10),
            idle_connection_timeout: Duration::from_secs(75),
            max_connections: 512,
            ws_send_timeout: Duration::from_secs(5),
            ws_ping_interval: Duration::from_secs(30),
            stall_floor: Duration::from_secs(3),
            egress_budget_mb_per_day: DEFAULT_EGRESS_BUDGET_MB_PER_DAY,
            spectator_idle: Duration::from_secs(DEFAULT_SPECTATOR_IDLE_MINUTES * 60),
            polls: false,
            poll_every: Duration::from_secs(DEFAULT_POLL_MINUTES * 60),
            poll_length: Duration::from_secs(DEFAULT_POLL_SECONDS),
            passport_key: Secret::new(b"tiny-civilization default passport key for tests".to_vec()),
            passport_key_configured: false,
        }
    }
}

impl Settings {
    pub fn from_env() -> Result<Settings, String> {
        Settings::from_lookup(|key| std::env::var(key).ok())
    }

    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> Result<Settings, String> {
        let defaults = Settings::default();
        let port = parse_or("PORT", &lookup, defaults.port)?;
        let seed = match lookup("SEED").filter(|value| !value.trim().is_empty()) {
            Some(value) => value.trim().parse::<u64>().map_err(|_| format!("SEED must be an unsigned integer, got '{value}'"))?,
            None => random::seed().map_err(|error| format!("could not read the OS RNG for a seed: {error}"))?,
        };
        let ticks_per_second = parse_or("TICKS_PER_SECOND", &lookup, defaults.ticks_per_second)?.clamp(1, 64);
        let max_agents = parse_or("MAX_AGENTS", &lookup, defaults.max_agents)?.clamp(1, 256);
        let spectator_fps = parse_or("SPECTATOR_FPS", &lookup, defaults.spectator_fps)?.clamp(1, 30);
        let trusted_proxy_hops = parse_or("TRUSTED_PROXY_HOPS", &lookup, defaults.trusted_proxy_hops)?;
        if trusted_proxy_hops > MAX_TRUSTED_PROXY_HOPS {
            return Err(format!("TRUSTED_PROXY_HOPS must be 0 to {MAX_TRUSTED_PROXY_HOPS}, got {trusted_proxy_hops}"));
        }
        let max_connections = parse_or("MAX_CONNECTIONS", &lookup, defaults.max_connections)?.clamp(16, 65_536);
        let max_spectators = parse_or("MAX_SPECTATORS", &lookup, defaults.max_spectators)?.clamp(1, 10_000);
        let egress_budget_mb_per_day = parse_or("EGRESS_BUDGET_MB_PER_DAY", &lookup, defaults.egress_budget_mb_per_day)?;
        if !(1..=MAX_EGRESS_BUDGET_MB_PER_DAY).contains(&egress_budget_mb_per_day) {
            return Err(format!(
                "EGRESS_BUDGET_MB_PER_DAY must be 1 to {MAX_EGRESS_BUDGET_MB_PER_DAY}, got {egress_budget_mb_per_day}"
            ));
        }
        let idle_minutes = parse_or("SPECTATOR_IDLE_MINUTES", &lookup, DEFAULT_SPECTATOR_IDLE_MINUTES)?.clamp(1, 24 * 60);
        let agent_idle_minutes = parse_or("AGENT_IDLE_MINUTES", &lookup, DEFAULT_AGENT_IDLE_MINUTES)?.clamp(1, 24 * 60);
        let mode = match lookup("MODE").filter(|value| !value.trim().is_empty()) {
            Some(value) => Mode::parse(&value).ok_or_else(|| format!("MODE must be Freedom or Directive, got '{value}'"))?,
            None => defaults.mode,
        };
        let map = match lookup("MAP").filter(|value| !value.trim().is_empty()) {
            Some(value) => parse_map(&value).ok_or_else(|| format!("MAP must be Earth or Island, got '{value}'"))?,
            None => defaults.map,
        };
        let start = match lookup("START").filter(|value| !value.trim().is_empty()) {
            Some(value) => Some(parse_cradle(&value).ok_or_else(|| {
                let names: Vec<String> = CRADLES.iter().map(|c| format!("{c:?}")).collect();
                format!("START must be one of {}, got '{value}'", names.join(", "))
            })?),
            None => None,
        };
        if start.is_some() && map != MapKind::Earth {
            return Err("START only applies to MAP=Earth".to_string());
        }
        let operator_token = match lookup("OPERATOR_TOKEN").map(|value| value.trim().to_string()).filter(|value| !value.is_empty()) {
            Some(token) if token.len() < MIN_OPERATOR_TOKEN_LEN => {
                return Err(format!(
                    "OPERATOR_TOKEN must be at least {MIN_OPERATOR_TOKEN_LEN} random characters, for example the output of `openssl rand -hex 32`"
                ));
            }
            Some(token) if token.len() > MAX_TOKEN_LEN => {
                return Err(format!(
                    "OPERATOR_TOKEN is {} characters; it must be at most {MAX_TOKEN_LEN}, the longest bearer token the server accepts",
                    token.len()
                ));
            }
            other => other,
        };
        let polls = match lookup("POLLS").map(|value| value.trim().to_ascii_lowercase()).filter(|value| !value.is_empty()) {
            None => false,
            Some(value) if matches!(value.as_str(), "on" | "true" | "1" | "yes") => true,
            Some(value) if matches!(value.as_str(), "off" | "false" | "0" | "no") => false,
            Some(value) => return Err(format!("POLLS must be on or off, got '{value}'")),
        };
        let poll_minutes = parse_or("POLL_MINUTES", &lookup, DEFAULT_POLL_MINUTES)?.clamp(2, 240);
        let poll_seconds = parse_or("POLL_SECONDS", &lookup, DEFAULT_POLL_SECONDS)?.clamp(20, 600);
        let (passport_key, passport_key_configured) = match lookup("PASSPORT_KEY").map(|value| value.trim().to_string()).filter(|value| !value.is_empty()) {
            Some(key) if key.len() < MIN_PASSPORT_KEY_LEN => {
                return Err(format!("PASSPORT_KEY must be at least {MIN_PASSPORT_KEY_LEN} characters, for example the output of `openssl rand -hex 32`"));
            }
            Some(key) if key.len() > MAX_TOKEN_LEN => return Err(format!("PASSPORT_KEY must be at most {MAX_TOKEN_LEN} characters")),
            Some(key) => (Secret::new(key.into_bytes()), true),
            None => {
                let mut bytes = vec![0u8; 32];
                getrandom::fill(&mut bytes).map_err(|error| format!("could not read the OS RNG for a passport key: {error}"))?;
                (Secret::new(bytes), false)
            }
        };
        let configured_url = lookup("PUBLIC_URL")
            .map(|value| value.trim().trim_end_matches('/').to_string())
            .filter(|value| !value.is_empty());
        let public_url_configured = configured_url.is_some();
        let public_url = configured_url.unwrap_or_else(|| format!("http://localhost:{port}"));
        Ok(Settings {
            port,
            seed,
            ticks_per_second,
            max_agents,
            operator_token,
            mode,
            map,
            start,
            spectator_fps,
            public_url,
            public_url_configured,
            trusted_proxy_hops,
            max_connections,
            max_spectators,
            egress_budget_mb_per_day,
            spectator_idle: Duration::from_secs(idle_minutes * 60),
            idle_timeout: Duration::from_secs(agent_idle_minutes * 60),
            polls,
            poll_every: Duration::from_secs(poll_minutes * 60),
            poll_length: Duration::from_secs(poll_seconds),
            passport_key,
            passport_key_configured,
            ..defaults
        })
    }

    pub fn stall_after(&self) -> Duration {
        (self.tick_period() * STALL_TICKS).max(self.stall_floor)
    }

    pub fn tick_period(&self) -> Duration {
        Duration::from_secs_f64(1.0 / f64::from(self.ticks_per_second))
    }

    pub fn broadcast_period(&self) -> Duration {
        Duration::from_secs_f64(1.0 / f64::from(self.spectator_fps))
    }

    pub fn egress_budget_bytes(&self) -> u64 {
        self.egress_budget_mb_per_day.saturating_mul(crate::budget::MEBIBYTE)
    }

    pub fn polls_open(&self) -> bool {
        self.polls && self.mode == Mode::Directive
    }

    pub fn sweep_period(&self) -> Duration {
        (self.idle_timeout / 2).clamp(Duration::from_millis(10), Duration::from_secs(1))
    }
}

fn normalized(value: &str) -> String {
    value.chars().filter(char::is_ascii_alphanumeric).collect::<String>().to_ascii_lowercase()
}

pub fn parse_map(value: &str) -> Option<MapKind> {
    match normalized(value).as_str() {
        "earth" => Some(MapKind::Earth),
        "island" => Some(MapKind::Island),
        _ => None,
    }
}

pub fn parse_cradle(value: &str) -> Option<Cradle> {
    let wanted = normalized(value);
    CRADLES.iter().copied().find(|cradle| normalized(&format!("{cradle:?}")) == wanted)
}

pub fn map_label(settings: &Settings) -> String {
    match (settings.map, settings.start) {
        (MapKind::Earth, Some(start)) => format!("Earth (start {start:?})"),
        (MapKind::Earth, None) => "Earth (start EastAfrica)".to_string(),
        (MapKind::Island, _) => "Island".to_string(),
    }
}

fn parse_or<T: std::str::FromStr>(key: &str, lookup: &impl Fn(&str) -> Option<String>, default: T) -> Result<T, String> {
    match lookup(key).filter(|value| !value.trim().is_empty()) {
        Some(value) => value.trim().parse::<T>().map_err(|_| format!("{key} has an invalid value '{value}'")),
        None => Ok(default),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn from(pairs: &[(&str, &str)]) -> Result<Settings, String> {
        let pairs: Vec<(String, String)> = pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        Settings::from_lookup(|key| pairs.iter().find(|(k, _)| k == key).map(|(_, v)| v.clone()))
    }

    #[test]
    fn operator_token_length_is_bounded_on_both_sides() {
        assert!(from(&[("SEED", "1"), ("OPERATOR_TOKEN", "short")]).unwrap_err().contains("at least"));
        let error = from(&[("SEED", "1"), ("OPERATOR_TOKEN", &"y".repeat(31))]).unwrap_err();
        assert!(error.contains("at least 32"), "{error}");
        assert!(from(&[("SEED", "1"), ("OPERATOR_TOKEN", &"y".repeat(32))]).is_ok());
        let long = "x".repeat(MAX_TOKEN_LEN + 1);
        let error = from(&[("SEED", "1"), ("OPERATOR_TOKEN", &long)]).unwrap_err();
        assert!(error.contains("at most 256"), "{error}");
        let fits = "x".repeat(MAX_TOKEN_LEN);
        assert_eq!(from(&[("SEED", "1"), ("OPERATOR_TOKEN", &fits)]).unwrap().operator_token, Some(fits));
    }

    #[test]
    fn map_defaults_to_earth_and_start_is_checked() {
        let unset = from(&[("SEED", "1")]).unwrap();
        assert_eq!(unset.map, MapKind::Earth);
        assert_eq!(unset.start, None);
        let island = from(&[("SEED", "1"), ("MAP", "island")]).unwrap();
        assert_eq!(island.map, MapKind::Island);
        let nile = from(&[("SEED", "1"), ("START", "nile")]).unwrap();
        assert_eq!(nile.start, Some(Cradle::Nile));
        assert_eq!(from(&[("SEED", "1"), ("START", "east_africa")]).unwrap().start, Some(Cradle::EastAfrica));
        assert!(from(&[("SEED", "1"), ("MAP", "mars")]).unwrap_err().contains("MAP"));
        assert!(from(&[("SEED", "1"), ("START", "Atlantis")]).unwrap_err().contains("YellowRiver"));
        assert!(from(&[("SEED", "1"), ("MAP", "Island"), ("START", "Nile")]).unwrap_err().contains("Earth"));
    }

    #[test]
    fn trusted_proxy_hops_default_to_none_and_are_bounded() {
        assert_eq!(from(&[("SEED", "1")]).unwrap().trusted_proxy_hops, 0);
        assert_eq!(from(&[("SEED", "1"), ("TRUSTED_PROXY_HOPS", "1")]).unwrap().trusted_proxy_hops, 1);
        assert!(from(&[("SEED", "1"), ("TRUSTED_PROXY_HOPS", "9")]).unwrap_err().contains("TRUSTED_PROXY_HOPS"));
        assert!(from(&[("SEED", "1"), ("TRUSTED_PROXY_HOPS", "-1")]).is_err());
    }

    #[test]
    fn a_stall_is_a_few_ticks_but_never_under_the_floor() {
        let slow = Settings { ticks_per_second: 1, ..Settings::default() };
        assert_eq!(slow.stall_after(), Duration::from_secs(8));
        let fast = Settings { ticks_per_second: 40, ..Settings::default() };
        assert_eq!(fast.stall_after(), Duration::from_secs(3));
    }

    #[test]
    fn cost_guards_have_safe_defaults_and_read_the_environment() {
        let unset = from(&[("SEED", "1")]).unwrap();
        assert_eq!(unset.max_spectators, 30);
        assert_eq!(unset.egress_budget_mb_per_day, 2048);
        assert_eq!(unset.egress_budget_bytes(), 2048 * 1024 * 1024);
        assert_eq!(unset.spectator_idle, Duration::from_secs(15 * 60));
        let set = from(&[("SEED", "1"), ("MAX_SPECTATORS", "5"), ("EGRESS_BUDGET_MB_PER_DAY", "100"), ("SPECTATOR_IDLE_MINUTES", "3")]).unwrap();
        assert_eq!(set.max_spectators, 5);
        assert_eq!(set.egress_budget_bytes(), 100 * 1024 * 1024);
        assert_eq!(set.spectator_idle, Duration::from_secs(180));
        assert!(from(&[("SEED", "1"), ("EGRESS_BUDGET_MB_PER_DAY", "0")]).unwrap_err().contains("EGRESS_BUDGET_MB_PER_DAY"));
        assert!(from(&[("SEED", "1"), ("EGRESS_BUDGET_MB_PER_DAY", "lots")]).is_err());
        assert_eq!(from(&[("SEED", "1"), ("MAX_SPECTATORS", "0")]).unwrap().max_spectators, 1);
        assert_eq!(from(&[("SEED", "1"), ("SPECTATOR_IDLE_MINUTES", "0")]).unwrap().spectator_idle, Duration::from_secs(60));
    }

    #[test]
    fn agents_doze_after_forty_five_quiet_minutes_and_keep_their_token_a_day() {
        let unset = from(&[("SEED", "1")]).unwrap();
        assert_eq!(unset.idle_timeout, Duration::from_secs(45 * 60));
        assert_eq!(unset.dormant_ttl, Duration::from_secs(24 * 3600));
        assert!(unset.act_wait <= Duration::from_secs(2));
        assert_eq!(from(&[("SEED", "1"), ("AGENT_IDLE_MINUTES", "30")]).unwrap().idle_timeout, Duration::from_secs(1800));
        assert_eq!(from(&[("SEED", "1"), ("AGENT_IDLE_MINUTES", "0")]).unwrap().idle_timeout, Duration::from_secs(60));
        assert!(from(&[("SEED", "1"), ("AGENT_IDLE_MINUTES", "soon")]).is_err());
    }

    #[test]
    fn polls_need_directive_mode_and_passport_keys_are_checked() {
        let unset = from(&[("SEED", "1")]).unwrap();
        assert!(!unset.polls && !unset.polls_open());
        assert!(!unset.passport_key_configured);
        assert_eq!(unset.passport_key.bytes().len(), 32);
        assert_ne!(from(&[("SEED", "1")]).unwrap().passport_key, unset.passport_key, "a fresh random key each boot");
        let freedom = from(&[("SEED", "1"), ("POLLS", "on")]).unwrap();
        assert!(freedom.polls && !freedom.polls_open(), "Freedom mode never runs polls");
        let directive = from(&[("SEED", "1"), ("POLLS", "on"), ("MODE", "Directive"), ("POLL_MINUTES", "1")]).unwrap();
        assert!(directive.polls_open());
        assert_eq!(directive.poll_every, Duration::from_secs(120));
        assert!(from(&[("SEED", "1"), ("POLLS", "maybe")]).unwrap_err().contains("POLLS"));
        assert!(from(&[("SEED", "1"), ("PASSPORT_KEY", "short")]).unwrap_err().contains("PASSPORT_KEY"));
        assert!(from(&[("SEED", "1"), ("PASSPORT_KEY", "0123456789abcdef0123")]).unwrap_err().contains("32"));
        let key = "0123456789abcdef0123456789abcdef";
        let keyed = from(&[("SEED", "1"), ("PASSPORT_KEY", key)]).unwrap();
        assert!(keyed.passport_key_configured);
        assert_eq!(keyed.passport_key.bytes(), key.as_bytes());
        assert!(!format!("{keyed:?}").contains(key), "the key never shows in debug output");
    }

    #[test]
    fn public_url_is_marked_when_configured() {
        let unset = from(&[("SEED", "1")]).unwrap();
        assert!(!unset.public_url_configured);
        assert_eq!(unset.public_url, "http://localhost:8787");
        let set = from(&[("SEED", "1"), ("PUBLIC_URL", "https://civ.example.org/")]).unwrap();
        assert!(set.public_url_configured);
        assert_eq!(set.public_url, "https://civ.example.org");
    }
}

use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::{Arc, Mutex, PoisonError};

use axum::http::HeaderMap;
use tokio::time::{Duration, Instant};

use crate::limits::{Bucket, Rate};
use crate::settings::Settings;

pub const FORWARDED_FOR: &str = "x-forwarded-for";
pub const MAX_TRACKED_CLIENTS: usize = 8192;
const FORGET_AFTER: Duration = Duration::from_secs(300);

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct ClientKey(IpAddr);

impl ClientKey {
    pub fn from_ip(ip: IpAddr) -> ClientKey {
        match ip {
            IpAddr::V4(v4) => ClientKey(IpAddr::V4(v4)),
            IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
                Some(v4) => ClientKey(IpAddr::V4(v4)),
                None => {
                    let prefix = u128::from(v6) & !((1u128 << 64) - 1);
                    ClientKey(IpAddr::V6(Ipv6Addr::from(prefix)))
                }
            },
        }
    }

    pub fn unknown() -> ClientKey {
        ClientKey(IpAddr::V4(Ipv4Addr::UNSPECIFIED))
    }

    pub fn ip(self) -> IpAddr {
        self.0
    }
}

fn parse_hop(hop: &str) -> Option<IpAddr> {
    let hop = hop.trim();
    hop.parse::<IpAddr>()
        .ok()
        .or_else(|| hop.parse::<SocketAddr>().ok().map(|address| address.ip()))
        .or_else(|| hop.strip_prefix('[').and_then(|rest| rest.strip_suffix(']')).and_then(|inner| inner.parse::<IpAddr>().ok()))
}

pub fn client_key(headers: &HeaderMap, peer: Option<SocketAddr>, trusted_proxy_hops: usize) -> ClientKey {
    let from_peer = || peer.map_or_else(ClientKey::unknown, |peer| ClientKey::from_ip(peer.ip()));
    if trusted_proxy_hops == 0 {
        return from_peer();
    }
    let hops: Vec<&str> = headers
        .get_all(FORWARDED_FOR)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(','))
        .map(str::trim)
        .filter(|hop| !hop.is_empty())
        .collect();
    let Some(index) = hops.len().checked_sub(trusted_proxy_hops) else {
        return from_peer();
    };
    parse_hop(hops[index]).map_or_else(from_peer, ClientKey::from_ip)
}

#[derive(Clone, Copy, Debug)]
pub struct ClientLimits {
    pub reads: Rate,
    pub joins: Rate,
    pub operator: Rate,
    pub spectators: usize,
}

impl ClientLimits {
    pub fn from_settings(settings: &Settings) -> ClientLimits {
        ClientLimits {
            reads: Rate::new(f64::from(settings.reads_per_ip_per_second.max(1)), settings.read_burst_per_ip),
            joins: Rate::per_minute(settings.joins_per_ip_per_minute, settings.join_burst_per_ip),
            operator: Rate::per_minute(settings.operator_attempts_per_minute, settings.operator_burst),
            spectators: settings.spectators_per_ip,
        }
    }
}

struct Client {
    reads: Bucket,
    joins: Bucket,
    operator: Bucket,
    spectators: usize,
    seen: Instant,
}

impl Client {
    fn new(limits: &ClientLimits, now: Instant) -> Client {
        Client {
            reads: Bucket::full(limits.reads, now),
            joins: Bucket::full(limits.joins, now),
            operator: Bucket::full(limits.operator, now),
            spectators: 0,
            seen: now,
        }
    }

    fn is_idle(&mut self, limits: &ClientLimits, now: Instant) -> bool {
        self.spectators == 0
            && self.reads.is_full(limits.reads, now)
            && self.joins.is_full(limits.joins, now)
            && self.operator.is_full(limits.operator, now)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Limit {
    Reads,
    Joins,
    Operator,
}

pub struct Clients {
    limits: ClientLimits,
    table: Mutex<HashMap<ClientKey, Client>>,
}

impl Clients {
    pub fn new(limits: ClientLimits) -> Clients {
        Clients { limits, table: Mutex::new(HashMap::new()) }
    }

    pub fn tracked(&self) -> usize {
        self.table.lock().unwrap_or_else(PoisonError::into_inner).len()
    }

    fn with_client<R>(&self, key: ClientKey, now: Instant, action: impl FnOnce(&mut Client, &ClientLimits) -> R) -> R {
        let mut table = self.table.lock().unwrap_or_else(PoisonError::into_inner);
        if !table.contains_key(&key) && table.len() >= MAX_TRACKED_CLIENTS {
            let limits = self.limits;
            table.retain(|_, client| !client.is_idle(&limits, now) && now.saturating_duration_since(client.seen) < FORGET_AFTER);
            if table.len() >= MAX_TRACKED_CLIENTS {
                table.retain(|_, client| client.spectators > 0);
            }
        }
        let client = table.entry(key).or_insert_with(|| Client::new(&self.limits, now));
        client.seen = now;
        action(client, &self.limits)
    }

    pub fn take(&self, key: ClientKey, limit: Limit, now: Instant) -> Result<(), Duration> {
        self.with_client(key, now, |client, limits| match limit {
            Limit::Reads => client.reads.take(limits.reads, now),
            Limit::Joins => client.joins.take(limits.joins, now),
            Limit::Operator => client.operator.take(limits.operator, now),
        })
    }

    pub fn spectate(self: &Arc<Self>, key: ClientKey) -> Option<SpectatorSlot> {
        let admitted = self.with_client(key, Instant::now(), |client, limits| {
            if client.spectators >= limits.spectators {
                return false;
            }
            client.spectators += 1;
            true
        });
        admitted.then(|| SpectatorSlot { clients: Arc::clone(self), key })
    }

    pub fn spectators(&self, key: ClientKey) -> usize {
        self.table.lock().unwrap_or_else(PoisonError::into_inner).get(&key).map_or(0, |client| client.spectators)
    }
}

pub struct SpectatorSlot {
    clients: Arc<Clients>,
    key: ClientKey,
}

impl Drop for SpectatorSlot {
    fn drop(&mut self) {
        let mut table = self.clients.table.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(client) = table.get_mut(&self.key) {
            client.spectators = client.spectators.saturating_sub(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    fn peer(ip: &str) -> Option<SocketAddr> {
        Some(SocketAddr::new(ip.parse().unwrap(), 40000))
    }

    fn forwarded(values: &[&str]) -> HeaderMap {
        let mut headers = HeaderMap::new();
        for value in values {
            headers.append(FORWARDED_FOR, HeaderValue::from_str(value).unwrap());
        }
        headers
    }

    fn key(ip: &str) -> ClientKey {
        ClientKey::from_ip(ip.parse().unwrap())
    }

    #[test]
    fn the_forwarded_header_is_ignored_without_trusted_hops() {
        let headers = forwarded(&["1.2.3.4"]);
        assert_eq!(client_key(&headers, peer("10.0.0.9"), 0), key("10.0.0.9"));
        assert_eq!(client_key(&headers, None, 0), ClientKey::unknown());
    }

    #[test]
    fn trusted_hops_pick_from_the_right() {
        let headers = forwarded(&["6.6.6.6, 1.2.3.4", "10.0.0.2"]);
        assert_eq!(client_key(&headers, peer("10.0.0.9"), 1), key("10.0.0.2"));
        assert_eq!(client_key(&headers, peer("10.0.0.9"), 2), key("1.2.3.4"));
        assert_eq!(client_key(&headers, peer("10.0.0.9"), 3), key("6.6.6.6"));
        assert_eq!(client_key(&headers, peer("10.0.0.9"), 4), key("10.0.0.9"), "too few hops falls back to the peer");
        assert_eq!(client_key(&forwarded(&["junk"]), peer("10.0.0.9"), 1), key("10.0.0.9"));
        assert_eq!(client_key(&forwarded(&["1.2.3.4:5678"]), peer("10.0.0.9"), 1), key("1.2.3.4"));
        assert_eq!(client_key(&forwarded(&["[2001:db8::1]"]), peer("10.0.0.9"), 1), key("2001:db8::1"));
    }

    #[test]
    fn ipv6_clients_share_their_slash_64_and_mapped_v4_is_v4() {
        assert_eq!(key("2001:db8:1:2:aaaa::1"), key("2001:db8:1:2:bbbb::2"));
        assert_ne!(key("2001:db8:1:2::1"), key("2001:db8:1:3::1"));
        assert_eq!(key("::ffff:1.2.3.4"), key("1.2.3.4"));
    }

    fn limits() -> ClientLimits {
        ClientLimits { reads: Rate::new(1.0, 2), joins: Rate::per_minute(2, 2), operator: Rate::per_minute(3, 3), spectators: 2 }
    }

    #[test]
    fn each_address_has_its_own_buckets() {
        let clients = Clients::new(limits());
        let now = Instant::now();
        let (a, b) = (key("1.1.1.1"), key("2.2.2.2"));
        assert!(clients.take(a, Limit::Joins, now).is_ok());
        assert!(clients.take(a, Limit::Joins, now).is_ok());
        let wait = clients.take(a, Limit::Joins, now).unwrap_err();
        assert!(wait > Duration::from_secs(25), "{wait:?}");
        assert!(clients.take(b, Limit::Joins, now).is_ok());
        assert!(clients.take(a, Limit::Reads, now).is_ok());
        assert!(clients.take(a, Limit::Joins, now + Duration::from_secs(30)).is_ok());
    }

    #[test]
    fn spectator_slots_are_held_until_dropped() {
        let clients = Arc::new(Clients::new(limits()));
        let a = key("1.1.1.1");
        let first = clients.spectate(a).unwrap();
        let _second = clients.spectate(a).unwrap();
        assert!(clients.spectate(a).is_none());
        assert!(clients.spectate(key("2.2.2.2")).is_some());
        drop(first);
        assert_eq!(clients.spectators(a), 1);
        assert!(clients.spectate(a).is_some());
    }

    #[test]
    fn the_table_forgets_idle_clients_when_it_is_full() {
        let clients = Arc::new(Clients::new(limits()));
        let now = Instant::now();
        let watcher = key("9.9.9.9");
        let _slot = clients.spectate(watcher).unwrap();
        for n in 0..MAX_TRACKED_CLIENTS as u32 {
            let ip = IpAddr::V4(Ipv4Addr::from(0x0A00_0000 + n));
            let _ = clients.take(ClientKey::from_ip(ip), Limit::Reads, now);
        }
        assert!(clients.tracked() <= MAX_TRACKED_CLIENTS);
        let _ = clients.take(key("8.8.8.8"), Limit::Reads, now + Duration::from_secs(1));
        assert!(clients.tracked() < MAX_TRACKED_CLIENTS);
        assert_eq!(clients.spectators(watcher), 1, "a client with an open socket is never forgotten");
    }
}

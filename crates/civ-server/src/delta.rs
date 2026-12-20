use std::collections::BTreeMap;

use civ_core::{Frame, GOALS, OCCUPATIONS};
use serde_json::{Map, Value, json};
use tokio::time::{Duration, Instant};

pub const REFRESH_PERIOD: Duration = Duration::from_secs(300);

pub const CITIZEN_FIELDS: [&str; 11] = ["id", "x", "y", "occupation", "goal", "health", "hunger", "energy", "age", "settlement", "flags"];
pub const NAME_FIELDS: [&str; 4] = ["id", "name", "mark", "house"];
pub const SETTLEMENT_FIELDS: [&str; 8] = ["id", "population", "food", "wood", "stone", "awareness", "faith", "sick"];
const SETTLEMENT_VOLATILE: [&str; 12] =
    ["population", "food", "wood", "stone", "awareness", "faith", "sick", "progress", "energy", "prices", "wealth_spread", "camp"];

pub const COLD_LISTS: [&str; 29] = [
    "legend",
    "names",
    "buildings",
    "settlements",
    "weather_cells",
    "kardashev",
    "wonders",
    "houses",
    "rivalries",
    "prophecies",
    "graves",
    "stones",
    "ruins",
    "religions",
    "roads",
    "ties",
    "leagues",
    "herds",
    "hazards",
    "outbreaks",
    "climate",
    "cradle",
    "net_questions",
    "institutions",
    "councils",
    "writings",
    "endings",
    "capsule",
    "scenario_brief",
];

const SETTLEMENT_COARSE: [&str; 2] = ["records", "peak_population"];
const COARSE_STEP: i64 = 10;
const ALWAYS_FRESH_FOR_SINCE: [&str; 1] = ["settlements"];

const LISTS_ABSENT_AS_NULL: [&str; 6] = ["kardashev", "climate", "cradle", "legend", "capsule", "scenario_brief"];
const FLAG_AGENT: u64 = 1;
const FLAG_DORMANT: u64 = 2;
const FLAG_SICK: u64 = 4;

#[derive(Clone, Copy, Debug, Default)]
struct Entry {
    hash: u64,
    version: u64,
    changed_tick: u64,
    sent_version: u64,
    sent_at: Option<Instant>,
}

#[derive(Debug, Default)]
pub struct ColdLists {
    entries: BTreeMap<&'static str, Entry>,
    cursor: usize,
}

fn fnv(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100_0000_01b3);
    }
    hash
}

fn legend() -> Value {
    let names = |items: Vec<String>| Value::Array(items.into_iter().map(Value::String).collect());
    json!({
        "citizen_fields": CITIZEN_FIELDS,
        "settlement_fields": SETTLEMENT_FIELDS,
        "name_fields": NAME_FIELDS,
        "occupations": names(OCCUPATIONS.iter().map(|o| format!("{o:?}")).collect()),
        "goals": names(GOALS.iter().map(|g| format!("{g:?}")).collect()),
        "flags": { "agent": FLAG_AGENT, "dormant": FLAG_DORMANT, "sick": FLAG_SICK },
    })
}

fn names_of(frame: &Frame) -> Value {
    Value::Array(frame.citizens.iter().map(|c| json!([c.id, c.name, c.mark, c.house.unwrap_or(0)])).collect())
}

fn cold_value(frame: &Frame, full: &Map<String, Value>, key: &str) -> Value {
    match key {
        "legend" => legend(),
        "names" => names_of(frame),
        _ => full.get(key).cloned().unwrap_or_else(|| if LISTS_ABSENT_AS_NULL.contains(&key) { Value::Null } else { Value::Array(Vec::new()) }),
    }
}

fn coarse(value: &Value) -> Value {
    value.as_i64().map_or_else(|| value.clone(), |number| json!(number.div_euclid(COARSE_STEP)))
}

fn fingerprint(key: &str, value: &Value) -> u64 {
    if key != "settlements" {
        return fnv(value.to_string().as_bytes());
    }
    let mut steady = value.clone();
    if let Value::Array(items) = &mut steady {
        for item in items.iter_mut() {
            if let Value::Object(fields) = item {
                for volatile in SETTLEMENT_VOLATILE {
                    fields.remove(volatile);
                }
                for counter in SETTLEMENT_COARSE {
                    if let Some(field) = fields.get_mut(counter) {
                        *field = coarse(field);
                    }
                }
                if let Some(Value::Array(relations)) = fields.get_mut("relations") {
                    for relation in relations.iter_mut() {
                        if let Some(value) = relation.get_mut("value") {
                            *value = coarse(value);
                        }
                    }
                }
            }
        }
    }
    fnv(steady.to_string().as_bytes())
}

fn compact_citizens(frame: &Frame) -> Value {
    let occupation = |o| OCCUPATIONS.iter().position(|x| *x == o).unwrap_or(0);
    let goal = |g| GOALS.iter().position(|x| *x == g).unwrap_or(0);
    Value::Array(
        frame
            .citizens
            .iter()
            .map(|c| {
                let flags = u64::from(c.agent) * FLAG_AGENT + u64::from(c.dormant) * FLAG_DORMANT + u64::from(c.sick) * FLAG_SICK;
                json!([
                    c.id,
                    c.x,
                    c.y,
                    occupation(c.occupation),
                    goal(c.goal),
                    c.health,
                    c.hunger,
                    c.energy,
                    c.age,
                    c.settlement.unwrap_or(0),
                    flags
                ])
            })
            .collect(),
    )
}

fn settlement_stats(frame: &Frame) -> Value {
    Value::Array(
        frame
            .settlements
            .iter()
            .map(|s| json!([s.id, s.population, s.food, s.wood, s.stone, s.awareness, s.faith, s.sick]))
            .collect(),
    )
}

fn without_stats(value: Value) -> Value {
    let Value::Array(mut items) = value else {
        return value;
    };
    for item in items.iter_mut() {
        if let Value::Object(fields) = item {
            for field in SETTLEMENT_FIELDS.iter().filter(|field| **field != "id") {
                fields.remove(*field);
            }
        }
    }
    Value::Array(items)
}

#[derive(Clone, Debug, Default)]
pub struct ColdState {
    pub versions: Value,
    pub changed: BTreeMap<&'static str, u64>,
}

impl ColdState {
    pub fn unchanged_since(&self, tick: u64) -> Vec<&'static str> {
        self.changed
            .iter()
            .filter(|(key, changed)| **changed <= tick && !ALWAYS_FRESH_FOR_SINCE.contains(*key))
            .map(|(key, _)| *key)
            .collect()
    }
}

impl ColdLists {
    fn observe_one(&mut self, key: &'static str, value: &Value, tick: u64) -> u64 {
        let hash = fingerprint(key, value);
        let entry = self.entries.entry(key).or_default();
        if entry.version == 0 || entry.hash != hash {
            entry.hash = hash;
            entry.version += 1;
            entry.changed_tick = tick;
        }
        entry.version
    }

    pub fn observe(&mut self, frame: &Frame) -> ColdState {
        let full = match serde_json::to_value(frame) {
            Ok(Value::Object(map)) => map,
            _ => Map::new(),
        };
        let mut versions = Map::new();
        let mut changed = BTreeMap::new();
        for key in COLD_LISTS {
            let value = cold_value(frame, &full, key);
            versions.insert(key.to_string(), json!(self.observe_one(key, &value, frame.tick)));
            if full.contains_key(key) {
                changed.insert(key, self.entries.get(key).map_or(frame.tick, |entry| entry.changed_tick));
            }
        }
        ColdState { versions: Value::Object(versions), changed }
    }

    pub fn delta(&mut self, frame: &Frame, now: Instant) -> Option<String> {
        let mut full = match serde_json::to_value(frame) {
            Ok(Value::Object(map)) => map,
            _ => return None,
        };
        let mut cold = Map::new();
        let mut versions = Map::new();
        let mut refreshed = false;
        let start = self.cursor;
        for offset in 0..COLD_LISTS.len() {
            let key = COLD_LISTS[(start + offset) % COLD_LISTS.len()];
            let value = cold_value(frame, &full, key);
            let version = self.observe_one(key, &value, frame.tick);
            let entry = self.entries.entry(key).or_default();
            let stale = entry.sent_at.is_none_or(|at| now.saturating_duration_since(at) >= REFRESH_PERIOD);
            let changed = entry.sent_version != version;
            if changed || (stale && !refreshed) {
                if !changed {
                    refreshed = true;
                    self.cursor = (start + offset + 1) % COLD_LISTS.len();
                }
                entry.sent_version = version;
                entry.sent_at = Some(now);
                let items = if key == "settlements" { without_stats(value) } else { value };
                cold.insert(key.to_string(), json!({ "version": version, "items": items }));
            }
            versions.insert(key.to_string(), json!(version));
        }
        for key in COLD_LISTS {
            full.remove(key);
        }
        full.insert("citizens".to_string(), compact_citizens(frame));
        full.insert("settlement_stats".to_string(), settlement_stats(frame));
        full.insert("cold_versions".to_string(), Value::Object(versions));
        if !cold.is_empty() {
            full.insert("cold".to_string(), Value::Object(cold));
        }
        serde_json::to_string(&json!({ "type": "frame", "compact": true, "frame": Value::Object(full) })).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use civ_core::{Config, World};

    #[test]
    fn cold_lists_travel_only_when_they_change_or_grow_stale() {
        let mut world = World::new(Config { seed: 42, ..Config::default() });
        world.step_n(800);
        let mut cold = ColdLists::default();
        let start = Instant::now();
        let first: Value = serde_json::from_str(&cold.delta(&world.frame(), start).unwrap()).unwrap();
        assert_eq!(first["frame"]["cold"].as_object().unwrap().len(), COLD_LISTS.len(), "the first delta carries every list");
        assert!(first["frame"]["citizens"][0].is_array());
        world.step_n(2);
        let next: Value = serde_json::from_str(&cold.delta(&world.frame(), start + Duration::from_millis(500)).unwrap()).unwrap();
        let sent = next["frame"].get("cold").and_then(Value::as_object).map_or(0, Map::len);
        assert!(sent < 4, "only changed lists travel, got {sent}");
        assert!(next["frame"]["cold"].get("legend").is_none());
        assert_eq!(next["frame"]["cold_versions"].as_object().unwrap().len(), COLD_LISTS.len());
        let later: Value = serde_json::from_str(&cold.delta(&world.frame(), start + REFRESH_PERIOD * 2).unwrap()).unwrap();
        let refreshed: Vec<&String> = later["frame"]["cold"].as_object().unwrap().keys().collect();
        assert!(!refreshed.is_empty(), "a stale list is refreshed");
        let snapshot_versions = cold.observe(&world.snapshot()).versions;
        assert_eq!(snapshot_versions["legend"], json!(1));
        let settlements = first["frame"]["cold"]["settlements"]["items"].as_array().unwrap();
        assert!(settlements.iter().all(|s| s.get("id").is_some() && s.get("population").is_none() && s.get("food").is_none()));
    }

    #[test]
    fn a_version_seen_only_by_a_snapshot_still_reaches_the_next_delta() {
        let mut world = World::new(Config { seed: 42, ..Config::default() });
        world.step_n(800);
        let mut cold = ColdLists::default();
        let start = Instant::now();
        let _ = cold.delta(&world.frame(), start);
        let before = cold.entries["buildings"].version;
        world.step_n(1500);
        let versions = cold.observe(&world.snapshot()).versions;
        let after = versions["buildings"].as_u64().unwrap();
        if after != before {
            let next: Value = serde_json::from_str(&cold.delta(&world.frame(), start + Duration::from_secs(1)).unwrap()).unwrap();
            assert_eq!(next["frame"]["cold"]["buildings"]["version"], json!(after));
        }
    }
}

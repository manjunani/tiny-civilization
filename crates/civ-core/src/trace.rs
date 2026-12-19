use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::citizen::{GOALS, Goal};
use crate::cosmos::colony::{COLONY_CHOICES, ColonyChoice};
use crate::decide::{CHOICES, Choice};
use crate::rng::hash3;

pub const TRACE_RECORD_BYTES: usize = 32;
pub const CITIZEN_RING: usize = 32;
pub const GLOBAL_RING: usize = 16_384;
pub const MAX_PINNED: usize = 8;
pub const SAMPLE_ONE_IN: u64 = 8;
pub const TOP_OPTIONS: usize = 6;
pub const QUERY_LIMIT: usize = 500;
const SAMPLE_SALT: u64 = 0x5452_4143_4553_414D;
const NO_OPTION: u8 = 0x0F;
const FLIP_FLOP_WINDOW: u32 = 12;

pub(crate) const FLAG_HUNGER_ALARM: u8 = 1;
pub(crate) const FLAG_TIRED_ALARM: u8 = 2;
pub(crate) const FLAG_COLD_ALARM: u8 = 4;
pub(crate) const FLAG_NIGHT: u8 = 8;
pub(crate) const FLAG_ADULT: u8 = 16;
pub(crate) const FLAG_CARRYING_FOOD: u8 = 32;
const FLAG_SWITCH: u8 = 64;
const FLAG_FLIP_FLOP: u8 = 128;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Reason {
    NeedInterrupt,
    Committed,
    Rescore,
    Fallback,
    Agent,
    Directive,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Scope {
    #[default]
    Citizen,
    Settlement,
    Colony,
    Civilization,
}

pub const SCOPES: [Scope; 4] = [Scope::Citizen, Scope::Settlement, Scope::Colony, Scope::Civilization];

pub const REASONS: [Reason; 6] =
    [Reason::NeedInterrupt, Reason::Committed, Reason::Rescore, Reason::Fallback, Reason::Agent, Reason::Directive];

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct TraceRecord {
    pub tick: u32,
    pub citizen: u32,
    pub target_x: u16,
    pub target_y: u16,
    pub settlement: u16,
    pub scores: [u8; TOP_OPTIONS],
    pub options: [u8; 3],
    pub chosen: u8,
    pub reason: u8,
    pub goal: u8,
    pub flags: u8,
    pub hunger: u8,
    pub energy: u8,
    pub warmth: u8,
    pub scope: u8,
}

pub(crate) struct Decision<'a> {
    pub tick: u64,
    pub citizen: u32,
    pub settlement: Option<u32>,
    pub chosen: Choice,
    pub reason: Reason,
    pub goal: Goal,
    pub target: Option<(u16, u16)>,
    pub options: &'a [(f32, Choice)],
    pub hunger: f32,
    pub energy: f32,
    pub warmth: f32,
    pub flags: u8,
}

fn level(value: f32) -> u8 {
    value.clamp(0.0, 255.0).round() as u8
}

impl TraceRecord {
    fn from_decision(decision: &Decision) -> TraceRecord {
        let mut scores = [0u8; TOP_OPTIONS];
        let mut options = [NO_OPTION << 4 | NO_OPTION; 3];
        for (slot, (score, choice)) in decision.options.iter().take(TOP_OPTIONS).enumerate() {
            scores[slot] = level(*score);
            let byte = &mut options[slot / 2];
            let code = *choice as u8 & 0x0F;
            *byte = if slot % 2 == 0 { (*byte & 0x0F) | (code << 4) } else { (*byte & 0xF0) | code };
        }
        let (target_x, target_y) = decision.target.unwrap_or((u16::MAX, u16::MAX));
        TraceRecord {
            tick: decision.tick.min(u64::from(u32::MAX)) as u32,
            citizen: decision.citizen,
            target_x,
            target_y,
            settlement: decision.settlement.map_or(0, |id| id.min(u32::from(u16::MAX)) as u16),
            scores,
            options,
            chosen: decision.chosen as u8,
            reason: decision.reason as u8,
            goal: decision.goal as u8,
            flags: decision.flags & !(FLAG_SWITCH | FLAG_FLIP_FLOP),
            hunger: level(decision.hunger),
            energy: level(decision.energy),
            warmth: level(decision.warmth),
            scope: Scope::Citizen as u8,
        }
    }

    pub(crate) fn scope(&self) -> Scope {
        SCOPES.get(usize::from(self.scope)).copied().unwrap_or(Scope::Citizen)
    }

    fn choice_label(&self, code: u8) -> &'static str {
        match self.scope() {
            Scope::Colony => COLONY_CHOICES.get(usize::from(code)).map_or("Unknown", |choice| choice.name()),
            _ => choice_name(code),
        }
    }

    fn option(&self, slot: usize) -> Option<(&'static str, u8)> {
        let byte = self.options[slot / 2];
        let code = if slot % 2 == 0 { byte >> 4 } else { byte & 0x0F };
        if code == NO_OPTION {
            return None;
        }
        match self.scope() {
            Scope::Colony => COLONY_CHOICES.get(usize::from(code)).map(|choice| (choice.name(), self.scores[slot])),
            _ => CHOICES.get(usize::from(code)).map(|choice| (choice.name(), self.scores[slot])),
        }
    }

    fn is_switch(&self) -> bool {
        self.flags & FLAG_SWITCH != 0
    }

    fn is_flip_flop(&self) -> bool {
        self.flags & FLAG_FLIP_FLOP != 0
    }
}

#[derive(Clone, Debug)]
struct Ring {
    items: Vec<TraceRecord>,
    head: usize,
    capacity: usize,
}

impl Ring {
    fn new(capacity: usize) -> Ring {
        Ring { items: Vec::new(), head: 0, capacity }
    }

    fn push(&mut self, record: TraceRecord) {
        if self.items.len() < self.capacity {
            self.items.push(record);
        } else {
            self.items[self.head] = record;
            self.head = (self.head + 1) % self.capacity;
        }
    }

    fn newest_first(&self) -> impl Iterator<Item = &TraceRecord> {
        let (older, newer) = self.items.split_at(self.head);
        newer.iter().rev().chain(older.iter().rev())
    }

}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct CounterRow {
    choices: [u32; CHOICES.len()],
    reasons: [u32; REASONS.len()],
    switches: u32,
    flip_flops: u32,
    citizen_days: u32,
}

impl CounterRow {
    fn decisions(&self) -> u32 {
        self.reasons.iter().sum()
    }

    fn merge(&mut self, other: &CounterRow) {
        for (mine, theirs) in self.choices.iter_mut().zip(other.choices) {
            *mine += theirs;
        }
        for (mine, theirs) in self.reasons.iter_mut().zip(other.reasons) {
            *mine += theirs;
        }
        self.switches += other.switches;
        self.flip_flops += other.flip_flops;
        self.citizen_days += other.citizen_days;
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct RowKey {
    start_day: u32,
    days: u32,
    settlement: u32,
}

#[derive(Clone, Debug)]
pub(crate) struct Tracer {
    pub enabled: bool,
    seed: u64,
    pinned: Vec<u32>,
    rings: BTreeMap<u32, Ring>,
    global: Ring,
    rows: BTreeMap<RowKey, CounterRow>,
}

impl Tracer {
    pub fn new(seed: u64) -> Tracer {
        Tracer {
            enabled: true,
            seed,
            pinned: Vec::new(),
            rings: BTreeMap::new(),
            global: Ring::new(GLOBAL_RING),
            rows: BTreeMap::new(),
        }
    }

    pub fn sampled(&self, citizen: u32) -> bool {
        hash3(self.seed ^ SAMPLE_SALT, u64::from(citizen), 0) % SAMPLE_ONE_IN == 0
    }

    pub fn pin(&mut self, citizen: u32) -> Result<(), String> {
        if self.pinned.contains(&citizen) {
            return Ok(());
        }
        if self.pinned.len() >= MAX_PINNED {
            return Err(format!("at most {MAX_PINNED} citizens can be pinned; unpin one first"));
        }
        self.pinned.push(citizen);
        Ok(())
    }

    pub fn unpin(&mut self, citizen: u32) -> bool {
        let before = self.pinned.len();
        self.pinned.retain(|id| *id != citizen);
        self.pinned.len() != before
    }

    pub fn pinned(&self) -> &[u32] {
        &self.pinned
    }

    pub fn record(&mut self, decision: &Decision, ticks_per_day: u64) {
        if !self.enabled {
            return;
        }
        let mut record = TraceRecord::from_decision(decision);
        let global = self.pinned.contains(&decision.citizen) || self.sampled(decision.citizen);
        let ring = self.rings.entry(decision.citizen).or_insert_with(|| Ring::new(CITIZEN_RING));
        let (previous, before) = {
            let mut history = ring.newest_first();
            (history.next().copied(), history.next().copied())
        };
        if let Some(previous) = previous {
            if previous.chosen != record.chosen {
                record.flags |= FLAG_SWITCH;
                let returned = before.is_some_and(|before| {
                    before.chosen == record.chosen && record.tick.saturating_sub(before.tick) <= FLIP_FLOP_WINDOW
                });
                if returned {
                    record.flags |= FLAG_FLIP_FLOP;
                }
            }
        }
        ring.push(record);
        if global {
            self.global.push(record);
        }
        let day = (decision.tick / ticks_per_day.max(1)) as u32;
        let key = RowKey { start_day: day, days: 1, settlement: u32::from(record.settlement) };
        let row = self.rows.entry(key).or_default();
        row.choices[usize::from(record.chosen)] += 1;
        row.reasons[usize::from(record.reason)] += 1;
        row.switches += u32::from(record.is_switch());
        row.flip_flops += u32::from(record.is_flip_flop());
    }

    pub fn record_colony(&mut self, scope: Scope, turn: u64, colony: u32, scored: &[(u8, ColonyChoice)]) {
        if !self.enabled {
            return;
        }
        let Some((_, chosen)) = scored.first() else {
            return;
        };
        let mut scores = [0u8; TOP_OPTIONS];
        let mut options = [NO_OPTION << 4 | NO_OPTION; 3];
        for (slot, (score, choice)) in scored.iter().take(TOP_OPTIONS).enumerate() {
            scores[slot] = *score;
            let code = *choice as u8 & 0x0F;
            let byte = &mut options[slot / 2];
            *byte = if slot % 2 == 0 { (*byte & 0x0F) | (code << 4) } else { (*byte & 0xF0) | code };
        }
        self.global.push(TraceRecord {
            tick: turn.min(u64::from(u32::MAX)) as u32,
            citizen: colony,
            target_x: u16::MAX,
            target_y: u16::MAX,
            settlement: 0,
            scores,
            options,
            chosen: *chosen as u8,
            reason: Reason::Rescore as u8,
            goal: 0,
            flags: 0,
            hunger: 0,
            energy: 0,
            warmth: 0,
            scope: scope as u8,
        });
    }

    pub fn note_day(&mut self, day: u32, people: &[(u32, u32)], days_per_season: u32, fold_after_days: u32) {
        if !self.enabled {
            return;
        }
        for &(settlement, count) in people {
            let key = RowKey { start_day: day, days: 1, settlement: settlement.min(u32::from(u16::MAX)) };
            self.rows.entry(key).or_default().citizen_days += count;
        }
        let Some(cutoff) = day.checked_sub(fold_after_days) else {
            return;
        };
        let season = days_per_season.max(1);
        let old: Vec<RowKey> = self.rows.keys().copied().filter(|key| key.days == 1 && key.start_day < cutoff).collect();
        for key in old {
            let Some(row) = self.rows.remove(&key) else {
                continue;
            };
            let folded = RowKey { start_day: key.start_day / season * season, days: season, settlement: key.settlement };
            self.rows.entry(folded).or_default().merge(&row);
        }
    }

    pub fn forget_missing(&mut self, alive: impl Fn(u32) -> bool) {
        let pinned = self.pinned.clone();
        self.rings.retain(|id, _| alive(*id) || pinned.contains(id));
    }

    fn records_for(&self, query: &TraceQuery) -> Vec<TraceRecord> {
        let mut found: Vec<TraceRecord> = match query.citizen {
            Some(citizen) => {
                let mut merged: Vec<TraceRecord> =
                    self.global.newest_first().filter(|record| record.citizen == citizen).copied().collect();
                if let Some(ring) = self.rings.get(&citizen) {
                    for record in ring.newest_first() {
                        if !merged.iter().any(|known| known.tick == record.tick) {
                            merged.push(*record);
                        }
                    }
                }
                merged.sort_by(|a, b| b.tick.cmp(&a.tick));
                merged
            }
            None => self.global.newest_first().copied().collect(),
        };
        found.retain(|record| query.matches(record));
        if query.oldest_first {
            found.reverse();
        }
        found
    }

    pub fn query(&self, query: &TraceQuery, name_of: impl Fn(Scope, u32) -> Option<String>) -> TraceQueryResult {
        let found = self.records_for(query);
        let limit = query.limit.unwrap_or(100).min(QUERY_LIMIT);
        let records = found
            .iter()
            .skip(query.offset)
            .take(limit)
            .map(|record| TraceEntry::from_record(record, name_of(record.scope(), record.citizen)))
            .collect();
        TraceQueryResult { total: found.len(), offset: query.offset, limit, records }
    }

    pub fn stats(&self, query: &TraceStatsQuery, ticks_per_day: u64, days_per_season: u32) -> TraceStats {
        let span_days = match query.bucket.unwrap_or(Bucket::Season) {
            Bucket::Day => 1,
            Bucket::Season => days_per_season.max(1),
            Bucket::Year => days_per_season.max(1) * 4,
        };
        let tpd = ticks_per_day.max(1);
        let from_day = query.from.map_or(0, |tick| (tick / tpd) as u32);
        let to_day = query.to.map_or(u32::MAX, |tick| (tick / tpd) as u32);
        let mut windows: BTreeMap<u32, CounterRow> = BTreeMap::new();
        let mut total = CounterRow::default();
        for (key, row) in &self.rows {
            if key.start_day < from_day || key.start_day > to_day {
                continue;
            }
            if query.settlement.is_some_and(|sid| sid != key.settlement) {
                continue;
            }
            let bucket = key.start_day / span_days * span_days;
            windows.entry(bucket).or_default().merge(row);
            total.merge(row);
        }
        let window = |start_day: u32, row: &CounterRow| {
            let start_tick = u64::from(start_day) * tpd;
            TraceWindow::from_row(start_tick, start_tick + u64::from(span_days) * tpd, row, ticks_per_day)
        };
        let windows: Vec<TraceWindow> = windows.iter().map(|(day, row)| window(*day, row)).collect();
        let first = windows.first().map_or(0, |w| w.start_tick);
        let last = windows.last().map_or(0, |w| w.end_tick);
        TraceStats {
            bucket_days: span_days,
            total: TraceWindow::from_row(first, last, &total, ticks_per_day),
            windows,
            pinned: self.pinned.clone(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Bucket {
    Day,
    Season,
    Year,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct TraceQuery {
    pub citizen: Option<u32>,
    pub settlement: Option<u32>,
    pub choice: Option<String>,
    pub reason: Option<Reason>,
    pub from: Option<u64>,
    pub to: Option<u64>,
    pub switches_only: bool,
    pub offset: usize,
    pub limit: Option<usize>,
    pub oldest_first: bool,
    pub scope: Option<Scope>,
}

impl TraceQuery {
    fn matches(&self, record: &TraceRecord) -> bool {
        let tick = u64::from(record.tick);
        self.scope.is_none_or(|scope| record.scope() == scope)
            && self.settlement.is_none_or(|sid| u32::from(record.settlement) == sid)
            && self.choice.as_deref().is_none_or(|name| record.choice_label(record.chosen) == name)
            && self.reason.is_none_or(|reason| reason as u8 == record.reason)
            && self.from.is_none_or(|from| tick >= from)
            && self.to.is_none_or(|to| tick <= to)
            && (!self.switches_only || record.is_switch())
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct TraceStatsQuery {
    pub settlement: Option<u32>,
    pub from: Option<u64>,
    pub to: Option<u64>,
    pub bucket: Option<Bucket>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TraceOption {
    pub choice: String,
    pub score: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct TraceFlags {
    pub hunger_alarm: bool,
    pub tired_alarm: bool,
    pub cold_alarm: bool,
    pub night: bool,
    pub adult: bool,
    pub carrying_food: bool,
    pub switch: bool,
    pub flip_flop: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct TraceTarget {
    pub x: u16,
    pub y: u16,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TraceEntry {
    pub scope: Scope,
    pub tick: u64,
    pub citizen: u32,
    pub name: Option<String>,
    pub settlement: Option<u32>,
    pub choice: String,
    pub reason: Reason,
    pub goal: Goal,
    pub options: Vec<TraceOption>,
    pub hunger: u8,
    pub energy: u8,
    pub warmth: u8,
    pub flags: TraceFlags,
    pub target: Option<TraceTarget>,
}

fn choice_name(code: u8) -> &'static str {
    CHOICES.get(usize::from(code)).map_or("Unknown", |choice| choice.name())
}

impl TraceEntry {
    fn from_record(record: &TraceRecord, name: Option<String>) -> TraceEntry {
        let options = (0..TOP_OPTIONS)
            .filter_map(|slot| record.option(slot))
            .map(|(choice, score)| TraceOption { choice: choice.to_string(), score })
            .collect();
        let flag = |bit: u8| record.flags & bit != 0;
        TraceEntry {
            scope: record.scope(),
            tick: u64::from(record.tick),
            citizen: record.citizen,
            name,
            settlement: (record.settlement != 0).then_some(u32::from(record.settlement)),
            choice: record.choice_label(record.chosen).to_string(),
            reason: REASONS.get(usize::from(record.reason)).copied().unwrap_or(Reason::Rescore),
            goal: GOALS.get(usize::from(record.goal)).copied().unwrap_or(Goal::Idle),
            options,
            hunger: record.hunger,
            energy: record.energy,
            warmth: record.warmth,
            flags: TraceFlags {
                hunger_alarm: flag(FLAG_HUNGER_ALARM),
                tired_alarm: flag(FLAG_TIRED_ALARM),
                cold_alarm: flag(FLAG_COLD_ALARM),
                night: flag(FLAG_NIGHT),
                adult: flag(FLAG_ADULT),
                carrying_food: flag(FLAG_CARRYING_FOOD),
                switch: flag(FLAG_SWITCH),
                flip_flop: flag(FLAG_FLIP_FLOP),
            },
            target: (record.target_x != u16::MAX).then_some(TraceTarget { x: record.target_x, y: record.target_y }),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TraceQueryResult {
    pub total: usize,
    pub offset: usize,
    pub limit: usize,
    pub records: Vec<TraceEntry>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TraceWindow {
    pub start_tick: u64,
    pub end_tick: u64,
    pub decisions: u32,
    pub choice_share: BTreeMap<String, f32>,
    pub reason_mix: BTreeMap<String, f32>,
    pub plan_length_hours: Option<f32>,
    pub switch_rate: f32,
    pub flip_flop_rate: f32,
}

impl TraceWindow {
    fn from_row(start_tick: u64, end_tick: u64, row: &CounterRow, ticks_per_day: u64) -> TraceWindow {
        let decisions = row.decisions();
        let share = |count: u32| if decisions == 0 { 0.0 } else { count as f32 / decisions as f32 };
        let choice_share = CHOICES
            .iter()
            .zip(row.choices)
            .filter(|(_, count)| *count > 0)
            .map(|(choice, count)| (choice.name().to_string(), share(count)))
            .collect();
        let reason_mix = REASONS
            .iter()
            .zip(row.reasons)
            .filter(|(_, count)| *count > 0)
            .map(|(reason, count)| (format!("{reason:?}"), share(count)))
            .collect();
        let plan_length_hours = (decisions > 0 && row.citizen_days > 0)
            .then(|| row.citizen_days as f32 * ticks_per_day as f32 / decisions as f32);
        TraceWindow {
            start_tick,
            end_tick,
            decisions,
            choice_share,
            reason_mix,
            plan_length_hours,
            switch_rate: share(row.switches),
            flip_flop_rate: share(row.flip_flops),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TraceStats {
    pub bucket_days: u32,
    pub total: TraceWindow,
    pub windows: Vec<TraceWindow>,
    pub pinned: Vec<u32>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_trace_record_is_32_bytes() {
        assert_eq!(std::mem::size_of::<TraceRecord>(), TRACE_RECORD_BYTES);
    }

    #[test]
    fn options_round_trip_through_nibbles() {
        let options = [
            (90.4, Choice::Eat),
            (70.0, Choice::Work),
            (55.0, Choice::Socialise),
            (40.0, Choice::Rest),
            (5.0, Choice::Wander),
            (300.0, Choice::Explore),
            (1.0, Choice::Deposit),
        ];
        let decision = Decision {
            tick: 77,
            citizen: 3,
            settlement: Some(2),
            chosen: Choice::Eat,
            reason: Reason::NeedInterrupt,
            goal: Goal::Eat,
            target: Some((4, 5)),
            options: &options,
            hunger: 81.0,
            energy: 50.0,
            warmth: 99.0,
            flags: FLAG_HUNGER_ALARM,
        };
        let record = TraceRecord::from_decision(&decision);
        let decoded: Vec<(&str, u8)> = (0..TOP_OPTIONS).filter_map(|slot| record.option(slot)).collect();
        assert_eq!(decoded.len(), 6);
        assert_eq!(decoded[0], (Choice::Eat.name(), 90));
        assert_eq!(decoded[5], (Choice::Explore.name(), 255));
        let entry = TraceEntry::from_record(&record, None);
        assert_eq!(entry.choice, "Eat");
        assert!(entry.flags.hunger_alarm);
        assert_eq!(entry.target, Some(TraceTarget { x: 4, y: 5 }));
        assert_eq!(entry.scope, Scope::Citizen);
    }

    #[test]
    fn colony_decisions_are_scoped_and_named_by_colony_choices() {
        let mut tracer = Tracer::new(1);
        tracer.record_colony(Scope::Colony, 12, 4, &[(200, ColonyChoice::Launch), (100, ColonyChoice::Grow)]);
        let all = tracer.query(&TraceQuery::default(), |_, _| None);
        assert_eq!(all.total, 1);
        assert_eq!(all.records[0].scope, Scope::Colony);
        assert_eq!(all.records[0].choice, "Launch");
        assert_eq!(all.records[0].options[1].choice, "Grow");
        let citizens = tracer.query(&TraceQuery { scope: Some(Scope::Citizen), ..TraceQuery::default() }, |_, _| None);
        assert_eq!(citizens.total, 0);
    }

    #[test]
    fn rings_keep_the_newest_and_flag_flip_flops() {
        let mut tracer = Tracer::new(1);
        tracer.pin(9).unwrap();
        for (tick, choice) in [(1u64, Choice::Work), (2, Choice::Rest), (3, Choice::Work)] {
            let decision = Decision {
                tick,
                citizen: 9,
                settlement: None,
                chosen: choice,
                reason: Reason::Rescore,
                goal: Goal::Idle,
                target: None,
                options: &[],
                hunger: 0.0,
                energy: 0.0,
                warmth: 0.0,
                flags: 0,
            };
            tracer.record(&decision, 24);
        }
        let result = tracer.query(&TraceQuery { citizen: Some(9), ..TraceQuery::default() }, |_, _| None);
        assert_eq!(result.total, 3);
        assert_eq!(result.records[0].tick, 3);
        assert!(result.records[0].flags.flip_flop);
        assert!(result.records[1].flags.switch);
        let switches = tracer.query(&TraceQuery { switches_only: true, ..TraceQuery::default() }, |_, _| None);
        assert_eq!(switches.total, 2);
        for tick in 4..(4 + CITIZEN_RING as u64 + 10) {
            let decision = Decision {
                tick,
                citizen: 9,
                settlement: None,
                chosen: Choice::Work,
                reason: Reason::Committed,
                goal: Goal::Gather,
                target: None,
                options: &[],
                hunger: 0.0,
                energy: 0.0,
                warmth: 0.0,
                flags: 0,
            };
            tracer.record(&decision, 24);
        }
        assert_eq!(tracer.rings[&9].items.len(), CITIZEN_RING);
        assert!(tracer.pin(1).is_ok());
        for id in 2..8 {
            tracer.pin(id).unwrap();
        }
        assert!(tracer.pin(100).is_err());
    }
}

use std::collections::{BTreeMap, VecDeque};

use serde::{Deserialize, Serialize};

use crate::citizen::{Harm, MemoryKind, SkillKind, chebyshev};
use crate::events::{Drama, EventKind};
use crate::lore::{pick, roll, year_of};
use crate::realm::place;
use crate::settlement::{adjust_relation, members_of};
use crate::tech::{Activity, Tech};
use crate::world::World;

const SPREAD_SALT: u64 = 0x51C4_0001;
const START_SALT: u64 = 0x51C4_0002;
const BLAME_SALT: u64 = 0x51C4_0003;
const QUARANTINE_SALT: u64 = 0x51C4_0004;
const CARRY_SALT: u64 = 0x51C4_0005;
const FEVER_DAYS: u64 = 8;
const IMMUNE_YEARS: u64 = 2;
const DRAIN: f32 = 2.5;
const MEDICINE_DRAIN: f32 = 1.2;
const HEALER_RELIEF: f32 = 0.4;
const HEALER_SKILL: f32 = 30.0;
const SPREAD: f32 = 0.2;
const QUARANTINE_SPREAD: f32 = 0.07;
const OUTBREAK_CAP: usize = 8;
const SPONTANEOUS_MEMBERS: usize = 18;
const SPONTANEOUS: f32 = 0.05;
const NAMES: [&str; 6] =
    ["the coughing sickness", "the shaking fever", "the spotted fever", "the river flux", "the sweating sickness", "the grey cough"];

#[derive(Clone, Debug)]
pub(crate) struct Outbreak {
    pub id: u32,
    pub settlement: Option<u32>,
    pub place: String,
    pub name: String,
    pub since: u64,
    pub ended: Option<u64>,
    pub cases: u32,
    pub deaths: u32,
    pub source: Option<String>,
    pub quarantine: bool,
    pub position: (u16, u16),
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Sickness {
    pub fever: BTreeMap<u32, (u64, u32)>,
    pub immune: BTreeMap<u32, u64>,
    pub outbreaks: VecDeque<Outbreak>,
    pub next_id: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct OutbreakView {
    pub id: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settlement: Option<u32>,
    pub place: String,
    pub name: String,
    pub x: u16,
    pub y: u16,
    pub since_year: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ended_year: Option<u64>,
    pub sick: u32,
    pub cases: u32,
    pub deaths: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blamed: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub quarantine: bool,
}

pub(crate) fn views(world: &World) -> Vec<OutbreakView> {
    let sickness = &world.realm.sickness;
    sickness
        .outbreaks
        .iter()
        .map(|o| OutbreakView {
            id: o.id,
            settlement: o.settlement,
            place: o.place.clone(),
            name: o.name.clone(),
            x: o.position.0,
            y: o.position.1,
            since_year: year_of(world, o.since),
            ended_year: o.ended.map(|t| year_of(world, t)),
            sick: sickness.fever.values().filter(|(_, id)| *id == o.id).count() as u32,
            cases: o.cases,
            deaths: o.deaths,
            blamed: o.source.clone(),
            quarantine: o.quarantine,
        })
        .collect()
}

pub(crate) fn fevered(world: &World, citizen: u32) -> bool {
    world.realm.sickness.fever.contains_key(&citizen)
}

fn active(world: &World, settlement: u32) -> Option<&Outbreak> {
    world.realm.sickness.outbreaks.iter().find(|o| o.ended.is_none() && o.settlement == Some(settlement))
}

pub(crate) fn closed(world: &World, settlement: u32) -> bool {
    active(world, settlement).is_some_and(|o| o.quarantine)
}

pub(crate) fn sick_in(world: &World, settlement: u32) -> u32 {
    members_of(world, settlement).iter().filter(|&&m| fevered(world, world.citizens[m].id)).count() as u32
}

pub(crate) fn has_sick(world: &World, settlement: u32) -> bool {
    members_of(world, settlement).iter().any(|&m| fevered(world, world.citizens[m].id))
}

fn infect(world: &mut World, index: usize, outbreak: u32) -> bool {
    let id = world.citizens[index].id;
    let tick = world.tick;
    if !world.citizens[index].alive || world.realm.sickness.fever.contains_key(&id) || world.realm.sickness.immune.get(&id).is_some_and(|until| *until > tick) {
        return false;
    }
    world.realm.sickness.fever.insert(id, (tick + FEVER_DAYS * 24, outbreak));
    if let Some(record) = world.realm.sickness.outbreaks.iter_mut().find(|o| o.id == outbreak) {
        record.cases += 1;
        let name = record.name.clone();
        world.citizens[index].remember(tick, MemoryKind::Infected, format!("Caught {name}"));
    }
    true
}

pub(crate) fn seed(world: &mut World, settlement: Option<u32>, victims: Vec<usize>, name: &str, source: Option<String>) -> Option<u32> {
    if let Some(existing) = settlement.and_then(|sid| active(world, sid)).map(|o| o.id) {
        for victim in victims {
            infect(world, victim, existing);
        }
        return Some(existing);
    }
    let tick = world.tick;
    let id = world.realm.sickness.next_id + 1;
    let position = settlement
        .and_then(|sid| world.settlement(sid))
        .map(|s| s.center)
        .or_else(|| victims.first().map(|&v| world.citizens[v].position()))
        .unwrap_or((0, 0));
    let place_name = settlement.map_or_else(|| "the wanderers".to_string(), |sid| place(world, sid));
    let mut record = Outbreak {
        id,
        settlement,
        place: place_name.clone(),
        name: name.to_string(),
        since: tick,
        ended: None,
        cases: 0,
        deaths: 0,
        source: None,
        quarantine: false,
        position,
    };
    let blamed = settlement.and_then(|sid| blame(world, sid, source.as_deref(), name));
    record.source = blamed.or(source.clone());
    world.realm.sickness.next_id = id;
    world.realm.sickness.outbreaks.push_back(record);
    while world.realm.sickness.outbreaks.len() > OUTBREAK_CAP {
        let Some(position) = world.realm.sickness.outbreaks.iter().position(|o| o.ended.is_some()) else {
            break;
        };
        world.realm.sickness.outbreaks.remove(position);
    }
    let mut infected = 0;
    for victim in victims {
        if infect(world, victim, id) {
            infected += 1;
        }
    }
    if infected == 0 {
        world.realm.sickness.outbreaks.retain(|o| o.id != id);
        return None;
    }
    let carried = source.map_or(String::new(), |s| format!(", carried by {s}"));
    let text = format!("{} broke out in {place_name}{carried}", crate::wonders::capitalised(name));
    world.log_drama(EventKind::Outbreak, text, Vec::new(), position, Drama::new(65, "sickness"));
    Some(id)
}

fn blame(world: &mut World, settlement: u32, source: Option<&str>, name: &str) -> Option<String> {
    let tick = world.tick;
    let center = world.settlement(settlement).map_or((0, 0), |s| s.center);
    let stranger = members_of(world, settlement).into_iter().find(|&m| world.citizens[m].is_agent());
    if let Some(agent) = stranger.filter(|_| roll(world, BLAME_SALT, u64::from(settlement), tick) < 0.5) {
        let agent_id = world.citizens[agent].id;
        let agent_name = world.citizens[agent].name.clone();
        for member in members_of(world, settlement) {
            if member != agent {
                world.citizens[member].adjust_affinity(agent_id, -12);
            }
        }
        world.citizens[agent].remember(tick, MemoryKind::Infected, format!("Was blamed for {name}"));
        let text = format!("{} blamed the stranger {agent_name} for {name}", place(world, settlement));
        world.log_drama(EventKind::Blame, text, vec![agent_id], center, Drama::new(55, "blame"));
        return Some(agent_name);
    }
    let source = source?;
    let text = format!("{} blamed {source} for {name}", place(world, settlement));
    world.log_drama(EventKind::Blame, text, Vec::new(), center, Drama::new(55, "blame"));
    Some(source.to_string())
}

pub(crate) fn carried(world: &mut World, from: u32, to: u32, sick: bool) {
    if !sick || world.settlement(to).is_none() || active(world, to).is_some() {
        return;
    }
    let members = members_of(world, to);
    if members.is_empty() || roll(world, CARRY_SALT, u64::from(to), world.tick) >= 0.7 {
        return;
    }
    let victim = members[pick(world, CARRY_SALT, u64::from(to), world.tick, members.len())];
    let name = world
        .realm
        .sickness
        .outbreaks
        .iter()
        .rev()
        .find(|o| o.settlement == Some(from))
        .map_or_else(|| NAMES[0].to_string(), |o| o.name.clone());
    let source = format!("the traders of {}", place(world, from));
    if seed(world, Some(to), vec![victim], &name, Some(source)).is_some() {
        adjust_relation(world, to, from, -8);
        crate::diplomacy::grieve(world, to, from, 15);
    }
}

pub(crate) fn daily(world: &mut World) {
    if world.realm.sickness.fever.is_empty() && world.realm.sickness.outbreaks.iter().all(|o| o.ended.is_some()) {
        return;
    }
    let tick = world.tick;
    world.realm.sickness.immune.retain(|_, until| *until > tick);
    let sick: Vec<(u32, u64, u32)> = world.realm.sickness.fever.iter().map(|(id, (until, outbreak))| (*id, *until, *outbreak)).collect();
    for (id, until, outbreak) in sick {
        let Some(index) = world.citizen_index(id).filter(|&i| world.citizens[i].alive) else {
            world.realm.sickness.fever.remove(&id);
            if let Some(record) = world.realm.sickness.outbreaks.iter_mut().find(|o| o.id == outbreak) {
                record.deaths += 1;
            }
            continue;
        };
        if until <= tick {
            world.realm.sickness.fever.remove(&id);
            world.realm.sickness.immune.insert(id, tick + IMMUNE_YEARS * u64::from(world.config.ticks_per_year));
            world.citizens[index].remember(tick, MemoryKind::Recovered, "Recovered from the fever".to_string());
            continue;
        }
        suffer(world, index);
        spread(world, index, outbreak);
    }
    heal(world);
    close_or_end(world);
}

fn suffer(world: &mut World, index: usize) {
    let medicine = world.citizens[index].known.has(Tech::Medicine);
    let healer = world.citizens[index].settlement.is_some_and(|sid| {
        members_of(world, sid).iter().any(|&m| !fevered(world, world.citizens[m].id) && world.citizens[m].skills.get(SkillKind::Medicine) >= HEALER_SKILL)
    });
    let drain = if medicine { MEDICINE_DRAIN } else { DRAIN } - if healer { HEALER_RELIEF } else { 0.0 };
    let citizen = &mut world.citizens[index];
    citizen.health -= drain * citizen.body.plague();
    if citizen.health < 30.0 {
        citizen.harm = Harm::Fever;
    }
}

fn spread(world: &mut World, index: usize, outbreak: u32) {
    let tick = world.tick;
    let id = world.citizens[index].id;
    let settlement = world.citizens[index].settlement;
    let closed = settlement.is_some_and(|sid| closed(world, sid));
    let medicine = world.citizens[index].known.has(Tech::Medicine);
    let chance = if closed { QUARANTINE_SPREAD } else { SPREAD } * if medicine { 0.6 } else { 1.0 };
    if roll(world, SPREAD_SALT, u64::from(id), tick) >= chance {
        return;
    }
    let position = world.citizens[index].position();
    let pool: Vec<usize> = match settlement {
        Some(sid) => members_of(world, sid),
        None => (0..world.citizens.len()).filter(|&i| world.citizens[i].alive && chebyshev(world.citizens[i].position(), position) <= 3).collect(),
    };
    let pool: Vec<usize> = pool.into_iter().filter(|&i| i != index).collect();
    if pool.is_empty() {
        return;
    }
    let target = pool[pick(world, SPREAD_SALT, u64::from(id), tick + 1, pool.len())];
    infect(world, target, outbreak);
}

fn heal(world: &mut World) {
    let afflicted: Vec<u32> = world
        .realm
        .sickness
        .outbreaks
        .iter()
        .filter(|o| o.ended.is_none())
        .filter_map(|o| o.settlement)
        .collect();
    for sid in afflicted {
        let members = members_of(world, sid);
        let healer = members
            .iter()
            .copied()
            .filter(|&m| !fevered(world, world.citizens[m].id) && world.citizens[m].is_adult(world.config.ticks_per_year))
            .max_by(|&a, &b| {
                world.citizens[a]
                    .skills
                    .get(SkillKind::Medicine)
                    .total_cmp(&world.citizens[b].skills.get(SkillKind::Medicine))
                    .then(world.citizens[b].id.cmp(&world.citizens[a].id))
            });
        if let Some(healer) = healer {
            world.citizens[healer].skills.grow(SkillKind::Medicine, 0.3);
            crate::tech::contribute(world, healer, Activity::Tend, 2.0);
        }
    }
}

fn close_or_end(world: &mut World) {
    let tick = world.tick;
    let open: Vec<(u32, Option<u32>, bool)> =
        world.realm.sickness.outbreaks.iter().filter(|o| o.ended.is_none()).map(|o| (o.id, o.settlement, o.quarantine)).collect();
    for (id, settlement, quarantined) in open {
        let sick = world.realm.sickness.fever.values().filter(|(_, o)| *o == id).count();
        if sick == 0 {
            let Some(record) = world.realm.sickness.outbreaks.iter_mut().find(|o| o.id == id) else {
                continue;
            };
            record.ended = Some(tick);
            record.quarantine = false;
            let days = (tick - record.since) / 24;
            let text = format!(
                "{} left {} after {}; {} died",
                crate::wonders::capitalised(&record.name),
                record.place,
                crate::text::count(days.max(1), "day", "days"),
                record.deaths
            );
            let position = record.position;
            world.log_drama(EventKind::OutbreakEnded, text, Vec::new(), position, Drama::new(30, "sickness"));
            continue;
        }
        let Some(sid) = settlement.filter(|sid| world.settlement(*sid).is_some()) else {
            continue;
        };
        if quarantined || sick < 3 || roll(world, QUARANTINE_SALT, u64::from(id), tick) >= 0.5 {
            continue;
        }
        if let Some(record) = world.realm.sickness.outbreaks.iter_mut().find(|o| o.id == id) {
            record.quarantine = true;
        }
        let name = world.realm.sickness.outbreaks.iter().find(|o| o.id == id).map(|o| o.name.clone()).unwrap_or_default();
        let who = world
            .settlement(sid)
            .and_then(|s| s.leader)
            .and_then(|l| world.citizen_index(l))
            .map_or_else(|| "The elders".to_string(), |i| world.citizens[i].name.clone());
        let text = format!("{who} closed the paths of {} against {name}: no caravans in or out", place(world, sid));
        let center = world.settlement(sid).map_or((0, 0), |s| s.center);
        world.log_drama(EventKind::Quarantine, text, Vec::new(), center, Drama::new(40, "quarantine"));
    }
}

pub(crate) fn yearly(world: &mut World) {
    let year = world.year();
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for sid in ids {
        let members = members_of(world, sid);
        if members.len() < SPONTANEOUS_MEMBERS || active(world, sid).is_some() {
            continue;
        }
        let medicine = world.settlement(sid).is_some_and(|s| s.knowledge.known.has(Tech::Medicine));
        let chance = if medicine { SPONTANEOUS / 2.0 } else { SPONTANEOUS };
        if roll(world, START_SALT, u64::from(sid), year) >= chance {
            continue;
        }
        let first = members[pick(world, START_SALT, u64::from(sid), year + 1, members.len())];
        let second = members[pick(world, START_SALT, u64::from(sid), year + 2, members.len())];
        let name = NAMES[pick(world, START_SALT, u64::from(sid), year + 3, NAMES.len())];
        seed(world, Some(sid), vec![first, second], name, None);
    }
}

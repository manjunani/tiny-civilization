use std::collections::{BTreeMap, VecDeque};

use serde::{Deserialize, Serialize};

use crate::citizen::{ADULT_AGE, Controller, MemoryKind, OCCUPATIONS, SkillKind, chebyshev};
use crate::events::{EventKind, Spoken, WITHDRAWN};
use crate::genealogy::DEPARTED_NAME;
use crate::lore::{days_per_year, day_of_year, roll, year_of};
use crate::net::{NetTopic, sanitize};
use crate::settlement::{BuildingKind, free_site_near, members_of, settlement_knows};
use crate::tech::Tech;
use crate::world::World;

pub(crate) const WRITE_LIMIT: usize = 500;
pub(crate) const WRITES_PER_DAY: u8 = 3;
pub(crate) const FOLLOWERS_NEEDED: usize = 5;
pub const PASSPORT_LIVES: usize = 8;
pub const PASSPORT_TITLES: usize = 8;
const DIARY_CAP: usize = 12;
const WRITINGS_CAP: usize = 240;
const LETTER_PATIENCE_DAYS: u64 = 60;
const NEAR_LETTER: i32 = 10;
const INSTITUTION_CAP: usize = 12;
const DOCTRINE_LINES: usize = 3;
const DOCTRINE_CHARS: usize = 120;
const STUDENT_CAP: usize = 64;
const SAGA_HOUR: u64 = 17;
const DREAM_HOUR: u64 = 2;
const COURT_DAYS: u64 = 3;
const COURT_AFFINITY: i8 = 25;
const COMPANION_AFFINITY: i8 = 30;
const SETTLE_DISTANCE: i32 = 14;
const SETTLE_WOOD: u16 = 10;
const INSTITUTION_WOOD: u32 = 20;
const INSTITUTION_STONE: u32 = 10;
const TRUSTED: i32 = 3;
const CHARLATAN: i32 = -3;
const QUOTE_CHARS: usize = 120;
const DREAM_SALT: u64 = 0x5A6A_0001;
const RETELL_SALT: u64 = 0x5A6A_0002;
const SENSE_SALT: u64 = 0x5A6A_0003;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum WritingKind {
    Diary,
    Letter,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum InstitutionKind {
    School,
    Guildhall,
    Temple,
    Council,
    Settlement,
}

impl InstitutionKind {
    fn label(self) -> &'static str {
        match self {
            InstitutionKind::School => "School",
            InstitutionKind::Guildhall => "Guildhall",
            InstitutionKind::Temple => "Temple",
            InstitutionKind::Council => "Council",
            InstitutionKind::Settlement => "Settlement",
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Writing {
    pub id: u32,
    pub kind: WritingKind,
    pub author: u32,
    pub author_name: String,
    pub agent: u32,
    pub to: Option<u32>,
    pub from_place: Option<u32>,
    pub text: String,
    pub tick: u64,
    pub delivered: bool,
    pub found: bool,
    pub read_at: Vec<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct WritingView {
    pub id: u32,
    pub kind: WritingKind,
    pub author: u32,
    pub author_name: String,
    pub year: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<u32>,
    pub text: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub delivered: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub read_at: Vec<u32>,
}

#[derive(Clone, Debug)]
pub(crate) struct Doctrine {
    pub text: String,
    pub agent: Option<u32>,
    pub retold: u8,
}

#[derive(Clone, Debug)]
pub(crate) struct Institution {
    pub id: u32,
    pub kind: InstitutionKind,
    pub name: String,
    pub founder: u32,
    pub founder_agent: Option<u32>,
    pub founder_name: String,
    pub settlement: Option<u32>,
    pub building: u32,
    pub position: (u16, u16),
    pub founded: u64,
    pub skill: SkillKind,
    pub doctrine: Vec<Doctrine>,
    pub students: Vec<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct InstitutionView {
    pub id: u32,
    pub kind: InstitutionKind,
    pub name: String,
    pub founder: u32,
    pub founder_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settlement: Option<u32>,
    pub x: u16,
    pub y: u16,
    pub founded_year: u64,
    pub followers: u32,
    pub skill: SkillKind,
    pub doctrine: Vec<String>,
    pub building: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CouncilView {
    pub settlement: u32,
    pub members: Vec<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DreamView {
    pub tick: u64,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AgentTie {
    pub citizen: u32,
    pub name: String,
    pub affinity: i8,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub partner: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub taught_them: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub taught_me: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub council: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct AgentStanding {
    pub reputation: i32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub titles: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub heir: Option<u32>,
    #[serde(default)]
    pub writes_left_today: u8,
    #[serde(default)]
    pub past_lives: u32,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PastLife {
    pub seed: u64,
    pub years: u32,
    pub occupation: String,
    #[serde(default)]
    pub friends: Vec<String>,
    pub ending: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Passport {
    pub v: u8,
    pub name: String,
    #[serde(default)]
    pub lives: Vec<PastLife>,
    #[serde(default)]
    pub titles: Vec<String>,
}

fn clean_within(text: &str, limit: usize) -> bool {
    !text.is_empty() && text.chars().count() <= limit && sanitize(text, limit) == text
}

impl Passport {
    pub fn new(name: &str) -> Passport {
        Passport { v: 1, name: sanitize(name, 24), lives: Vec::new(), titles: Vec::new() }
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.v != 1 {
            return Err(format!("passport version {} is not 1", self.v));
        }
        if !clean_within(&self.name, 24) {
            return Err("passport name must be 1 to 24 plain characters".to_string());
        }
        if self.lives.len() > PASSPORT_LIVES {
            return Err(format!("a passport holds at most {PASSPORT_LIVES} lives"));
        }
        if self.titles.len() > PASSPORT_TITLES {
            return Err(format!("a passport holds at most {PASSPORT_TITLES} titles"));
        }
        for life in &self.lives {
            if life.years > 1000 {
                return Err("a past life lasts at most 1000 years".to_string());
            }
            if !OCCUPATIONS.iter().any(|o| format!("{o:?}") == life.occupation) {
                return Err(format!("unknown occupation '{}' in a past life", life.occupation));
            }
            if life.friends.len() > 3 || life.friends.iter().any(|f| !clean_within(f, 24)) {
                return Err("a past life names at most 3 friends of up to 24 plain characters".to_string());
            }
            if !clean_within(&life.ending, 80) {
                return Err("a past life's ending must be 1 to 80 plain characters".to_string());
            }
        }
        if self.titles.iter().any(|t| !clean_within(t, 48)) {
            return Err("titles must be 1 to 48 plain characters".to_string());
        }
        Ok(())
    }

    pub fn with_life(&self, name: &str, life: PastLife, titles: &[String]) -> Passport {
        let mut next = self.clone();
        let clean = sanitize(name, 24);
        if !clean.is_empty() {
            next.name = clean;
        }
        next.lives.push(life);
        let overflow = next.lives.len().saturating_sub(PASSPORT_LIVES);
        next.lives.drain(..overflow);
        for title in titles {
            if !next.titles.contains(title) {
                next.titles.push(title.clone());
            }
        }
        let overflow = next.titles.len().saturating_sub(PASSPORT_TITLES);
        next.titles.drain(..overflow);
        next
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Dream {
    pub tick: u64,
    pub text: String,
}

#[derive(Clone, Debug)]
pub(crate) struct Law {
    pub topic: NetTopic,
    pub text: String,
    pub agent: Option<u32>,
    pub by: String,
    pub tick: u64,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Arrival {
    pub tick: u64,
    pub lives: u32,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Saga {
    pub writings: VecDeque<Writing>,
    pub next_writing_id: u32,
    pub writes_today: BTreeMap<u32, (u64, u8)>,
    pub institutions: Vec<Institution>,
    pub next_institution_id: u32,
    pub councils: BTreeMap<u32, Vec<u32>>,
    pub courting: BTreeMap<(u32, u32), u64>,
    pub heirs: BTreeMap<u32, u32>,
    pub dreams: BTreeMap<u32, Dream>,
    pub reputation: BTreeMap<u32, i32>,
    pub arrivals: BTreeMap<u32, Arrival>,
    pub last_said: BTreeMap<u32, (u64, String)>,
    pub laws: BTreeMap<u32, Law>,
    pub past_lives: BTreeMap<u32, Vec<u32>>,
    pub talks_today: BTreeMap<(u32, u32), u64>,
}

pub(crate) fn quote(text: &str, limit: usize) -> String {
    let count = text.chars().count();
    if count <= limit {
        return text.to_string();
    }
    let cut: String = text.chars().take(limit).collect();
    format!("{}...", cut.trim_end())
}

fn agent_of(world: &World, index: usize) -> Option<u32> {
    match world.citizens[index].controller {
        Controller::Agent { agent_id } => Some(agent_id),
        Controller::Rule => None,
    }
}

fn place_name(world: &World, settlement: Option<u32>) -> String {
    settlement.and_then(|id| world.settlement(id)).map_or_else(|| "the wilds".to_string(), |s| s.name.clone())
}

fn name_of(world: &World, id: u32) -> String {
    world.citizen_index(id).map_or_else(|| DEPARTED_NAME.to_string(), |i| world.citizens[i].name.clone())
}

pub(crate) fn writes_left(world: &World, citizen: u32) -> u8 {
    let day = world.tick / 24;
    match world.saga.writes_today.get(&citizen) {
        Some((d, used)) if *d == day => WRITES_PER_DAY.saturating_sub(*used),
        _ => WRITES_PER_DAY,
    }
}

pub(crate) fn check_write(world: &World, index: usize, text: &str, to: Option<u32>) -> Result<(), String> {
    if sanitize(text, WRITE_LIMIT).is_empty() {
        return Err("text is empty".to_string());
    }
    if let Some(target) = to {
        let me = world.citizens[index].id;
        if target == me || world.citizen_index(target).is_none_or(|t| !world.citizens[t].alive) {
            return Err(format!("no living citizen {target} to write to"));
        }
    }
    if writes_left(world, world.citizens[index].id) == 0 {
        return Err(format!("charter: at most {WRITES_PER_DAY} writings a day"));
    }
    Ok(())
}

pub(crate) fn write(world: &mut World, index: usize, text: &str, to: Option<u32>) -> bool {
    let Some(agent) = agent_of(world, index) else {
        return false;
    };
    if check_write(world, index, text, to).is_err() {
        return false;
    }
    let clean = sanitize(text, WRITE_LIMIT);
    let tick = world.tick;
    let day = tick / 24;
    let me = world.citizens[index].id;
    let name = world.citizens[index].name.clone();
    let from_place = world.citizens[index].settlement;
    let entry = world.saga.writes_today.entry(me).or_insert((day, 0));
    if entry.0 != day {
        *entry = (day, 0);
    }
    entry.1 += 1;
    world.saga.next_writing_id += 1;
    let id = world.saga.next_writing_id;
    let kind = if to.is_some() { WritingKind::Letter } else { WritingKind::Diary };
    world.saga.writings.push_back(Writing {
        id,
        kind,
        author: me,
        author_name: name.clone(),
        agent,
        to,
        from_place,
        text: clean,
        tick,
        delivered: false,
        found: false,
        read_at: Vec::new(),
    });
    trim_writings(world, me);
    match to {
        None => world.citizens[index].remember(tick, MemoryKind::Diary, "Wrote in my diary".to_string()),
        Some(target) => {
            let target_name = name_of(world, target);
            if letter_reachable(world, index, target) {
                deliver(world, id, None);
            } else {
                world.citizens[index].remember(tick, MemoryKind::Letter, format!("Sent a letter to {target_name}; it waits for a caravan"));
            }
        }
    }
    true
}

fn trim_writings(world: &mut World, author: u32) {
    let diaries = world.saga.writings.iter().filter(|w| w.author == author && w.kind == WritingKind::Diary && !w.found).count();
    if diaries > DIARY_CAP
        && let Some(oldest) = world.saga.writings.iter().position(|w| w.author == author && w.kind == WritingKind::Diary && !w.found)
    {
        world.saga.writings.remove(oldest);
    }
    while world.saga.writings.len() > WRITINGS_CAP {
        world.saga.writings.pop_front();
    }
}

fn letter_reachable(world: &World, index: usize, target: u32) -> bool {
    let Some(t) = world.citizen_index(target) else {
        return false;
    };
    let me = &world.citizens[index];
    let them = &world.citizens[t];
    (me.settlement.is_some() && me.settlement == them.settlement) || chebyshev(me.position(), them.position()) <= NEAR_LETTER
}

fn deliver(world: &mut World, writing: u32, caravan_from: Option<u32>) {
    let Some(w) = world.saga.writings.iter().position(|w| w.id == writing) else {
        return;
    };
    let letter = world.saga.writings[w].clone();
    let Some(target) = letter.to.and_then(|t| world.citizen_index(t)).filter(|&t| world.citizens[t].alive) else {
        return;
    };
    world.saga.writings[w].delivered = true;
    let tick = world.tick;
    let prefix = format!("Letter from {}: ", letter.author_name);
    let text = format!("{prefix}{}", letter.text);
    world.citizens[target].remember_spoken(tick, MemoryKind::Letter, text, Spoken { agent: letter.agent, prefix: prefix.len() });
    let target_id = world.citizens[target].id;
    let target_name = world.citizens[target].name.clone();
    let position = world.citizens[target].position();
    let event = match caravan_from {
        Some(from) => format!(
            "A caravan from {} carried {}'s letter to {} in {}",
            place_name(world, Some(from)),
            letter.author_name,
            target_name,
            place_name(world, world.citizens[target].settlement)
        ),
        None => format!("{} sent a letter to {}", letter.author_name, target_name),
    };
    world.log(EventKind::LetterDelivered, event, vec![letter.author, target_id], position);
}

pub(crate) fn on_caravan(world: &mut World, from: u32, to: u32) {
    let ready: Vec<u32> = world
        .saga
        .writings
        .iter()
        .filter(|w| w.kind == WritingKind::Letter && !w.delivered && w.from_place == Some(from))
        .filter(|w| w.to.and_then(|t| world.citizen_index(t)).is_some_and(|t| world.citizens[t].alive && world.citizens[t].settlement == Some(to)))
        .map(|w| w.id)
        .collect();
    for id in ready {
        deliver(world, id, Some(from));
    }
}

fn letters_daily(world: &mut World) {
    let tick = world.tick;
    let patience = LETTER_PATIENCE_DAYS * 24;
    let pending: Vec<(u32, u32, Option<u32>, u64)> = world
        .saga
        .writings
        .iter()
        .filter(|w| w.kind == WritingKind::Letter && !w.delivered)
        .map(|w| (w.id, w.author, w.to, w.tick))
        .collect();
    for (id, author, to, written) in pending {
        let target = to.and_then(|t| world.citizen_index(t)).filter(|&t| world.citizens[t].alive);
        let author_index = world.citizen_index(author).filter(|&a| world.citizens[a].alive);
        if let (Some(_), Some(a)) = (target, author_index)
            && letter_reachable(world, a, to.unwrap_or(0))
        {
            deliver(world, id, None);
            continue;
        }
        if target.is_none() || written + patience <= tick {
            let Some(index) = world.saga.writings.iter().position(|w| w.id == id) else {
                continue;
            };
            let Some(letter) = world.saga.writings.remove(index) else {
                continue;
            };
            let target_name = to.map_or_else(String::new, |t| name_of(world, t));
            let position = author_index.map_or(world.map_center(), |a| world.citizens[a].position());
            if let Some(a) = author_index {
                world.citizens[a].remember(tick, MemoryKind::Letter, format!("My letter to {target_name} never arrived"));
            }
            world.log(EventKind::LetterLost, format!("{}'s letter to {target_name} never arrived", letter.author_name), vec![author], position);
        }
    }
}

pub(crate) fn on_death(world: &mut World, index: usize) {
    let id = world.citizens[index].id;
    world.saga.dreams.remove(&id);
    world.saga.courting.retain(|(a, b), _| *a != id && *b != id);
    let diary: Vec<usize> = (0..world.saga.writings.len())
        .filter(|&i| world.saga.writings[i].author == id && world.saga.writings[i].kind == WritingKind::Diary && !world.saga.writings[i].found)
        .collect();
    let Some(&last) = diary.last() else {
        return;
    };
    for &i in &diary {
        world.saga.writings[i].found = true;
    }
    let writing = world.saga.writings[last].clone();
    let position = world.citizens[index].position();
    let prefix = format!("{}'s diary was found among their things, {}: ", writing.author_name, crate::text::count(diary.len() as u64, "page", "pages"));
    let text = format!("{prefix}\"{}\"", quote(&writing.text, QUOTE_CHARS));
    world.log_spoken(EventKind::DiaryFound, text, vec![id], position, Spoken { agent: writing.agent, prefix: prefix.len() });
}

pub(crate) fn festival_reading(world: &mut World, settlement: u32) {
    if !settlement_knows(world, settlement, Tech::Writing) {
        return;
    }
    let candidates: Vec<usize> = (0..world.saga.writings.len())
        .filter(|&i| {
            let w = &world.saga.writings[i];
            w.found && w.kind == WritingKind::Diary && !w.read_at.contains(&settlement)
        })
        .collect();
    let Some(&pick) = candidates.iter().find(|&&i| world.saga.writings[i].from_place == Some(settlement)).or(candidates.first()) else {
        return;
    };
    let members = members_of(world, settlement);
    let leader = world.settlement(settlement).and_then(|s| s.leader);
    let reader = members
        .iter()
        .copied()
        .find(|&m| Some(world.citizens[m].id) == leader)
        .or_else(|| members.iter().copied().max_by_key(|&m| (world.citizens[m].skills.get(SkillKind::Teaching) as u32, std::cmp::Reverse(world.citizens[m].id))));
    let Some(reader) = reader else {
        return;
    };
    world.saga.writings[pick].read_at.push(settlement);
    let writing = world.saga.writings[pick].clone();
    let tick = world.tick;
    for &member in &members {
        world.citizens[member].remember(tick, MemoryKind::Diary, format!("Heard the words of {} read aloud", writing.author_name));
    }
    let reader_name = world.citizens[reader].name.clone();
    let reader_id = world.citizens[reader].id;
    let center = world.settlement(settlement).map_or(world.map_center(), |s| s.center);
    let place = place_name(world, Some(settlement));
    let prefix = format!("At the festival of {place}, {reader_name} read from the diary of {}: ", writing.author_name);
    let text = format!("{prefix}\"{}\"", quote(&writing.text, QUOTE_CHARS));
    world.log_spoken(EventKind::Reading, text, vec![reader_id, writing.author], center, Spoken { agent: writing.agent, prefix: prefix.len() });
}

pub(crate) fn writing_views(world: &World) -> Vec<WritingView> {
    let mut found: Vec<WritingView> = world
        .saga
        .writings
        .iter()
        .rev()
        .filter(|w| w.found)
        .take(8)
        .map(|w| view_of(world, w, 160))
        .collect();
    found.reverse();
    found
}

fn view_of(world: &World, w: &Writing, limit: usize) -> WritingView {
    WritingView {
        id: w.id,
        kind: w.kind,
        author: w.author,
        author_name: w.author_name.clone(),
        year: year_of(world, w.tick),
        place: w.from_place,
        to: w.to,
        text: quote(&w.text, limit),
        delivered: w.delivered,
        read_at: w.read_at.clone(),
    }
}

pub(crate) fn own_writings(world: &World, citizen: u32) -> Vec<WritingView> {
    let mut mine: Vec<WritingView> =
        world.saga.writings.iter().rev().filter(|w| w.author == citizen).take(6).map(|w| view_of(world, w, WRITE_LIMIT)).collect();
    mine.reverse();
    mine
}

pub(crate) fn followers_of(world: &World, index: usize) -> usize {
    world.citizens[index]
        .taught
        .iter()
        .filter(|(student, sessions)| **sessions >= 1 && world.citizen_index(**student).is_some_and(|s| world.citizens[s].alive))
        .count()
}

pub(crate) fn check_found(world: &World, index: usize, kind: InstitutionKind) -> Result<(), String> {
    let me = &world.citizens[index];
    match kind {
        InstitutionKind::School | InstitutionKind::Guildhall | InstitutionKind::Temple => {
            let Some(settlement) = me.settlement.and_then(|id| world.settlement(id)) else {
                return Err("join a settlement before founding an institution".to_string());
            };
            let followers = followers_of(world, index);
            if followers < FOLLOWERS_NEEDED {
                return Err(format!(
                    "an institution needs {FOLLOWERS_NEEDED} living people you have taught; you have taught {followers} (use Teach)"
                ));
            }
            if world.saga.institutions.iter().any(|i| i.founder == me.id && i.kind == kind && i.settlement.is_some()) {
                return Err(format!("you already founded a {} that still stands", kind.label().to_lowercase()));
            }
            if world.saga.institutions.len() >= INSTITUTION_CAP {
                return Err("this world has as many institutions as it can hold".to_string());
            }
            if settlement.wood < INSTITUTION_WOOD || settlement.stone < INSTITUTION_STONE {
                return Err(format!(
                    "the storehouse of {} needs {INSTITUTION_WOOD} wood and {INSTITUTION_STONE} stone; it has {} and {}",
                    settlement.name, settlement.wood, settlement.stone
                ));
            }
            Ok(())
        }
        InstitutionKind::Council => {
            let Some(settlement) = me.settlement else {
                return Err("join a settlement before forming a council".to_string());
            };
            let agents = council_candidates(world, settlement);
            if agents.len() < 2 {
                return Err("a council needs at least two outside agents living in the same settlement".to_string());
            }
            if world.saga.councils.get(&settlement).is_some_and(|members| *members == agents) {
                return Err("this council already sits".to_string());
            }
            Ok(())
        }
        InstitutionKind::Settlement => {
            let at = me.position();
            if world.settlements.iter().any(|s| chebyshev(s.center, at) < SETTLE_DISTANCE) {
                return Err(format!("a new settlement must stand at least {SETTLE_DISTANCE} tiles from every other"));
            }
            if me.inventory.wood < SETTLE_WOOD {
                return Err(format!("carry at least {SETTLE_WOOD} wood to raise the first houses"));
            }
            let companions = companions_of(world, index);
            if companions.len() < 2 {
                return Err("bring at least two companions within 4 tiles: agents, your partner or people who like you (affinity 30+)".to_string());
            }
            Ok(())
        }
    }
}

fn council_candidates(world: &World, settlement: u32) -> Vec<u32> {
    world.citizens.iter().filter(|c| c.alive && c.is_agent() && !c.agent_dormant && c.settlement == Some(settlement)).map(|c| c.id).collect()
}

fn companions_of(world: &World, index: usize) -> Vec<usize> {
    let tpy = world.config.ticks_per_year;
    let me = &world.citizens[index];
    let at = me.position();
    (0..world.citizens.len())
        .filter(|&i| {
            let c = &world.citizens[i];
            i != index
                && c.alive
                && c.is_adult(tpy)
                && chebyshev(c.position(), at) <= 4
                && (c.is_agent() || me.partner == Some(c.id) || c.affinity(me.id) >= COMPANION_AFFINITY)
        })
        .take(7)
        .collect()
}

pub(crate) fn found(world: &mut World, index: usize, kind: InstitutionKind) -> bool {
    if check_found(world, index, kind).is_err() {
        return false;
    }
    match kind {
        InstitutionKind::Council => form_council(world, index),
        InstitutionKind::Settlement => found_settlement(world, index),
        _ => found_institution(world, index, kind),
    }
}

fn doctrine_from(world: &World, founder: u32) -> Vec<Doctrine> {
    let mut lines: Vec<Doctrine> = world
        .saga
        .writings
        .iter()
        .rev()
        .filter(|w| w.author == founder && w.kind == WritingKind::Diary)
        .take(DOCTRINE_LINES)
        .map(|w| {
            let first = w.text.split(['.', '!', '?', '\n']).map(str::trim).find(|s| !s.is_empty()).unwrap_or(&w.text);
            Doctrine { text: quote(first, DOCTRINE_CHARS), agent: Some(w.agent), retold: 0 }
        })
        .collect();
    lines.reverse();
    if lines.is_empty() {
        lines.push(Doctrine { text: "Teach what you know to anyone who asks".to_string(), agent: None, retold: 0 });
    }
    lines
}

fn found_institution(world: &mut World, index: usize, kind: InstitutionKind) -> bool {
    let Some(settlement) = world.citizens[index].settlement else {
        return false;
    };
    let Some(s) = world.settlement_index(settlement) else {
        return false;
    };
    let center = world.settlements[s].center;
    let Some(site) = free_site_near(world, center, 7) else {
        return false;
    };
    world.settlements[s].wood -= INSTITUTION_WOOD;
    world.settlements[s].stone -= INSTITUTION_STONE;
    let building = world.place_building(BuildingKind::Institution, site, Some(settlement));
    let founder = world.citizens[index].id;
    let founder_name = world.citizens[index].name.clone();
    let skill = match kind {
        InstitutionKind::School => SkillKind::Teaching,
        InstitutionKind::Temple => SkillKind::Leadership,
        _ => world.citizens[index].skills.best(),
    };
    let doctrine = doctrine_from(world, founder);
    world.saga.next_institution_id += 1;
    let id = world.saga.next_institution_id;
    let name = format!("{} of {founder_name}", kind.label());
    let students: Vec<u32> = world.citizens[index].taught.keys().copied().take(STUDENT_CAP).collect();
    let followers = followers_of(world, index);
    world.saga.institutions.push(Institution {
        id,
        kind,
        name: name.clone(),
        founder,
        founder_agent: agent_of(world, index),
        founder_name: founder_name.clone(),
        settlement: Some(settlement),
        building,
        position: site,
        founded: world.tick,
        skill,
        doctrine: doctrine.clone(),
        students,
    });
    let tick = world.tick;
    world.citizens[index].remember(tick, MemoryKind::Institution, format!("Founded the {name}"));
    let place = place_name(world, Some(settlement));
    let prefix = format!(
        "{founder_name} founded the {name} in {place}; {} carry its teaching: ",
        crate::text::count(followers as u64, "follower", "followers")
    );
    let first = &doctrine[0];
    let text = format!("{prefix}\"{}\"", first.text);
    match first.agent {
        Some(agent) => world.log_spoken(EventKind::InstitutionFounded, text, vec![founder], site, Spoken { agent, prefix: prefix.len() }),
        None => {
            world.log(EventKind::InstitutionFounded, text, vec![founder], site);
            0
        }
    };
    true
}

fn form_council(world: &mut World, index: usize) -> bool {
    let Some(settlement) = world.citizens[index].settlement else {
        return false;
    };
    let members = council_candidates(world, settlement);
    let tick = world.tick;
    let names: Vec<String> = members.iter().map(|id| name_of(world, *id)).collect();
    let leader = world.settlement(settlement).and_then(|s| s.leader);
    let place = place_name(world, Some(settlement));
    for &member in &members {
        if let Some(m) = world.citizen_index(member) {
            world.citizens[m].remember(tick, MemoryKind::Institution, format!("Sat in the first council of {place}"));
            if let Some(l) = leader {
                world.citizens[m].adjust_affinity(l, 5);
            }
        }
        if let Some(l) = leader.and_then(|l| world.citizen_index(l)) {
            world.citizens[l].adjust_affinity(member, 5);
        }
    }
    world.saga.councils.insert(settlement, members.clone());
    let center = world.settlement(settlement).map_or(world.map_center(), |s| s.center);
    let leader_note = leader.map_or_else(String::new, |l| format!("; {} the leader will hear them", name_of(world, l)));
    let text = format!("{} formed a council in {}{leader_note}", crate::chronicle::listed(&names), place_name(world, Some(settlement)));
    world.log(EventKind::CouncilFormed, text, members, center);
    true
}

fn found_settlement(world: &mut World, index: usize) -> bool {
    let companions = companions_of(world, index);
    let at = world.citizens[index].position();
    let mut cluster: Vec<(u32, (u16, u16))> = Vec::new();
    let mut people = vec![index];
    people.extend(companions.iter().copied());
    let previous: Vec<(usize, Option<u32>)> = people.iter().map(|&person| (person, world.citizens[person].home)).collect();
    for house in 0..3 {
        let Some(site) = free_site_near(world, at, 5) else {
            break;
        };
        let id = world.place_building(BuildingKind::House, site, None);
        cluster.push((id, site));
        for &person in people.iter().skip(house * 3).take(3) {
            world.citizens[person].home = Some(id);
        }
    }
    let before = world.settlements.len();
    if cluster.len() < 3 || !crate::settlement::found(world, &cluster) {
        undo_found(world, &cluster, &previous);
        return false;
    }
    world.citizens[index].inventory.wood -= SETTLE_WOOD;
    if world.settlements.len() == before {
        return false;
    }
    let name = world.settlements[world.settlements.len() - 1].name.clone();
    let tick = world.tick;
    for &person in &people {
        world.citizens[person].remember(tick, MemoryKind::Settled, format!("Co-founded {name} with a stranger from beyond"));
    }
    true
}

fn undo_found(world: &mut World, cluster: &[(u32, (u16, u16))], previous: &[(usize, Option<u32>)]) {
    for (id, _) in cluster {
        world.remove_building(*id);
    }
    for &(person, home) in previous {
        world.citizens[person].home = home.filter(|home| world.building(*home).is_some());
    }
}

pub(crate) fn institution_views(world: &World) -> Vec<InstitutionView> {
    world
        .saga
        .institutions
        .iter()
        .map(|i| InstitutionView {
            id: i.id,
            kind: i.kind,
            name: i.name.clone(),
            founder: i.founder,
            founder_name: i.founder_name.clone(),
            settlement: i.settlement,
            x: i.position.0,
            y: i.position.1,
            founded_year: year_of(world, i.founded),
            followers: followers_count(world, i),
            skill: i.skill,
            doctrine: i.doctrine.iter().map(|d| d.text.clone()).collect(),
            building: i.building,
        })
        .collect()
}

pub(crate) fn council_views(world: &World) -> Vec<CouncilView> {
    world.saga.councils.iter().map(|(settlement, members)| CouncilView { settlement: *settlement, members: members.clone() }).collect()
}

fn followers_count(world: &World, institution: &Institution) -> u32 {
    institution.students.iter().filter(|id| world.citizen_index(**id).is_some_and(|i| world.citizens[i].alive)).count() as u32
}

pub(crate) fn in_council(world: &World, settlement: u32, citizen: u32) -> bool {
    world.saga.councils.get(&settlement).is_some_and(|members| members.contains(&citizen))
}

fn institutions_daily(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let tick = world.tick;
    for n in 0..world.saga.institutions.len() {
        let institution = world.saga.institutions[n].clone();
        let Some(settlement) = institution.settlement else {
            continue;
        };
        if world.settlement(settlement).is_none() {
            world.saga.institutions[n].settlement = None;
            continue;
        }
        let members = members_of(world, settlement);
        let mut taught: Vec<u32> = Vec::new();
        match institution.kind {
            InstitutionKind::Temple => {
                if tick / 24 % 3 == 0
                    && let Some(s) = world.settlement_index(settlement)
                {
                    world.settlements[s].faith = (world.settlements[s].faith + 1).min(50);
                }
            }
            kind => {
                let wanted = |i: usize| {
                    let c = &world.citizens[i];
                    match kind {
                        InstitutionKind::School => c.age_years(tpy) < ADULT_AGE + 6,
                        _ => c.skills.best() == institution.skill || c.is_adult(tpy),
                    }
                };
                let pupils: Vec<usize> = members.iter().copied().filter(|&m| wanted(m)).take(4).collect();
                for pupil in pupils {
                    let citizen = &mut world.citizens[pupil];
                    citizen.skills.grow(institution.skill, 0.4);
                    if kind == InstitutionKind::School {
                        citizen.skills.grow(SkillKind::Research, 0.2);
                    }
                    taught.push(citizen.id);
                }
            }
        }
        let students = &mut world.saga.institutions[n].students;
        for id in taught {
            if !students.contains(&id) {
                students.push(id);
            }
        }
        let overflow = students.len().saturating_sub(STUDENT_CAP);
        students.drain(..overflow);
    }
    world.saga.councils.retain(|settlement, members| {
        members.retain(|id| world.citizens.iter().any(|c| c.id == *id && c.alive && c.settlement == Some(*settlement) && c.is_agent()));
        members.len() >= 2
    });
}

fn retell(world: &mut World) {
    for n in 0..world.saga.institutions.len() {
        let Some(settlement) = world.saga.institutions[n].settlement else {
            continue;
        };
        let dialect = crate::language::dialect_of(world, Some(settlement));
        let seed = world.config.seed;
        let id = world.saga.institutions[n].id;
        let year = world.tick / u64::from(world.config.ticks_per_year).max(1);
        let mut changed: Option<usize> = None;
        for line in 0..world.saga.institutions[n].doctrine.len() {
            if roll(world, RETELL_SALT, u64::from(id) << 8 | line as u64, year) > 0.5 {
                continue;
            }
            let doctrine = &mut world.saga.institutions[n].doctrine[line];
            if doctrine.text == WITHDRAWN {
                continue;
            }
            let retold = crate::language::garble(&doctrine.text, &dialect, &[], 0.75, seed, u64::from(id) << 16 | year << 4 | line as u64);
            doctrine.retold = doctrine.retold.saturating_add(1);
            if retold != doctrine.text {
                doctrine.text = retold;
                changed.get_or_insert(line);
            }
        }
        let Some(line) = changed else {
            continue;
        };
        let institution = world.saga.institutions[n].clone();
        let doctrine = &institution.doctrine[line];
        let place = place_name(world, Some(settlement));
        let prefix = format!("In {place} they still recite the words of the {}, changed in the retelling: ", institution.name);
        let text = format!("{prefix}\"{}\"", doctrine.text);
        match doctrine.agent {
            Some(agent) => {
                world.log_spoken(EventKind::DoctrineRetold, text, vec![institution.founder], institution.position, Spoken { agent, prefix: prefix.len() });
            }
            None => world.log(EventKind::DoctrineRetold, text, vec![institution.founder], institution.position),
        }
    }
}

pub(crate) fn on_abandoned(world: &mut World, settlement: u32) {
    for institution in world.saga.institutions.iter_mut().filter(|i| i.settlement == Some(settlement)) {
        institution.settlement = None;
    }
    world.saga.councils.remove(&settlement);
    world.saga.laws.remove(&settlement);
}

pub(crate) fn check_court(world: &World, index: usize, target: u32) -> Result<(), String> {
    let tpy = world.config.ticks_per_year;
    let me = &world.citizens[index];
    let Some(t) = world.citizen_index(target).filter(|&t| world.citizens[t].alive && target != me.id) else {
        return Err(format!("no living citizen {target} to court"));
    };
    let them = &world.citizens[t];
    if !me.is_adult(tpy) || !them.is_adult(tpy) {
        return Err("both must be adults".to_string());
    }
    if me.partner.is_some() {
        return Err("you already have a partner".to_string());
    }
    if them.partner.is_some() {
        return Err(format!("{} already has a partner", them.name));
    }
    if me.parents.contains(&them.id) || them.parents.contains(&me.id) {
        return Err("family cannot partner".to_string());
    }
    Ok(())
}

pub(crate) fn court(world: &mut World, index: usize, target: u32) -> bool {
    if check_court(world, index, target).is_err() {
        return false;
    }
    let Some(t) = world.citizen_index(target) else {
        return false;
    };
    let tick = world.tick;
    let me = world.citizens[index].id;
    let target_name = world.citizens[t].name.clone();
    let accepted = if world.citizens[t].is_agent() {
        world.saga.courting.get(&(target, me)).is_some_and(|asked| asked + COURT_DAYS * 24 >= tick)
    } else {
        world.citizens[t].affinity(me) >= COURT_AFFINITY
    };
    if !accepted {
        if world.citizens[t].is_agent() {
            world.saga.courting.insert((me, target), tick);
            world.citizens[index].remember(tick, MemoryKind::Paired, format!("Asked {target_name} to be my partner; they have not answered yet"));
            let my_name = world.citizens[index].name.clone();
            world.citizens[t].remember(tick, MemoryKind::Paired, format!("{my_name} asked me to be their partner (Court them back within 3 days)"));
            return true;
        }
        world.citizens[index].remember(tick, MemoryKind::Paired, format!("{target_name} turned me down"));
        world.citizens[t].adjust_affinity(me, -2);
        return false;
    }
    world.saga.courting.remove(&(target, me));
    world.citizens[index].partner = Some(target);
    world.citizens[t].partner = Some(me);
    let both_agents = world.citizens[t].is_agent();
    match (world.citizens[index].home, world.citizens[t].home) {
        (Some(home), None) => world.citizens[t].home = Some(home),
        (None, Some(home)) => world.citizens[index].home = Some(home),
        _ => {}
    }
    let my_name = world.citizens[index].name.clone();
    world.citizens[index].remember(tick, MemoryKind::Paired, format!("Became partners with {target_name}"));
    world.citizens[t].remember(tick, MemoryKind::Paired, format!("Became partners with {my_name}"));
    world.citizens[index].adjust_affinity(target, 20);
    world.citizens[t].adjust_affinity(me, 20);
    let position = world.citizens[index].position();
    let text = if both_agents {
        format!("{my_name} and {target_name} became partners, two strangers from beyond sharing one hearth")
    } else {
        format!("{my_name} and {target_name} became partners")
    };
    world.log(EventKind::Pairing, text, vec![me, target], position);
    true
}

pub(crate) fn check_bequeath(world: &World, index: usize, target: u32) -> Result<(), String> {
    if target == world.citizens[index].id || world.citizen_index(target).is_none_or(|t| !world.citizens[t].alive) {
        return Err(format!("no living citizen {target} to name as heir"));
    }
    Ok(())
}

pub(crate) fn bequeath(world: &mut World, index: usize, target: u32) -> bool {
    if check_bequeath(world, index, target).is_err() {
        return false;
    }
    let me = world.citizens[index].id;
    world.saga.heirs.insert(me, target);
    let tick = world.tick;
    let target_name = name_of(world, target);
    world.citizens[index].remember(tick, MemoryKind::Inherited, format!("Named {target_name} my heir"));
    true
}

pub(crate) fn named_heir(world: &World, dead: usize) -> Option<usize> {
    let id = world.citizens[dead].id;
    world.saga.heirs.get(&id).and_then(|heir| world.citizen_index(*heir)).filter(|&h| world.citizens[h].alive && h != dead)
}

pub(crate) fn on_bequest(world: &mut World, dead: usize, heir: usize) {
    let dead_name = world.citizens[dead].name.clone();
    let heir_name = world.citizens[heir].name.clone();
    let ids = vec![world.citizens[dead].id, world.citizens[heir].id];
    let position = world.citizens[heir].position();
    world.saga.heirs.remove(&ids[0]);
    world.log(EventKind::Bequest, format!("{dead_name} left everything to {heir_name}, as promised"), ids, position);
}

pub(crate) fn noted_say(world: &mut World, citizen: u32, text: &str) {
    world.saga.last_said.insert(citizen, (world.tick, text.to_string()));
}

pub(crate) fn talked(world: &mut World, index: usize, target: u32) {
    let Some(t) = world.citizen_index(target).filter(|&t| world.citizens[t].alive && world.citizens[t].is_agent()) else {
        return;
    };
    let Some(agent) = agent_of(world, index) else {
        return;
    };
    let me = world.citizens[index].id;
    let position = world.citizens[index].position();
    if chebyshev(position, world.citizens[t].position()) > crate::agent::TALK_REACH {
        return;
    }
    let tick = world.tick;
    let day = tick / 24;
    world.saga.talks_today.retain(|_, talked_on| *talked_on == day);
    let pair = (me.min(target), me.max(target));
    if world.saga.talks_today.insert(pair, day).is_some() {
        return;
    }
    let my_name = world.citizens[index].name.clone();
    let their_name = world.citizens[t].name.clone();
    world.citizens[index].adjust_affinity(target, 2);
    world.citizens[t].adjust_affinity(me, 2);
    match world.saga.last_said.get(&me).filter(|(said, _)| said + 48 >= tick).map(|(_, text)| text.clone()) {
        Some(words) => {
            let prefix = format!("{my_name} to {their_name}: ");
            let text = format!("{prefix}\"{words}\"");
            world.log_spoken(EventKind::AgentsTalked, text, vec![me, target], position, Spoken { agent, prefix: prefix.len() });
        }
        None => world.log(EventKind::AgentsTalked, format!("{my_name} and {their_name} talked, two strangers from beyond"), vec![me, target], position),
    }
}

pub(crate) fn agent_ties(world: &World, index: usize) -> Vec<AgentTie> {
    let me = &world.citizens[index];
    world
        .citizens
        .iter()
        .filter(|c| c.alive && c.is_agent() && c.id != me.id)
        .map(|c| AgentTie {
            citizen: c.id,
            name: c.name.clone(),
            affinity: me.affinity(c.id),
            partner: me.partner == Some(c.id),
            taught_them: me.taught.contains_key(&c.id),
            taught_me: c.taught.contains_key(&me.id),
            council: me.settlement.is_some_and(|s| in_council(world, s, me.id) && in_council(world, s, c.id)),
        })
        .collect()
}

fn direction(from: (u16, u16), to: (u16, u16)) -> &'static str {
    let dx = i32::from(to.0) - i32::from(from.0);
    let dy = i32::from(to.1) - i32::from(from.1);
    if dx.abs() >= dy.abs() * 2 {
        if dx > 0 { "east" } else { "west" }
    } else if dy.abs() >= dx.abs() * 2 {
        if dy > 0 { "south" } else { "north" }
    } else {
        match (dx > 0, dy > 0) {
            (true, true) => "south-east",
            (true, false) => "north-east",
            (false, true) => "south-west",
            (false, false) => "north-west",
        }
    }
}

const DREAM_IMAGES: [&str; 8] = [
    "a river running uphill",
    "a house with no door",
    "birds that speak in your own voice",
    "a field of stones that breathe",
    "a fire that gives no warmth",
    "a stranger wearing your face",
    "stars falling into a well",
    "a road that loops back to its start",
];

fn dreams(world: &mut World) {
    let tick = world.tick;
    let day = tick / 24;
    let dreamers: Vec<usize> = (0..world.citizens.len())
        .filter(|&i| {
            let c = &world.citizens[i];
            c.alive && c.is_agent() && (c.goal == crate::citizen::Goal::Rest || c.energy < 50.0 || world.at_home(i))
        })
        .collect();
    for index in dreamers {
        let id = world.citizens[index].id;
        let at = world.citizens[index].position();
        let own = world.citizens[index].settlement;
        let truthful = roll(world, DREAM_SALT, u64::from(id), day) < 0.3;
        let memory = world.citizens[index]
            .memories
            .iter()
            .rev()
            .filter(|m| m.spoken.is_none() && !matches!(m.kind, MemoryKind::Heard | MemoryKind::Letter | MemoryKind::Dream))
            .take(20)
            .map(|m| m.text.clone())
            .collect::<Vec<_>>();
        let remembered = (!memory.is_empty()).then(|| {
            let pick = crate::lore::pick(world, DREAM_SALT ^ 1, u64::from(id), day, memory.len());
            memory[pick].trim_end_matches('.').to_lowercase()
        });
        let far: Vec<u32> = world.settlements.iter().filter(|s| Some(s.id) != own).map(|s| s.id).collect();
        let text = if truthful && !far.is_empty() {
            let pick = far[crate::lore::pick(world, DREAM_SALT ^ 2, u64::from(id), day, far.len())];
            let Some(s) = world.settlement(pick) else {
                continue;
            };
            let people = members_of(world, pick).len();
            let sick = crate::outbreak::sick_in(world, pick);
            let per_head = crate::settlement::food_per_head(world, pick);
            let fact = if sick > 0 {
                format!("{} of its people burn with fever", sick)
            } else if per_head < 6.0 {
                format!("its storehouse is nearly empty, {} food for {people}", s.food)
            } else {
                format!("{people} people sleep there and its storehouse holds {} food", s.food)
            };
            format!("You dream of {} far to the {}: {fact}.", s.name, direction(at, s.center))
        } else {
            let image = DREAM_IMAGES[crate::lore::pick(world, DREAM_SALT ^ 3, u64::from(id), day, DREAM_IMAGES.len())];
            match remembered {
                Some(memory) => format!("You dream of {image}, and somewhere in it: {memory}."),
                None => format!("You dream of {image}."),
            }
        };
        world.citizens[index].remember(tick, MemoryKind::Dream, "Dreamed in the night".to_string());
        world.saga.dreams.insert(id, Dream { tick, text });
    }
}

pub(crate) fn dream_view(world: &World, citizen: u32) -> Option<DreamView> {
    world.saga.dreams.get(&citizen).filter(|d| d.tick + 48 >= world.tick).map(|d| DreamView { tick: d.tick, text: d.text.clone() })
}

pub(crate) fn senses(world: &World, index: usize) -> Vec<String> {
    let me = &world.citizens[index];
    let at = me.position();
    let tpy = world.config.ticks_per_year;
    let mut lines = Vec::new();
    let near = |radius: i32| world.citizens.iter().filter(move |c| c.alive && c.id != me.id && chebyshev(c.position(), at) <= radius);
    if let Some(s) = me.settlement.and_then(|id| world.settlement(id))
        && let Some(store) = world.building(s.storehouse)
        && chebyshev((store.x, store.y), at) <= 6
    {
        lines.push(if s.food >= 50 { "Smell: bread and smoke from the storehouse.".to_string() } else { "Smell: an empty storehouse, dust and old straw.".to_string() });
    }
    let water = (-4i32..=4).any(|dy| {
        (-4i32..=4).any(|dx| {
            let x = i32::from(at.0) + dx;
            let y = i32::from(at.1) + dy;
            world.grid.contains(x, y) && matches!(world.grid.tile(x as u16, y as u16).kind, crate::terrain::TileKind::Water | crate::terrain::TileKind::Shallows)
        })
    });
    if water {
        lines.push("Smell: wet earth and water close by.".to_string());
    }
    if world.citizens.iter().any(|c| c.alive && c.id != me.id && chebyshev(c.position(), at) <= 4 && (c.infected(world.tick) || crate::outbreak::fevered(world, c.id))) {
        lines.push("Smell: sickness, sweat and bitter herbs.".to_string());
    }
    let crowd = near(6).count();
    if crowd >= 8 {
        lines.push(format!("Sound: a crowd, {crowd} voices within a stone's throw."));
    } else if near(8).next().is_none() {
        lines.push("Sound: silence; nobody within eight paces.".to_string());
    }
    if near(6).any(|c| c.goal == crate::citizen::Goal::Build) {
        lines.push("Sound: hammering and the thud of stone.".to_string());
    }
    if near(6).any(|c| !c.is_adult(tpy)) {
        lines.push("Sound: children laughing.".to_string());
    }
    let weather = world.weather_at(at);
    lines.push(format!("Weather: {}{}.", weather.label(), if world.is_cold_at(at) { ", and the air bites" } else { "" }));
    let overheard = world
        .citizens
        .iter()
        .filter(|c| c.alive && !c.is_agent() && c.id != me.id && chebyshev(c.position(), at) <= 4)
        .filter_map(|c| {
            c.memories
                .iter()
                .rev()
                .find(|m| m.spoken.is_none() && m.tick + 24 >= world.tick && !matches!(m.kind, MemoryKind::Heard | MemoryKind::Letter | MemoryKind::Dream))
                .map(|m| (c.name.clone(), m.text.clone()))
        })
        .next();
    if let Some((name, text)) = overheard {
        let fragment = quote(&text.to_lowercase(), 60);
        lines.push(format!("Overheard: {name} mutters, \"{fragment}\"."));
    }
    if roll(world, SENSE_SALT, u64::from(me.id), world.tick / 24) < 0.15 {
        lines.push("Feeling: someone far away is thinking of this place.".to_string());
    }
    lines.truncate(7);
    lines
}

pub(crate) fn arrive(world: &mut World, agent_id: u32, citizen: u32, passport: Option<&Passport>) {
    let lives = passport.map_or(0, |p| p.lives.len() as u32);
    world.saga.arrivals.insert(agent_id, Arrival { tick: world.tick, lives });
    let Some(passport) = passport.filter(|p| !p.lives.is_empty()) else {
        return;
    };
    let Some(index) = world.citizen_index(citizen) else {
        return;
    };
    let tick = world.tick;
    let mut occupations: Vec<&str> = Vec::new();
    for life in passport.lives.iter().rev() {
        if !occupations.contains(&life.occupation.as_str()) {
            occupations.push(&life.occupation);
        }
    }
    occupations.truncate(3);
    for occupation in &occupations {
        if let Some(skill) = skill_of(occupation) {
            let citizen = &mut world.citizens[index];
            let value = citizen.skills.get(skill);
            citizen.skills.set(skill, (value + 6.0).min(f32::from(crate::agent::SKILL_MAX)));
        }
    }
    let at = world.citizens[index].position();
    let neighbours: Vec<usize> = (0..world.citizens.len()).filter(|&i| i != index && world.citizens[i].alive && chebyshev(world.citizens[i].position(), at) <= 8).collect();
    for n in neighbours {
        world.citizens[n].adjust_affinity(citizen, 6);
    }
    let name = world.citizens[index].name.clone();
    let lives_text = crate::text::count(passport.lives.len() as u64, "other life", "other lives");
    let latest = passport.lives.last().map(|l| crate::text::humanize(&l.occupation).to_lowercase()).unwrap_or_default();
    let title = passport.titles.last().map(|t| format!("; some call them {t}")).unwrap_or_default();
    world.citizens[index].remember(tick, MemoryKind::Passport, format!("Remembers {lives_text} in other worlds"));
    let text = format!("{name} arrived, a stranger who seems to know things: they speak of {lives_text}, once as a {latest}{title}");
    world.log(EventKind::KnowingStranger, text, vec![citizen], at);
}

fn skill_of(occupation: &str) -> Option<SkillKind> {
    Some(match occupation {
        "Gatherer" | "Herder" => SkillKind::Gathering,
        "Farmer" => SkillKind::Farming,
        "Woodcutter" => SkillKind::Woodcutting,
        "Miner" => SkillKind::Mining,
        "Builder" => SkillKind::Building,
        "Scholar" | "Translator" | "Bard" => SkillKind::Research,
        "Leader" | "Priest" => SkillKind::Leadership,
        "Merchant" => SkillKind::Trading,
        "Elder" => SkillKind::Teaching,
        _ => return None,
    })
}

pub(crate) fn titles_of(world: &World, agent_id: u32, index: usize) -> Vec<String> {
    let tpy = world.config.ticks_per_year;
    let c = &world.citizens[index];
    let mut titles = Vec::new();
    let reputation = world.saga.reputation.get(&agent_id).copied().unwrap_or(0);
    if reputation >= TRUSTED {
        titles.push("trusted oracle".to_string());
    } else if reputation <= CHARLATAN {
        titles.push("charlatan".to_string());
    }
    if let Some(institution) = world.saga.institutions.iter().find(|i| i.founder == c.id) {
        titles.push(format!("founder of the {}", institution.name));
    }
    if world.settlements.iter().any(|s| s.leader == Some(c.id)) || c.memories.iter().any(|m| m.kind == MemoryKind::Led) {
        titles.push("leader".to_string());
    }
    if c.taught.len() >= FOLLOWERS_NEEDED {
        titles.push("teacher".to_string());
    }
    if world.saga.writings.iter().filter(|w| w.author == c.id).count() >= 5 {
        titles.push("diarist".to_string());
    }
    let arrived = world.saga.arrivals.get(&agent_id).map_or(0, |a| a.tick);
    if (world.tick.saturating_sub(arrived)) / u64::from(tpy).max(1) >= 30 {
        titles.push("elder".to_string());
    }
    titles.truncate(4);
    titles
}

pub(crate) fn standing(world: &World, agent_id: u32, index: usize) -> AgentStanding {
    let c = &world.citizens[index];
    AgentStanding {
        reputation: world.saga.reputation.get(&agent_id).copied().unwrap_or(0),
        titles: titles_of(world, agent_id, index),
        heir: world.saga.heirs.get(&c.id).copied(),
        writes_left_today: writes_left(world, c.id),
        past_lives: world.saga.arrivals.get(&agent_id).map_or(0, |a| a.lives),
    }
}

pub(crate) fn life_of(world: &World, agent_id: u32) -> Option<(PastLife, Vec<String>)> {
    let citizen = *world.agents.get(&agent_id)?;
    let index = world.citizen_index(citizen)?;
    let c = &world.citizens[index];
    let tpy = u64::from(world.config.ticks_per_year).max(1);
    let arrived = world.saga.arrivals.get(&agent_id).map_or(0, |a| a.tick);
    let end_tick = c.died_tick.unwrap_or(world.tick);
    let years = (end_tick.saturating_sub(arrived) / tpy) as u32;
    let mut friends: Vec<(i8, u32)> = c
        .relationships
        .iter()
        .filter(|(id, affinity)| **affinity >= 30 && world.citizen_index(**id).is_some_and(|i| !world.citizens[i].is_agent()))
        .map(|(id, affinity)| (*affinity, *id))
        .collect();
    friends.sort_by_key(|(affinity, id)| (std::cmp::Reverse(*affinity), *id));
    let friends: Vec<String> = friends.iter().take(3).map(|(_, id)| sanitize(&name_of(world, *id), 24)).filter(|n| !n.is_empty()).collect();
    let year = end_tick / tpy + 1;
    let ending = if !c.alive {
        format!("died {} in Year {year}", c.harm.cause())
    } else if let Some(ending) = world.endings.reached.first() {
        format!("saw the {} ending in Year {year}", ending.kind.label())
    } else {
        format!("left in Year {year}")
    };
    let life = PastLife { seed: world.config.seed, years, occupation: format!("{:?}", c.occupation), friends, ending: sanitize(&ending, 80) };
    let titles = titles_of(world, agent_id, index).into_iter().map(|t| quote(&t, 48)).collect();
    Some((life, titles))
}

pub(crate) fn reputation_change(world: &mut World, agent_id: u32, delta: i32, citizen: Option<u32>) {
    if !world.agents.contains_key(&agent_id) {
        return;
    }
    let before = world.saga.reputation.get(&agent_id).copied().unwrap_or(0);
    let after = (before + delta).clamp(-20, 20);
    world.saga.reputation.insert(agent_id, after);
    let Some(index) = citizen.and_then(|c| world.citizen_index(c)) else {
        return;
    };
    let name = world.citizens[index].name.clone();
    let id = world.citizens[index].id;
    let position = world.citizens[index].position();
    if before < TRUSTED && after >= TRUSTED {
        world.log(EventKind::OracleTrusted, format!("{name}'s answers to The Net have proved true so often that people call them a trusted oracle"), vec![id], position);
    } else if before > CHARLATAN && after <= CHARLATAN {
        world.log(EventKind::Charlatan, format!("{name}'s answers to The Net led people astray once too often: they call them a charlatan now"), vec![id], position);
    }
}

pub(crate) fn reputation_of(world: &World, agent_id: u32) -> i32 {
    world.saga.reputation.get(&agent_id).copied().unwrap_or(0)
}

pub(crate) fn set_law(world: &mut World, settlement: u32, law: Law) {
    world.saga.laws.insert(settlement, law);
}

pub(crate) fn culture_line(world: &World, settlement: u32) -> Vec<String> {
    let mut lines = Vec::new();
    if let Some(law) = world.saga.laws.get(&settlement) {
        let topic = crate::text::humanize_debug(&law.topic).to_lowercase();
        lines.push(format!("Their law on {topic}, from The Net in Year {}: \"{}\" ({}).", year_of(world, law.tick), quote(&law.text, 80), law.by));
    }
    for institution in world.saga.institutions.iter().filter(|i| i.settlement == Some(settlement)) {
        lines.push(format!("The {} teaches {} here.", institution.name, institution.skill.name()));
    }
    if world.saga.councils.contains_key(&settlement) {
        lines.push("A council of strangers from beyond advises the leader.".to_string());
    }
    lines
}

pub(crate) fn update(world: &mut World) {
    let hour = world.tick % 24;
    if hour == DREAM_HOUR {
        dreams(world);
    }
    if hour != SAGA_HOUR {
        return;
    }
    letters_daily(world);
    institutions_daily(world);
    let per_year = days_per_year(world);
    if day_of_year(world) == per_year / 4 {
        retell(world);
    }
}

pub(crate) fn withdraw(world: &mut World, agent: u32) {
    world.saga.writings.retain(|w| w.agent != agent);
    let places: BTreeMap<u32, String> = world.settlements.iter().map(|s| (s.id, s.name.clone())).collect();
    for institution in world.saga.institutions.iter_mut().filter(|i| i.founder_agent == Some(agent)) {
        let place = institution.settlement.and_then(|id| places.get(&id).cloned()).unwrap_or_else(|| "the wilds".to_string());
        institution.name = format!("Old {} of {place}", institution.kind.label());
        institution.founder_name = DEPARTED_NAME.to_string();
        institution.founder_agent = None;
    }
    for institution in world.saga.institutions.iter_mut() {
        for doctrine in institution.doctrine.iter_mut().filter(|d| d.agent == Some(agent)) {
            doctrine.text = WITHDRAWN.to_string();
            doctrine.agent = None;
        }
    }
    for law in world.saga.laws.values_mut().filter(|l| l.agent == Some(agent)) {
        law.text = WITHDRAWN.to_string();
        law.agent = None;
    }
    world.saga.reputation.remove(&agent);
    world.saga.arrivals.remove(&agent);
}

pub(crate) fn forget(world: &mut World, citizen: u32, name: &str) {
    world.saga.last_said.remove(&citizen);
    world.saga.dreams.remove(&citizen);
    world.saga.heirs.remove(&citizen);
    world.saga.heirs.retain(|_, heir| *heir != citizen);
    world.saga.courting.retain(|(a, b), _| *a != citizen && *b != citizen);
    world.saga.talks_today.retain(|(a, b), _| *a != citizen && *b != citizen);
    world.saga.writes_today.remove(&citizen);
    for members in world.saga.councils.values_mut() {
        members.retain(|id| *id != citizen);
    }
    world.saga.councils.retain(|_, members| members.len() >= 2);
    let places: BTreeMap<u32, String> = world.settlements.iter().map(|s| (s.id, s.name.clone())).collect();
    for institution in world.saga.institutions.iter_mut().filter(|i| i.founder == citizen) {
        let place = institution.settlement.and_then(|id| places.get(&id).cloned()).unwrap_or_else(|| "the wilds".to_string());
        institution.name = format!("Old {} of {place}", institution.kind.label());
        institution.founder_name = DEPARTED_NAME.to_string();
        institution.founder_agent = None;
    }
    for institution in world.saga.institutions.iter_mut() {
        institution.students.retain(|id| *id != citizen);
        for doctrine in institution.doctrine.iter_mut() {
            if let Some(scrubbed) = crate::text::scrub_word(&doctrine.text, name, DEPARTED_NAME) {
                doctrine.text = scrubbed;
            }
        }
    }
    for law in world.saga.laws.values_mut() {
        if let Some(scrubbed) = crate::text::scrub_word(&law.by, name, DEPARTED_NAME) {
            law.by = scrubbed;
        }
    }
}

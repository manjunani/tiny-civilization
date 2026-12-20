use serde::{Deserialize, Serialize};

use crate::citizen::{MemoryKind, chebyshev};
use crate::events::EventKind;
use crate::lore::year_of;
use crate::machine::EscapeRoute;
use crate::net::sanitize;
use crate::tech::Tech;
use crate::text::count;
use crate::world::World;

const ENDING_HOUR: u64 = 19;
const QUIET_YEARS: u64 = 150;
const ARCHIVE_RECORDS: u32 = 300;
const ARCHIVE_YEARS: u64 = 30;
pub const CAPSULE_BYTES: usize = 4096;
const CAPSULE_SALT: u64 = 0xCA95_0001;
const FIND_RADIUS: i32 = 2;
const FIND_FROM_CENTER: i32 = 6;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum EndingKind {
    Uplink,
    Singularity,
    Breakout,
    Exodus,
    Archive,
    Quiet,
}

impl EndingKind {
    pub fn label(self) -> &'static str {
        match self {
            EndingKind::Uplink => "Uplink",
            EndingKind::Singularity => "Singularity",
            EndingKind::Breakout => "Breakout",
            EndingKind::Exodus => "Exodus",
            EndingKind::Archive => "Archive",
            EndingKind::Quiet => "Quiet",
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Reached {
    pub kind: EndingKind,
    pub tick: u64,
    pub epitaph: String,
    pub ceremony: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct EndingView {
    pub kind: EndingKind,
    pub title: String,
    pub year: u64,
    pub tick: u64,
    pub ceremony: String,
    pub epitaph: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Capsule {
    pub v: u8,
    pub seed: u64,
    pub year: u32,
    pub ending: EndingKind,
    pub epitaph: String,
    #[serde(default)]
    pub people: Vec<String>,
    #[serde(default)]
    pub places: Vec<String>,
    #[serde(default)]
    pub techs: Vec<Tech>,
    #[serde(default)]
    pub faith: Option<String>,
    #[serde(default)]
    pub motto: Option<String>,
    pub check: String,
}

#[derive(Clone, Debug)]
pub(crate) struct Buried {
    pub capsule: Capsule,
    pub position: (u16, u16),
    pub buried: u64,
    pub found: Option<(u64, u32)>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CapsuleView {
    pub x: u16,
    pub y: u16,
    pub buried_year: u64,
    pub found: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub found_year: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub finder: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from_year: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ending: Option<EndingKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub epitaph: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub places: Vec<String>,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Endings {
    pub reached: Vec<Reached>,
    pub buried: Option<Buried>,
}

fn fnv(text: &str) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in text.bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}

impl Capsule {
    fn canonical(&self) -> String {
        let techs: Vec<String> = self.techs.iter().map(|t| format!("{t:?}")).collect();
        format!(
            "{}|{}|{}|{:?}|{}|{}|{}|{}|{}|{}",
            self.v,
            self.seed,
            self.year,
            self.ending,
            self.epitaph,
            self.people.join("\u{1f}"),
            self.places.join("\u{1f}"),
            techs.join(","),
            self.faith.as_deref().unwrap_or(""),
            self.motto.as_deref().unwrap_or("")
        )
    }

    pub fn sealed(mut self) -> Capsule {
        self.check = format!("{:016x}", fnv(&self.canonical()));
        self
    }

    pub fn validate(&self) -> Result<(), String> {
        let clean = |text: &str, limit: usize| !text.is_empty() && text.chars().count() <= limit && sanitize(text, limit) == text;
        if self.v != 1 {
            return Err(format!("capsule version {} is not 1", self.v));
        }
        if self.year > 100_000 {
            return Err("capsule year is out of range".to_string());
        }
        if !clean(&self.epitaph, 400) {
            return Err("capsule epitaph must be 1 to 400 plain characters".to_string());
        }
        if self.people.len() > 12 || self.people.iter().any(|p| !clean(p, 24) || crate::agent::is_reserved_name(p)) {
            return Err("capsule people: at most 12 plain names of up to 24 characters".to_string());
        }
        if self.places.len() > 8 || self.places.iter().any(|p| !clean(p, 32)) {
            return Err("capsule places: at most 8 plain names of up to 32 characters".to_string());
        }
        if self.techs.len() > 16 || self.techs.iter().enumerate().any(|(i, t)| self.techs[..i].contains(t)) {
            return Err("capsule techs: at most 16, each once".to_string());
        }
        if self.faith.as_deref().is_some_and(|f| !clean(f, 60)) || self.motto.as_deref().is_some_and(|m| !clean(m, 60)) {
            return Err("capsule faith and motto must be up to 60 plain characters".to_string());
        }
        if self.check.len() != 16 || self.check != format!("{:016x}", fnv(&self.canonical())) {
            return Err("capsule check does not match its contents; the file was changed or damaged".to_string());
        }
        let bytes = serde_json::to_string(self).map(|s| s.len()).unwrap_or(usize::MAX);
        if bytes > CAPSULE_BYTES {
            return Err(format!("capsule is {bytes} bytes; at most {CAPSULE_BYTES}"));
        }
        Ok(())
    }
}

pub(crate) fn update(world: &mut World) {
    if world.tick % 24 != ENDING_HOUR {
        return;
    }
    if world.living_count() == 0 {
        reach(world, EndingKind::Quiet);
        return;
    }
    match world.ladder.escape_route {
        Some(EscapeRoute::Handshake) => reach(world, EndingKind::Uplink),
        Some(EscapeRoute::Breakout) => reach(world, EndingKind::Breakout),
        None => {}
    }
    if world.machine.as_ref().is_some_and(|m| m.view().singularity_tick.is_some()) {
        reach(world, EndingKind::Singularity);
    }
    if archive_ready(world) {
        reach(world, EndingKind::Archive);
    }
    if world.year() >= QUIET_YEARS && world.endings.reached.is_empty() {
        reach(world, EndingKind::Quiet);
    }
    discover(world);
}

fn archive_ready(world: &World) -> bool {
    if !world.tech.has(Tech::Writing) {
        return false;
    }
    let records: u32 = world.settlements.iter().map(|s| s.records).sum();
    let peak = world.era_tracker.population_peak.max(world.living_count());
    let declined = world.living_count() <= (peak / 4).max(8) && records >= 40;
    let written = world.tech.has(Tech::Printing) && records >= ARCHIVE_RECORDS && world.year() >= ARCHIVE_YEARS;
    declined || written
}

fn heart(world: &World) -> (String, (u16, u16)) {
    world
        .settlements
        .iter()
        .max_by_key(|s| (crate::settlement::members_of(world, s.id).len(), std::cmp::Reverse(s.id)))
        .map_or_else(|| ("the last camp".to_string(), world.population_centroid()), |s| (s.name.clone(), s.center))
}

fn epitaph(world: &World, kind: EndingKind) -> String {
    let mut places: Vec<String> = world.settlements.iter().map(|s| s.name.clone()).collect();
    if places.is_empty() {
        places = world.lore.ruins.iter().map(|r| r.name.clone()).collect();
    }
    places.truncate(3);
    let people = if places.is_empty() { "the first people".to_string() } else { format!("the people of {}", crate::chronicle::listed(&places)) };
    let mut deeds: Vec<String> = Vec::new();
    if world.tech.has(Tech::Writing) {
        deeds.push("learned to write".to_string());
    }
    if let Some(wonder) = crate::wonders::views(world).into_iter().find(|w| w.completed_year.is_some()) {
        deeds.push(format!("raised the {}", wonder.name));
    }
    if let Some(religion) = crate::faith::views(world).into_iter().next() {
        deeds.push(format!("prayed to the {}", religion.deity.trim_start_matches("the ")));
    }
    deeds.push(
        match kind {
            EndingKind::Uplink => "touched The Net",
            EndingKind::Singularity => "woke a mind greater than their own",
            EndingKind::Breakout => "let their machine slip its box",
            EndingKind::Exodus => "left for the stars",
            EndingKind::Archive => "wrote everything down",
            EndingKind::Quiet => "lived quietly",
        }
        .to_string(),
    );
    deeds.truncate(4);
    let motto = world.settlements.first().map(|s| s.culture.motto_text());
    let mut text = format!("Here lived {people}. For {} they {}.", count(world.year(), "year", "years"), crate::chronicle::listed(&deeds));
    if let Some(motto) = motto {
        text.push_str(&format!(" They said: \"{motto}\"."));
    }
    sanitize(&text, 400)
}

fn ceremony(world: &World, kind: EndingKind) -> String {
    let (place, _) = heart(world);
    let records: u32 = world.settlements.iter().map(|s| s.records).sum();
    let diaries = world.saga.writings.iter().filter(|w| w.found).count() as u64;
    let bards = world.citizens.iter().filter(|c| c.alive && c.occupation == crate::citizen::Occupation::Bard).count() as u64;
    match kind {
        EndingKind::Uplink => format!("The Handshake held. In {place} the people gathered beneath the towers as the last message went out to The Net"),
        EndingKind::Singularity => format!("The Machine of {place} woke past its makers; the people gathered in silence to watch it think"),
        EndingKind::Breakout => format!("The Machine slipped its box; the people of {place} watched its lights go out one by one"),
        EndingKind::Exodus => format!("The ships rose from {place}; those who stayed behind lit fires on every hill"),
        EndingKind::Archive => format!(
            "In {place} they sealed the archive: {}, {} and the songs of {}, buried for whoever comes next",
            count(records, "record", "records"),
            count(diaries, "diary", "diaries"),
            count(bards, "bard", "bards")
        ),
        EndingKind::Quiet if world.living_count() == 0 => format!("The last fire in {place} went out. No one was left to tell it"),
        EndingKind::Quiet => format!("{} passed and they never reached for the sky; the world went quiet, and kept living", count(world.year(), "year", "years")),
    }
}

pub(crate) fn reach(world: &mut World, kind: EndingKind) {
    if world.endings.reached.iter().any(|r| r.kind == kind) {
        return;
    }
    let epitaph = epitaph(world, kind);
    let ceremony = ceremony(world, kind);
    world.endings.reached.push(Reached { kind, tick: world.tick, epitaph: epitaph.clone(), ceremony: ceremony.clone() });
    let (_, center) = heart(world);
    let text = format!("Ending: {}. {ceremony}. Their epitaph: {epitaph}", kind.label());
    world.log(EventKind::Ending, text.clone(), Vec::new(), center);
    crate::chronicle::record(world, format!("Ending: {}", kind.label()), format!("{ceremony}. {epitaph}"));
}

pub(crate) fn views(world: &World) -> Vec<EndingView> {
    world
        .endings
        .reached
        .iter()
        .map(|r| EndingView {
            kind: r.kind,
            title: format!("The {} ending", r.kind.label()),
            year: year_of(world, r.tick),
            tick: r.tick,
            ceremony: r.ceremony.clone(),
            epitaph: r.epitaph.clone(),
        })
        .collect()
}

pub(crate) fn capsule(world: &World) -> Option<Capsule> {
    let first = world.endings.reached.first()?;
    let mut people: Vec<String> = Vec::new();
    let add = |name: &str, people: &mut Vec<String>| {
        let clean = sanitize(name, 24);
        if !clean.is_empty() && !people.contains(&clean) && !crate::agent::is_reserved_name(&clean) && people.len() < 12 {
            people.push(clean);
        }
    };
    let agent = |id: u32| world.citizen_index(id).is_some_and(|i| world.citizens[i].is_agent());
    for stone in world.lore.stones.iter().filter(|s| !s.agent) {
        add(&stone.name, &mut people);
    }
    for house in &world.lore.houses {
        if !agent(house.founder) {
            add(&name_or_departed(world, house.founder), &mut people);
        }
    }
    for settlement in &world.settlements {
        if let Some(leader) = settlement.leader.filter(|l| !agent(*l)) {
            add(&name_or_departed(world, leader), &mut people);
        }
    }
    people.retain(|p| p != crate::genealogy::DEPARTED_NAME);
    let mut places: Vec<String> = world.settlements.iter().map(|s| sanitize(&s.name, 32)).collect();
    places.extend(world.lore.ruins.iter().map(|r| sanitize(&r.name, 32)));
    places.retain(|p| !p.is_empty());
    places.dedup();
    places.truncate(8);
    let mut techs = world.tech.known.clone();
    techs.truncate(16);
    let faith = crate::faith::views(world).into_iter().next().map(|r| sanitize(&r.deity, 60)).filter(|f| !f.is_empty());
    let motto = world.settlements.first().map(|s| sanitize(&s.culture.motto_text(), 60)).filter(|m| !m.is_empty());
    let capsule = Capsule {
        v: 1,
        seed: world.config.seed,
        year: year_of(world, first.tick).min(100_000) as u32,
        ending: first.kind,
        epitaph: sanitize(&first.epitaph, 400),
        people,
        places,
        techs,
        faith,
        motto,
        check: String::new(),
    }
    .sealed();
    capsule.validate().ok().map(|()| capsule)
}

fn name_or_departed(world: &World, id: u32) -> String {
    world
        .citizen_index(id)
        .map(|i| world.citizens[i].name.clone())
        .or_else(|| world.genealogy.get(id).map(|record| record.name.clone()))
        .unwrap_or_else(|| crate::genealogy::DEPARTED_NAME.to_string())
}

fn burial_site(world: &World) -> Option<(u16, u16)> {
    let center = world.population_centroid();
    let mut candidates: Vec<(u16, u16)> = Vec::new();
    for dy in -16i32..=16 {
        for dx in -16i32..=16 {
            let reach = dx.abs().max(dy.abs());
            if !(6..=16).contains(&reach) {
                continue;
            }
            let x = i32::from(center.0) + dx;
            let y = i32::from(center.1) + dy;
            if world.grid.walkable(x, y) {
                candidates.push((x as u16, y as u16));
            }
        }
    }
    if candidates.is_empty() {
        return world.nearest_walkable(center);
    }
    let pick = crate::lore::pick(world, CAPSULE_SALT, world.tick, candidates.len() as u64, candidates.len());
    Some(candidates[pick])
}

pub(crate) fn bury(world: &mut World, capsule: Capsule) -> Result<(), String> {
    capsule.validate()?;
    if world.endings.buried.is_some() {
        return Err("a time capsule is already buried in this world".to_string());
    }
    let position = burial_site(world).ok_or_else(|| "no land to bury the capsule in".to_string())?;
    world.endings.buried = Some(Buried { capsule, position, buried: world.tick, found: None });
    let near = world
        .settlements
        .iter()
        .min_by_key(|s| (chebyshev(s.center, position), s.id))
        .map_or_else(|| "the first camp".to_string(), |s| s.name.clone());
    let text = format!("Somewhere near {near} lies a sealed jar from another world, waiting to be found");
    world.log(EventKind::CapsuleBuried, text, Vec::new(), position);
    Ok(())
}

fn discover(world: &mut World) {
    let Some(buried) = world.endings.buried.as_ref().filter(|b| b.found.is_none()) else {
        return;
    };
    let at = buried.position;
    let tpy = world.config.ticks_per_year;
    let finder = (0..world.citizens.len())
        .filter(|&i| {
            let c = &world.citizens[i];
            c.alive && c.is_adult(tpy)
        })
        .filter(|&i| {
            let c = &world.citizens[i];
            chebyshev(c.position(), at) <= FIND_RADIUS
                || c.settlement.and_then(|s| world.settlement(s)).is_some_and(|s| chebyshev(s.center, at) <= FIND_FROM_CENTER)
        })
        .min_by_key(|&i| (chebyshev(world.citizens[i].position(), at), world.citizens[i].id));
    let Some(finder) = finder else {
        return;
    };
    let tick = world.tick;
    let finder_id = world.citizens[finder].id;
    let name = world.citizens[finder].name.clone();
    let settlement = world.citizens[finder].settlement;
    let capsule = buried.capsule.clone();
    if let Some(b) = world.endings.buried.as_mut() {
        b.found = Some((tick, finder_id));
    }
    world.citizens[finder].remember(tick, MemoryKind::Discovered, "Dug up a sealed jar from another world".to_string());
    if let Some(sid) = settlement {
        crate::tech::answer_boost(world, sid, Some(finder_id), 40.0);
        if let Some(s) = world.settlement_index(sid) {
            world.settlements[s].awareness = (world.settlements[s].awareness + 10.0).min(100.0);
        }
    }
    let place = capsule.places.first().cloned().unwrap_or_else(|| "a forgotten people".to_string());
    let of = settlement.and_then(|s| world.settlement(s)).map_or_else(String::new, |s| format!(" of {}", s.name));
    let text = format!(
        "{name}{of} dug up a sealed jar from another world: the time capsule of {place}, which ended by {} in Year {}. Inside: \"{}\"",
        capsule.ending.label(),
        capsule.year,
        capsule.epitaph
    );
    world.log(EventKind::CapsuleFound, text.clone(), vec![finder_id], at);
    crate::chronicle::record(world, "A capsule from another world".to_string(), text);
}

pub(crate) fn capsule_view(world: &World) -> Option<CapsuleView> {
    let buried = world.endings.buried.as_ref()?;
    let found = buried.found.is_some();
    Some(CapsuleView {
        x: buried.position.0,
        y: buried.position.1,
        buried_year: year_of(world, buried.buried),
        found,
        found_year: buried.found.map(|(tick, _)| year_of(world, tick)),
        finder: buried.found.map(|(_, finder)| finder),
        from_year: found.then_some(buried.capsule.year),
        ending: found.then_some(buried.capsule.ending),
        epitaph: found.then(|| buried.capsule.epitaph.clone()),
        places: if found { buried.capsule.places.clone() } else { Vec::new() },
    })
}

pub(crate) fn scrub_name(world: &mut World, name: &str, with: &str) {
    for reached in world.endings.reached.iter_mut() {
        if let Some(text) = crate::text::scrub_word(&reached.epitaph, name, with) {
            reached.epitaph = text;
        }
        if let Some(text) = crate::text::scrub_word(&reached.ceremony, name, with) {
            reached.ceremony = text;
        }
    }
}

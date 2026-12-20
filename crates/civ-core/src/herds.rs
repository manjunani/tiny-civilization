use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use crate::chronicle;
use crate::citizen::{MemoryKind, Occupation, SkillKind, chebyshev};
use crate::earth::{CRADLES, Cradle};
use crate::environment::LocalSeason;
use crate::events::{Drama, EventKind};
use crate::lore::{days_per_year, pick, roll};
use crate::realm::{REALM_HOUR, free_worker, place};
use crate::settlement::members_of;
use crate::society::Culture;
use crate::terrain::TileKind;
use crate::world::{SpawnSpec, World};

const HERD_SALT: u64 = 0x4E2D_0001;
const CRADLE_SALT: u64 = 0x4E2D_0002;
const GREETING_SALT: u64 = 0x4E2D_0003;
const HERDS_ISLAND: usize = 4;
const HERDS_EARTH: usize = 8;
const HERD_SAMPLES: u64 = 600;
const HERD_START: u16 = 20;
const HERD_MAX: u16 = 45;
const HERD_REACH: i32 = 25;
const TEND_RANGE: i32 = 5;
const HERD_FOOD: u16 = 2;
const TAME_DAYS: u16 = 20;
const NOMAD_SPAN: i32 = 10;
const CRADLE_YEAR: u64 = 20;
const CRADLE_PEOPLE: u32 = 8;
const CONTACT_RANGE: i32 = 8;
const SETTLEMENT_CONTACT: i32 = 14;
const GREETING: &str = "we come in peace and bring you food";
const REPLY: &str = "who are you and where is your river";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum HerdKind {
    Aurochs,
    Goats,
    Reindeer,
    Horses,
    Bison,
    Llamas,
}

impl HerdKind {
    fn label(self) -> &'static str {
        match self {
            HerdKind::Aurochs => "aurochs",
            HerdKind::Goats => "goats",
            HerdKind::Reindeer => "reindeer",
            HerdKind::Horses => "wild horses",
            HerdKind::Bison => "bison",
            HerdKind::Llamas => "llamas",
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Herd {
    pub id: u32,
    pub kind: HerdKind,
    pub position: (u16, u16),
    pub summer: (u16, u16),
    pub winter: (u16, u16),
    pub size: u16,
    pub tended: BTreeMap<u32, u16>,
    pub tamed_by: Option<u32>,
    pub grazed: u16,
}

#[derive(Clone, Debug)]
pub(crate) struct DistantCradle {
    pub band: u8,
    pub center: (u16, u16),
    pub label: String,
    pub dialect: Vec<u8>,
    pub spawned: u64,
    pub contact: Option<(u64, (u16, u16))>,
    pub settlements: BTreeSet<u32>,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Wilds {
    pub herds: Vec<Herd>,
    pub placed: bool,
    pub nomads: BTreeSet<u32>,
    pub cradle: Option<DistantCradle>,
    pub cradle_due: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct HerdView {
    pub id: u32,
    pub kind: HerdKind,
    pub x: u16,
    pub y: u16,
    pub size: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tamed_by: Option<u32>,
    pub summer: [u16; 2],
    pub winter: [u16; 2],
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CradleView {
    pub x: u16,
    pub y: u16,
    pub label: String,
    pub year: u64,
    pub people: u32,
    pub settlements: Vec<u32>,
    pub dialect: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contact_year: Option<u64>,
}

pub(crate) fn views(world: &World) -> Vec<HerdView> {
    world
        .realm
        .wilds
        .herds
        .iter()
        .map(|h| HerdView {
            id: h.id,
            kind: h.kind,
            x: h.position.0,
            y: h.position.1,
            size: h.size,
            tamed_by: h.tamed_by,
            summer: [h.summer.0, h.summer.1],
            winter: [h.winter.0, h.winter.1],
        })
        .collect()
}

pub(crate) fn cradle_view(world: &World) -> Option<CradleView> {
    let cradle = world.realm.wilds.cradle.as_ref()?;
    Some(CradleView {
        x: cradle.center.0,
        y: cradle.center.1,
        label: cradle.label.clone(),
        year: crate::lore::year_of(world, cradle.spawned),
        people: world.citizens.iter().filter(|c| c.alive && c.band == cradle.band).count() as u32,
        settlements: cradle.settlements.iter().copied().filter(|sid| world.settlement(*sid).is_some()).collect(),
        dialect: crate::language::shift_labels(&cradle.dialect),
        contact_year: cradle.contact.map(|(tick, _)| crate::lore::year_of(world, tick)),
    })
}

pub(crate) fn people_of_settlement(world: &World, settlement: u32) -> u8 {
    u8::from(world.realm.wilds.cradle.as_ref().is_some_and(|c| c.settlements.contains(&settlement)))
}

fn grazing(kind: TileKind) -> bool {
    matches!(kind, TileKind::Grass | TileKind::Tundra | TileKind::Hills)
}

fn kind_for(world: &World, idx: usize, salt: u64) -> HerdKind {
    let (x, y) = world.grid.xy(idx);
    match world.grid.tiles[idx].kind {
        TileKind::Tundra => HerdKind::Reindeer,
        TileKind::Hills if world.is_earth() && x >= 190 && y >= 55 => HerdKind::Llamas,
        TileKind::Hills => HerdKind::Goats,
        _ if world.is_earth() && x >= 190 => HerdKind::Bison,
        _ if world.grid.latitude(y).is_some_and(|lat| lat > 42.0) => HerdKind::Horses,
        _ => {
            if crate::rng::hash3(world.config.seed ^ HERD_SALT, salt, 9).is_multiple_of(3) {
                HerdKind::Horses
            } else {
                HerdKind::Aurochs
            }
        }
    }
}

fn place_herds(world: &mut World) {
    world.realm.wilds.placed = true;
    let wanted = if world.is_earth() { HERDS_EARTH } else { HERDS_ISLAND };
    let count = world.grid.tiles.len() as u64;
    let seed = world.config.seed;
    let origin = world.map_center();
    for sample in 0..HERD_SAMPLES {
        if world.realm.wilds.herds.len() >= wanted {
            break;
        }
        let idx = (crate::rng::hash3(seed ^ HERD_SALT, sample, 1) % count) as usize;
        if !grazing(world.grid.tiles[idx].kind) {
            continue;
        }
        let winter = world.grid.xy(idx);
        if world.is_earth() && chebyshev(winter, origin) > 70 {
            continue;
        }
        if world.realm.wilds.herds.iter().any(|h| chebyshev(h.winter, winter) < 10) {
            continue;
        }
        let span = 8 + (crate::rng::hash3(seed ^ HERD_SALT, sample, 2) % 13) as i32;
        let angle = (crate::rng::hash3(seed ^ HERD_SALT, sample, 3) % 8) as usize;
        let (dx, dy) = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)][angle];
        let sx = i32::from(winter.0) + dx * span;
        let sy = i32::from(winter.1) + dy * span;
        if !world.grid.walkable(sx, sy) || !grazing(world.grid.tile(sx as u16, sy as u16).kind) {
            continue;
        }
        let summer = (sx as u16, sy as u16);
        if !world.grid.same_landmass(winter, summer) {
            continue;
        }
        let id = world.realm.wilds.herds.len() as u32 + 1;
        let kind = kind_for(world, idx, sample);
        let size = HERD_START + (crate::rng::hash3(seed ^ HERD_SALT, sample, 4) % 15) as u16;
        world.realm.wilds.herds.push(Herd { id, kind, position: winter, summer, winter, size, tended: BTreeMap::new(), tamed_by: None, grazed: 0 });
    }
}

fn summering(season: LocalSeason) -> bool {
    matches!(season, LocalSeason::Spring | LocalSeason::Summer | LocalSeason::Wet)
}

pub(crate) fn daily(world: &mut World) {
    if !world.realm.wilds.placed {
        place_herds(world);
        schedule_cradle(world);
    }
    roam(world);
    tend(world);
    cradle(world);
}

fn roam(world: &mut World) {
    let day = world.tick / 24;
    for index in 0..world.realm.wilds.herds.len() {
        let herd = &world.realm.wilds.herds[index];
        let season = world.local_season_at(herd.position.1);
        let target = if summering(season) { herd.summer } else { herd.winter };
        let here = herd.position;
        let mut best = here;
        let mut best_distance = chebyshev(here, target);
        for (dx, dy) in [(0i32, -1i32), (1, 0), (0, 1), (-1, 0), (1, -1), (1, 1), (-1, 1), (-1, -1)] {
            let nx = i32::from(here.0) + dx;
            let ny = i32::from(here.1) + dy;
            if !world.grid.walkable(nx, ny) {
                continue;
            }
            let next = (nx as u16, ny as u16);
            let distance = chebyshev(next, target);
            if distance < best_distance {
                best = next;
                best_distance = distance;
            }
        }
        let herd = &mut world.realm.wilds.herds[index];
        herd.position = best;
        if day % 10 == 0 && herd.size < HERD_MAX {
            herd.size += 1;
        }
    }
}

fn tend(world: &mut World) {
    let tick = world.tick;
    let herders: Vec<usize> =
        (0..world.citizens.len()).filter(|&i| world.citizens[i].alive && world.citizens[i].occupation == Occupation::Herder).collect();
    let mut tamed: Vec<(usize, u32)> = Vec::new();
    for index in herders {
        let position = world.citizens[index].position();
        let Some(slot) = world.realm.wilds.herds.iter().position(|h| h.size >= 6 && chebyshev(h.position, position) <= TEND_RANGE) else {
            continue;
        };
        let citizen = &mut world.citizens[index];
        citizen.inventory.food = (citizen.inventory.food + HERD_FOOD).min(crate::citizen::FOOD_CAP);
        citizen.skills.grow(SkillKind::Gathering, 0.05);
        let settlement = citizen.settlement;
        let herd = &mut world.realm.wilds.herds[slot];
        herd.grazed += 1;
        if herd.grazed >= 4 {
            herd.grazed = 0;
            herd.size = herd.size.saturating_sub(1);
        }
        if let Some(sid) = settlement {
            let days = herd.tended.entry(sid).or_insert(0);
            *days = days.saturating_add(1);
            if *days >= TAME_DAYS && herd.tamed_by.is_none() {
                herd.tamed_by = Some(sid);
                tamed.push((slot, sid));
            }
        }
    }
    for (slot, sid) in tamed {
        let herd = world.realm.wilds.herds[slot].clone();
        let terrain = match world.grid.tile(herd.position.0, herd.position.1).kind {
            TileKind::Hills => "high hills",
            TileKind::Tundra => "cold plains",
            _ => "open grass",
        };
        for member in members_of(world, sid) {
            if world.citizens[member].occupation == Occupation::Herder {
                world.citizens[member].remember(tick, MemoryKind::Herd, format!("Tamed the {}", herd.kind.label()));
            }
        }
        let text = format!("{}'s herders tamed the {} of the {terrain}", place(world, sid), herd.kind.label());
        world.log_drama(EventKind::HerdTamed, text, Vec::new(), herd.position, Drama::new(35, "herd"));
        if chebyshev(herd.summer, herd.winter) >= NOMAD_SPAN && world.realm.wilds.nomads.insert(sid) {
            let text = format!(
                "{} became half nomadic: each summer its herders follow the {} to the far pastures and back",
                place(world, sid),
                herd.kind.label()
            );
            world.log_drama(EventKind::Nomads, text, Vec::new(), herd.summer, Drama::new(40, "nomads"));
        }
    }
    let alive: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    world.realm.wilds.nomads.retain(|sid| alive.contains(sid));
    for herd in world.realm.wilds.herds.iter_mut() {
        if herd.tamed_by.is_some_and(|sid| !alive.contains(&sid)) {
            herd.tamed_by = None;
            herd.tended.clear();
        }
    }
}

pub(crate) fn herd_near(world: &World, settlement: u32) -> Option<(u16, u16)> {
    let center = world.settlement(settlement)?.center;
    world
        .realm
        .wilds
        .herds
        .iter()
        .filter(|h| h.size >= 6 && (h.tamed_by == Some(settlement) || chebyshev(h.position, center) <= HERD_REACH))
        .min_by_key(|h| (chebyshev(h.position, center), h.id))
        .map(|h| h.position)
}

pub(crate) fn herd_for(world: &World, index: usize) -> Option<(u16, u16)> {
    let settlement = world.citizens[index].settlement?;
    herd_near(world, settlement)
}

pub(crate) fn camp(world: &World, settlement: u32) -> Option<[u16; 2]> {
    if !world.realm.wilds.nomads.contains(&settlement) {
        return None;
    }
    world.realm.wilds.herds.iter().find(|h| h.tamed_by == Some(settlement)).map(|h| [h.position.0, h.position.1])
}

pub(crate) fn assign_herders(world: &mut World) {
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for sid in ids {
        if herd_near(world, sid).is_none() {
            continue;
        }
        let tamed = world.realm.wilds.herds.iter().any(|h| h.tamed_by == Some(sid));
        let members = members_of(world, sid);
        let wanted = 1 + usize::from(tamed) + usize::from(members.len() >= 30);
        let have = members.iter().filter(|&&m| world.citizens[m].occupation == Occupation::Herder).count();
        let leader = world.settlement(sid).and_then(|s| s.leader);
        let mut candidates: Vec<usize> =
            members.into_iter().filter(|&m| free_worker(world, m, sid, leader) && world.citizens[m].occupation == Occupation::Gatherer).collect();
        candidates.sort_by(|&a, &b| {
            let (ca, cb) = (&world.citizens[a], &world.citizens[b]);
            cb.skills.get(SkillKind::Gathering).total_cmp(&ca.skills.get(SkillKind::Gathering)).then(ca.id.cmp(&cb.id))
        });
        for pick in candidates.into_iter().take(wanted.saturating_sub(have)) {
            world.citizens[pick].occupation = Occupation::Herder;
        }
    }
}

fn schedule_cradle(world: &mut World) {
    if !world.is_earth() {
        return;
    }
    let tpy = u64::from(world.config.ticks_per_year);
    let day = pick(world, CRADLE_SALT, 0, 1, days_per_year(world) as usize) as u64;
    world.realm.wilds.cradle_due = Some((CRADLE_YEAR - 1) * tpy + day * 24 + REALM_HOUR);
}

fn choose_cradle(world: &World) -> Option<((u16, u16), String)> {
    let origin = world.origin;
    let start = world.config.start.unwrap_or(Cradle::EastAfrica);
    let mut best: Option<(i32, (u16, u16), &'static str)> = None;
    for cradle in CRADLES {
        if cradle == start {
            continue;
        }
        let Some(center) = world.nearest_walkable(cradle.area().center()) else {
            continue;
        };
        let distance = chebyshev(center, origin);
        if !(25..=90).contains(&distance) || !world.grid.same_landmass(origin, center) {
            continue;
        }
        if world.settlements.iter().any(|s| chebyshev(s.center, center) <= 14) {
            continue;
        }
        let score = (distance - 35).abs();
        if best.is_none_or(|(s, _, _)| score < s) {
            best = Some((score, center, cradle.name()));
        }
    }
    if let Some((_, center, label)) = best {
        return Some((center, label.to_string()));
    }
    let count = world.grid.tiles.len() as u64;
    for sample in 0..400u64 {
        let idx = (crate::rng::hash3(world.config.seed ^ CRADLE_SALT, sample, 2) % count) as usize;
        let position = world.grid.xy(idx);
        let distance = chebyshev(position, origin);
        if world.grid.walkable_idx(idx) && (35..=80).contains(&distance) && world.grid.same_landmass(origin, position) {
            return Some((position, "a far valley".to_string()));
        }
    }
    None
}

fn cradle(world: &mut World) {
    if world.realm.wilds.cradle.is_none() && world.realm.wilds.cradle_due.is_some_and(|due| world.tick >= due) {
        world.realm.wilds.cradle_due = None;
        spawn_cradle(world);
    }
    let Some(cradle) = world.realm.wilds.cradle.as_ref() else {
        return;
    };
    if cradle.contact.is_some() {
        return;
    }
    let band = cradle.band;
    let far: Vec<usize> = (0..world.citizens.len()).filter(|&i| world.citizens[i].alive && world.citizens[i].band == band).collect();
    if far.is_empty() {
        return;
    }
    let home: Vec<usize> = (0..world.citizens.len()).filter(|&i| world.citizens[i].alive && world.citizens[i].band != band).collect();
    let mut meeting: Option<(usize, usize)> = None;
    'search: for &b in &far {
        let position = world.citizens[b].position();
        let far_home = world.citizens[b].settlement.and_then(|s| world.settlement(s)).map(|s| (s.id, s.center));
        for &a in &home {
            let near = chebyshev(world.citizens[a].position(), position) <= CONTACT_RANGE;
            let neighbours = match (world.citizens[a].settlement.and_then(|s| world.settlement(s)), far_home) {
                (Some(x), Some((id, center))) => x.id != id && chebyshev(x.center, center) <= SETTLEMENT_CONTACT,
                _ => false,
            };
            if near || neighbours {
                meeting = Some((a, b));
                break 'search;
            }
        }
    }
    if let Some((a, b)) = meeting {
        first_contact(world, a, b);
    }
}

fn spawn_cradle(world: &mut World) {
    let Some((center, label)) = choose_cradle(world) else {
        return;
    };
    world.bands.push(center);
    let band = (world.bands.len() - 1).min(usize::from(u8::MAX)) as u8;
    if world.tech.bands.len() < world.bands.len() {
        world.tech.bands.resize(world.bands.len(), crate::tech::Knowledge::default());
    }
    let seed = world.config.seed;
    let mut dialect = Vec::new();
    for salt in 0..3u64 {
        crate::language::gain_shift(&mut dialect, seed ^ CRADLE_SALT, 0xFA2 + salt);
    }
    let mut ids = Vec::new();
    for n in 0..CRADLE_PEOPLE {
        let dx = (crate::rng::hash3(seed ^ CRADLE_SALT, u64::from(n), 3) % 5) as i32 - 2;
        let dy = (crate::rng::hash3(seed ^ CRADLE_SALT, u64::from(n), 4) % 5) as i32 - 2;
        let (x, y) = (i32::from(center.0) + dx, i32::from(center.1) + dy);
        let position =
            if world.grid.walkable(x, y) && world.grid.same_landmass(center, (x as u16, y as u16)) { (x as u16, y as u16) } else { center };
        let age_years = 16 + (crate::rng::hash3(seed ^ CRADLE_SALT, u64::from(n), 5) % 25) as u32;
        let Some(id) = world.spawn_citizen(SpawnSpec { position, age_years, parents: Vec::new(), agent: None }) else {
            break;
        };
        ids.push(id);
    }
    let tick = world.tick;
    for &id in &ids {
        let Some(index) = world.citizen_index(id) else {
            continue;
        };
        let citizen = &mut world.citizens[index];
        citizen.band = band;
        citizen.name = crate::language::apply(&citizen.name, &dialect);
        citizen.remember(tick, MemoryKind::Contact, format!("Woke beside {label}; no other people are known"));
        for &other in &ids {
            if other != id {
                let bond = 10 + (crate::rng::hash3(seed ^ CRADLE_SALT, u64::from(id), u64::from(other)) % 20) as i32;
                citizen.adjust_affinity(other, bond);
            }
        }
    }
    let count = ids.len();
    world.realm.wilds.cradle =
        Some(DistantCradle { band, center, label: label.clone(), dialect, spawned: tick, contact: None, settlements: BTreeSet::new() });
    let text = format!("Far away, beside {label}, another people woke: {count} strangers with a tongue of their own");
    ids.truncate(12);
    world.log_drama(EventKind::DistantCradle, text.clone(), ids, center, Drama::new(60, "cradle"));
    chronicle::record(world, "Another people".to_string(), text);
}

pub(crate) fn cradle_culture(world: &mut World, founders: &[usize], culture: &mut Culture, settlement: u32) {
    let Some(cradle) = world.realm.wilds.cradle.as_ref() else {
        return;
    };
    let far = founders.iter().filter(|&&i| world.citizens[i].band == cradle.band).count();
    if founders.is_empty() || far * 2 <= founders.len() {
        return;
    }
    culture.dialect = cradle.dialect.clone();
    culture.festival_season =
        crate::environment::Season::from_index(crate::rng::hash3(world.config.seed ^ CRADLE_SALT, u64::from(settlement), 6) % 4);
    if let Some(cradle) = world.realm.wilds.cradle.as_mut() {
        cradle.settlements.insert(settlement);
    }
}

fn first_contact(world: &mut World, a: usize, b: usize) {
    let tick = world.tick;
    let position = world.citizens[b].position();
    let home_dialect = crate::language::dialect_of(world, world.citizens[a].settlement);
    let far_dialect = world.realm.wilds.cradle.as_ref().map(|c| c.dialect.clone()).unwrap_or_default();
    let seed = world.config.seed;
    let said = crate::language::garble(GREETING, &home_dialect, &far_dialect, 0.15, seed ^ GREETING_SALT, 1);
    let heard = crate::language::garble(REPLY, &far_dialect, &home_dialect, 0.15, seed ^ GREETING_SALT, 2);
    if let Some(cradle) = world.realm.wilds.cradle.as_mut() {
        cradle.contact = Some((tick, position));
    }
    let gift = world.citizens[a].inventory.food.min(5);
    world.citizens[a].inventory.food -= gift;
    world.citizens[b].inventory.food = (world.citizens[b].inventory.food + gift).min(crate::citizen::FOOD_CAP);
    let (id_a, id_b) = (world.citizens[a].id, world.citizens[b].id);
    let (name_a, name_b) = (world.citizens[a].name.clone(), world.citizens[b].name.clone());
    world.citizens[a].adjust_affinity(id_b, 15);
    world.citizens[b].adjust_affinity(id_a, 15);
    world.citizens[a].remember(tick, MemoryKind::Contact, format!("Met {name_b}, who speaks a tongue nobody knows"));
    world.citizens[b].remember(tick, MemoryKind::Contact, format!("Met {name_a}, a stranger from beyond the hills"));
    let home_place = world.citizens[a].settlement.map_or_else(|| "the wandering bands".to_string(), |sid| place(world, sid));
    let text = format!(
        "First contact: {name_a} of {home_place} met {name_b} of the far people. {name_a} said \"{said}\"; {name_b} answered \"{heard}\". Neither understood the other, but they traded gifts of food and flint"
    );
    world.log_drama(EventKind::FirstContact, text.clone(), vec![id_a, id_b], position, Drama::new(90, "contact"));
    chronicle::record(world, "First contact".to_string(), text);
    let band = world.citizens[b].band;
    let victims: Vec<usize> = (0..world.citizens.len())
        .filter(|&i| world.citizens[i].alive && world.citizens[i].band == band && i != b)
        .filter(|&i| roll(world, GREETING_SALT, u64::from(world.citizens[i].id), tick) < 0.4)
        .chain(std::iter::once(b))
        .collect();
    let far_settlement = world.citizens[b].settlement;
    crate::outbreak::seed(world, far_settlement, victims, "the strangers' cough", Some(format!("{name_a} of {home_place}")));
    if let (Some(home), Some(far)) = (world.citizens[a].settlement, far_settlement) {
        crate::diplomacy::grieve(world, far, home, 10);
    }
}

pub(crate) fn culture_line(world: &World, settlement: u32) -> Option<String> {
    if people_of_settlement(world, settlement) == 1 {
        return Some("They are the far people, from another cradle, with a tongue of their own.".to_string());
    }
    world.realm.wilds.nomads.contains(&settlement).then(|| "Half the year their herders live in camps beside the herd.".to_string())
}

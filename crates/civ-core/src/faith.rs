use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::chronicle;
use crate::citizen::{MemoryKind, Occupation, chebyshev};
use crate::events::{Drama, EventKind};
use crate::lore::{days_per_year, roll, year_of};
use crate::realm::{adults_of, free_worker, place};
use crate::settlement::{BuildingKind, adjust_relation, food_per_head, free_site_near, members_of};
use crate::terrain::TileKind;
use crate::world::World;

const FAITH_SALT: u64 = 0xFA17_0001;
const SPREAD_SALT: u64 = 0xFA17_0002;
const SCHISM_SALT: u64 = 0xFA17_0003;
const RELIGION_CAP: usize = 12;
const TENET_CAP: usize = 5;
const FAITH_POPULATION: usize = 15;
const FAITH_FOOD_PER_HEAD: f32 = 6.0;
const TEMPLE_STONE: u32 = 30;
const TEMPLE_WOOD: u32 = 20;
const OMEN_RADIUS: i32 = 20;
const PILGRIMAGES_PER_YEAR: usize = 1;
const PILGRIM_RANGE: i32 = 90;
const HOLY_DAY_BOND: i32 = 2;
const HOLY_DAY_CROWD: usize = 60;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum FaithKind {
    River,
    Ancestors,
    Sky,
    Earth,
}

impl FaithKind {
    pub fn deity(self) -> &'static str {
        match self {
            FaithKind::River => "the River Mother",
            FaithKind::Ancestors => "the Ancestors",
            FaithKind::Sky => "the Sky Father",
            FaithKind::Earth => "the Green Mother",
        }
    }

    fn base_name(self) -> &'static str {
        match self {
            FaithKind::River => "River Faith",
            FaithKind::Ancestors => "Way of the Ancestors",
            FaithKind::Sky => "Sky Covenant",
            FaithKind::Earth => "Green Hearth",
        }
    }

    fn origin(self, place: &str) -> String {
        match self {
            FaithKind::River => format!("{place} was founded beside the water, and the water became holy"),
            FaithKind::Ancestors => format!("so many of {place}'s dead lie in its graveyard that the living began to pray to them"),
            FaithKind::Sky => format!("the sky once struck near {place}, and nobody there forgot it"),
            FaithKind::Earth => "the green land fed them through the hard years".to_string(),
        }
    }

    fn first_tenet(self, place: &str, year: u64) -> String {
        match self {
            FaithKind::River => "The river gives and the river takes; thank it before you drink".to_string(),
            FaithKind::Ancestors => format!("The dead of {place} watch the living; bury them with care"),
            FaithKind::Sky => format!("In the years before Year {year} the sky struck near {place}; look up, and be humble"),
            FaithKind::Earth => "The green land feeds those who tend it; waste nothing".to_string(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Power {
    Food,
    Rain,
    Drought,
    Storm,
    Snow,
    Clear,
    Blight,
    Bless,
    Meteor,
    Stranger,
    Flood,
    Fire,
    Quake,
}

impl Power {
    fn seen(self) -> &'static str {
        match self {
            Power::Food => "the food that fell from the sky",
            Power::Rain => "the sudden rain",
            Power::Drought => "the drought the heavens sent",
            Power::Storm => "the storm",
            Power::Snow => "the strange snow",
            Power::Clear => "the clear skies",
            Power::Blight => "the blight",
            Power::Bless => "the blessing",
            Power::Meteor => "the meteor",
            Power::Stranger => "the stranger who appeared from nowhere",
            Power::Flood => "the flood",
            Power::Fire => "the fire",
            Power::Quake => "the shaking earth",
        }
    }

    fn reading(self, kind: FaithKind) -> (i16, &'static str) {
        match (self, kind) {
            (Power::Food, _) => (6, "a gift from"),
            (Power::Rain, _) => (4, "an answer from"),
            (Power::Bless, _) => (4, "the touch of"),
            (Power::Clear, _) => (2, "a smile from"),
            (Power::Stranger, _) => (2, "a messenger of"),
            (Power::Meteor, FaithKind::Sky) => (6, "the voice of"),
            (Power::Meteor, _) => (-4, "the anger of"),
            (Power::Blight, _) => (3, "a punishment from"),
            (Power::Drought, _) => (-3, "the silence of"),
            (Power::Storm | Power::Snow, _) => (-1, "a warning from"),
            (Power::Flood, FaithKind::River) => (2, "the hunger of"),
            (Power::Flood, _) => (-2, "the anger of"),
            (Power::Fire, _) => (-2, "the anger of"),
            (Power::Quake, FaithKind::Ancestors) => (2, "the restless sleep of"),
            (Power::Quake, _) => (-3, "the anger of"),
        }
    }

    fn scripture(self) -> bool {
        matches!(self, Power::Meteor | Power::Blight | Power::Quake | Power::Flood)
    }

    fn sky_sign(self) -> bool {
        matches!(self, Power::Meteor | Power::Blight)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Carrier {
    Caravan,
    Migrant,
    Pilgrims,
}

#[derive(Clone, Debug)]
pub(crate) struct Religion {
    pub id: u32,
    pub name: String,
    pub kind: FaithKind,
    pub origin: u32,
    pub origin_name: String,
    pub site: (u16, u16),
    pub founded: u64,
    pub founder: u32,
    pub founder_name: String,
    pub parent: Option<u32>,
    pub tenets: Vec<String>,
    pub holy_day: u64,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct FaithState {
    pub religions: Vec<Religion>,
    pub next_id: u32,
    pub of: BTreeMap<u32, u32>,
    pub temples: BTreeMap<u32, u32>,
    pub sky_signs: BTreeMap<u32, u64>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReligionView {
    pub id: u32,
    pub name: String,
    pub kind: FaithKind,
    pub deity: String,
    pub origin: u32,
    pub origin_name: String,
    pub x: u16,
    pub y: u16,
    pub founded_year: u64,
    pub founder: u32,
    pub founder_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<u32>,
    pub tenets: Vec<String>,
    pub followers: Vec<u32>,
    pub temples: u32,
}

pub(crate) fn views(world: &World) -> Vec<ReligionView> {
    let faith = &world.realm.faith;
    faith
        .religions
        .iter()
        .map(|r| {
            let followers: Vec<u32> = faith.of.iter().filter(|(_, rid)| **rid == r.id).map(|(sid, _)| *sid).collect();
            let temples = followers.iter().filter(|sid| faith.temples.contains_key(sid)).count() as u32;
            ReligionView {
                id: r.id,
                name: r.name.clone(),
                kind: r.kind,
                deity: r.kind.deity().to_string(),
                origin: r.origin,
                origin_name: r.origin_name.clone(),
                x: r.site.0,
                y: r.site.1,
                founded_year: year_of(world, r.founded),
                founder: r.founder,
                founder_name: r.founder_name.clone(),
                parent: r.parent,
                tenets: r.tenets.clone(),
                followers,
                temples,
            }
        })
        .collect()
}

pub(crate) fn religion_of(world: &World, settlement: u32) -> Option<&Religion> {
    let id = *world.realm.faith.of.get(&settlement)?;
    world.realm.faith.religions.iter().find(|r| r.id == id)
}

pub(crate) fn has_temple(world: &World, settlement: u32) -> bool {
    world.realm.faith.temples.contains_key(&settlement)
}

pub(crate) fn priests(world: &World, settlement: u32) -> u32 {
    members_of(world, settlement).iter().filter(|&&m| world.citizens[m].occupation == Occupation::Priest).count() as u32
}

fn shift_faith(world: &mut World, settlement: u32, delta: i16) {
    if let Some(index) = world.settlement_index(settlement) {
        let faith = &mut world.settlements[index].faith;
        *faith = (*faith + delta).clamp(-50, 50);
    }
}

fn near_water(world: &World, center: (u16, u16), radius: i32) -> bool {
    let grid = &world.grid;
    for dy in -radius..=radius {
        for dx in -radius..=radius {
            let x = i32::from(center.0) + dx;
            let y = i32::from(center.1) + dy;
            if !grid.contains(x, y) {
                continue;
            }
            let idx = grid.idx(x as u16, y as u16);
            if grid.river(idx) || matches!(grid.tiles[idx].kind, TileKind::Water | TileKind::Shallows) {
                return true;
            }
        }
    }
    false
}

fn history_kind(world: &World, settlement: u32, center: (u16, u16)) -> FaithKind {
    if world.realm.faith.sky_signs.contains_key(&settlement) {
        return FaithKind::Sky;
    }
    let graves = world.lore.graves.iter().filter(|g| g.settlement == Some(settlement)).count();
    if graves >= 8 {
        return FaithKind::Ancestors;
    }
    if near_water(world, center, 3) {
        return FaithKind::River;
    }
    FaithKind::Earth
}

fn unique_name(world: &World, base: String, place: &str) -> String {
    if world.realm.faith.religions.iter().any(|r| r.name == base) {
        format!("{base} of {place}")
    } else {
        base
    }
}

pub(crate) fn yearly(world: &mut World) {
    prune(world);
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        if world.realm.faith.religions.len() >= RELIGION_CAP {
            break;
        }
        if world.realm.faith.of.contains_key(&id) {
            continue;
        }
        let members = members_of(world, id);
        if members.len() < FAITH_POPULATION || food_per_head(world, id) < FAITH_FOOD_PER_HEAD {
            continue;
        }
        found_religion(world, id);
    }
}

fn prune(world: &mut World) {
    let faith = &mut world.realm.faith;
    if faith.religions.len() < RELIGION_CAP {
        return;
    }
    let followed: Vec<u32> = faith.of.values().copied().collect();
    if let Some(position) = faith.religions.iter().position(|r| !followed.contains(&r.id)) {
        faith.religions.remove(position);
    }
}

fn found_religion(world: &mut World, settlement: u32) {
    let Some(center) = world.settlement(settlement).map(|s| s.center) else {
        return;
    };
    let tpy = world.config.ticks_per_year;
    let founder = adults_of(world, settlement)
        .into_iter()
        .filter(|&m| !world.citizens[m].is_agent())
        .max_by(|&a, &b| {
            let score = |i: usize| {
                let c = &world.citizens[i];
                c.personality.sociability + c.age_years(tpy) as f32 / 100.0
            };
            score(a).total_cmp(&score(b)).then(world.citizens[b].id.cmp(&world.citizens[a].id))
        });
    let Some(founder) = founder else {
        return;
    };
    let kind = history_kind(world, settlement, center);
    let place = place(world, settlement);
    let year = year_of(world, world.tick);
    let id = world.realm.faith.next_id + 1;
    world.realm.faith.next_id = id;
    let name = unique_name(world, format!("the {}", kind.base_name()), &place);
    let holy_day = crate::lore::pick(world, FAITH_SALT, u64::from(id), 1, days_per_year(world) as usize) as u64;
    let founder_id = world.citizens[founder].id;
    let founder_name = world.citizens[founder].name.clone();
    world.realm.faith.religions.push(Religion {
        id,
        name: name.clone(),
        kind,
        origin: settlement,
        origin_name: place.clone(),
        site: center,
        founded: world.tick,
        founder: founder_id,
        founder_name: founder_name.clone(),
        parent: None,
        tenets: vec![kind.first_tenet(&place, year)],
        holy_day,
    });
    world.realm.faith.of.insert(settlement, id);
    world.citizens[founder].occupation = Occupation::Priest;
    shift_faith(world, settlement, 5);
    let tick = world.tick;
    for member in members_of(world, settlement) {
        world.citizens[member].remember(tick, MemoryKind::Faith, format!("Came to believe in {}", kind.deity()));
    }
    let text = format!("{founder_name} of {place} began to call on {}: {}", kind.deity(), kind.origin(&place));
    world.log_drama(EventKind::FaithBorn, text.clone(), vec![founder_id], center, Drama::new(60, "faith"));
    chronicle::record(world, format!("{} is born", crate::wonders::capitalised(&name)), text);
}

pub(crate) fn daily(world: &mut World, day: u64) {
    world.realm.faith.of.retain(|sid, _| world.settlements.iter().any(|s| s.id == *sid));
    let gone: Vec<u32> = world.realm.faith.temples.iter().filter(|(_, b)| world.building(**b).is_none()).map(|(sid, _)| *sid).collect();
    for sid in gone {
        world.realm.faith.temples.remove(&sid);
    }
    build_temples(world);
    holy_days(world, day);
}

fn build_temples(world: &mut World) {
    let candidates: Vec<u32> = world.realm.faith.of.keys().copied().filter(|sid| !world.realm.faith.temples.contains_key(sid)).collect();
    for sid in candidates {
        let Some(index) = world.settlement_index(sid) else {
            continue;
        };
        let s = &world.settlements[index];
        if s.stone < TEMPLE_STONE + 15 || s.wood < TEMPLE_WOOD + 20 || members_of(world, sid).len() < 6 {
            continue;
        }
        let Some(site) = free_site_near(world, s.center, 6) else {
            continue;
        };
        world.settlements[index].stone -= TEMPLE_STONE;
        world.settlements[index].wood -= TEMPLE_WOOD;
        let building = world.place_building(BuildingKind::Temple, site, Some(sid));
        world.realm.faith.temples.insert(sid, building);
        shift_faith(world, sid, 5);
        let deity = religion_of(world, sid).map_or("their gods", |r| r.kind.deity());
        let text = format!("{} raised a temple to {deity}", place(world, sid));
        world.log_drama(EventKind::TempleBuilt, text, Vec::new(), site, Drama::new(40, "temple"));
    }
}

fn holy_days(world: &mut World, day: u64) {
    let keeping: Vec<(u32, FaithKind)> = world
        .realm
        .faith
        .of
        .iter()
        .filter_map(|(sid, rid)| {
            let religion = world.realm.faith.religions.iter().find(|r| r.id == *rid)?;
            (religion.holy_day == day).then_some((*sid, religion.kind))
        })
        .collect();
    for (sid, kind) in keeping {
        let members = members_of(world, sid);
        if members.len() < 3 {
            continue;
        }
        let ids: Vec<u32> = members.iter().take(HOLY_DAY_CROWD).map(|&m| world.citizens[m].id).collect();
        let tick = world.tick;
        for &member in members.iter().take(HOLY_DAY_CROWD) {
            let citizen = &mut world.citizens[member];
            citizen.energy = (citizen.energy + 10.0).min(100.0);
            for &other in &ids {
                citizen.adjust_affinity(other, HOLY_DAY_BOND);
            }
            citizen.remember(tick, MemoryKind::Faith, format!("Kept the holy day of {}", kind.deity()));
        }
        let temple = has_temple(world, sid);
        shift_faith(world, sid, if temple { 3 } else { 2 });
        if !temple {
            continue;
        }
        let center = world.settlement(sid).map_or((0, 0), |s| s.center);
        let text = format!("{} kept the holy day of {} at the temple", place(world, sid), kind.deity());
        world.log_drama(EventKind::HolyDay, text, Vec::new(), center, Drama::new(25, "holy-day"));
    }
}

pub(crate) fn pilgrimages(world: &mut World) {
    let mut sent = 0;
    let pairs: Vec<(u32, u32)> = world
        .realm
        .faith
        .of
        .iter()
        .filter_map(|(sid, rid)| {
            let religion = world.realm.faith.religions.iter().find(|r| r.id == *rid)?;
            (religion.origin != *sid).then_some((*sid, religion.origin))
        })
        .collect();
    for (from, to) in pairs {
        if sent >= PILGRIMAGES_PER_YEAR {
            break;
        }
        let (Some(a), Some(b)) = (world.settlement(from), world.settlement(to)) else {
            continue;
        };
        if chebyshev(a.center, b.center) > PILGRIM_RANGE || members_of(world, from).len() < 6 {
            continue;
        }
        let people = (2 + members_of(world, from).len() / 15).min(6) as u8;
        if !crate::commerce::depart(world, crate::commerce::JourneyKind::Pilgrims, from, to, people, 0) {
            continue;
        }
        sent += 1;
        let deity = religion_of(world, from).map_or("their gods", |r| r.kind.deity());
        let center = world.settlement(from).map_or((0, 0), |s| s.center);
        let text = format!("{people} pilgrims set out from {} for the holy place of {deity} at {}", place(world, from), place(world, to));
        world.log_drama(EventKind::Pilgrimage, text, Vec::new(), center, Drama::new(30, "pilgrims"));
    }
}

pub(crate) fn pilgrims_arrived(world: &mut World, from: u32, to: u32) {
    if world.settlement(from).is_none() || world.settlement(to).is_none() {
        return;
    }
    adjust_relation(world, from, to, 4);
    shift_faith(world, from, 2);
    shift_faith(world, to, 2);
}

pub(crate) fn carried(world: &mut World, from: u32, to: u32, carrier: Carrier) {
    if from == to {
        return;
    }
    let Some(&source) = world.realm.faith.of.get(&from) else {
        return;
    };
    if world.settlement(to).is_none() {
        return;
    }
    let tick = world.tick;
    match world.realm.faith.of.get(&to).copied() {
        None => {
            let chance = match carrier {
                Carrier::Caravan => 0.25,
                Carrier::Migrant => 0.15,
                Carrier::Pilgrims => 0.0,
            };
            if roll(world, SPREAD_SALT, u64::from(to), tick) >= chance {
                return;
            }
            world.realm.faith.of.insert(to, source);
            shift_faith(world, to, 3);
            let deity = religion_of(world, to).map_or("a foreign god", |r| r.kind.deity());
            let who = match carrier {
                Carrier::Caravan => "Traders",
                _ => "Newcomers",
            };
            let text = format!("{who} from {} brought {deity} to {}", place(world, from), place(world, to));
            let center = world.settlement(to).map_or((0, 0), |s| s.center);
            for member in members_of(world, to) {
                world.citizens[member].remember(tick, MemoryKind::Faith, format!("Heard of {deity}"));
            }
            world.log_drama(EventKind::FaithSpread, text, Vec::new(), center, Drama::new(40, "faith"));
        }
        Some(current) if current == source => shift_faith(world, to, 1),
        Some(current) => {
            if carrier == Carrier::Pilgrims || roll(world, SCHISM_SALT, u64::from(to), tick) >= 0.12 {
                return;
            }
            schism(world, to, current, source, from);
        }
    }
}

fn schism(world: &mut World, settlement: u32, current: u32, foreign: u32, from: u32) {
    let (Some(old), Some(new)) = (
        world.realm.faith.religions.iter().find(|r| r.id == current).cloned(),
        world.realm.faith.religions.iter().find(|r| r.id == foreign).cloned(),
    ) else {
        return;
    };
    let place_name = place(world, settlement);
    let center = world.settlement(settlement).map_or((0, 0), |s| s.center);
    let tick = world.tick;
    let text = if world.realm.faith.religions.len() >= RELIGION_CAP {
        world.realm.faith.of.insert(settlement, foreign);
        format!("When traders from {} brought {} to {place_name}, its faithful abandoned {}", place(world, from), new.kind.deity(), old.kind.deity())
    } else {
        let id = world.realm.faith.next_id + 1;
        world.realm.faith.next_id = id;
        let name = unique_name(world, format!("the Reformed {}", old.kind.base_name()), &place_name);
        let holy_day = crate::lore::pick(world, FAITH_SALT, u64::from(id), 2, days_per_year(world) as usize) as u64;
        let leader = world.settlement(settlement).and_then(|s| s.leader);
        let (founder, founder_name) =
            leader.and_then(|l| world.citizen_index(l)).map_or((0, String::new()), |i| (world.citizens[i].id, world.citizens[i].name.clone()));
        world.realm.faith.religions.push(Religion {
            id,
            name: name.clone(),
            kind: old.kind,
            origin: settlement,
            origin_name: place_name.clone(),
            site: center,
            founded: tick,
            founder,
            founder_name,
            parent: Some(current),
            tenets: vec![format!("{} walks beside {}", capital(new.kind.deity()), old.kind.deity())],
            holy_day,
        });
        world.realm.faith.of.insert(settlement, id);
        format!(
            "When traders from {} brought {} to {place_name}, its faithful split from {}: {name} was born",
            place(world, from),
            new.kind.deity(),
            old.name
        )
    };
    adjust_relation(world, settlement, from, -5);
    crate::diplomacy::grieve(world, settlement, from, 8);
    world.log_drama(EventKind::FaithSchism, text.clone(), Vec::new(), center, Drama::new(65, "schism"));
    chronicle::record(world, format!("Schism of faith in {place_name}"), text);
}

fn capital(text: &str) -> String {
    crate::wonders::capitalised(text)
}

fn interpreter(world: &World, settlement: u32) -> Option<usize> {
    let members = members_of(world, settlement);
    members
        .iter()
        .copied()
        .find(|&m| world.citizens[m].occupation == Occupation::Priest)
        .or_else(|| world.settlement(settlement).and_then(|s| s.leader).and_then(|l| world.citizen_index(l)))
}

pub(crate) fn omen(world: &mut World, power: Power, position: (u16, u16), everywhere: bool) -> Option<(String, bool)> {
    let mut affected: Vec<(i32, u32)> = world
        .settlements
        .iter()
        .map(|s| (chebyshev(s.center, position), s.id))
        .filter(|(distance, _)| everywhere || *distance <= OMEN_RADIUS)
        .collect();
    affected.sort();
    let tick = world.tick;
    let year = year_of(world, tick);
    let mut reading: Option<(String, bool)> = None;
    for &(_, sid) in &affected {
        let place_name = place(world, sid);
        let Some(religion) = religion_of(world, sid).cloned() else {
            if power.sky_sign() {
                world.realm.faith.sky_signs.insert(sid, tick);
            }
            if reading.is_none() {
                reading = Some((format!("The people of {place_name} watched {} and spoke of it for years", power.seen()), false));
            }
            continue;
        };
        let (delta, how) = power.reading(religion.kind);
        shift_faith(world, sid, delta);
        if power.scripture() {
            if let Some(stored) = world.realm.faith.religions.iter_mut().find(|r| r.id == religion.id) {
                if stored.tenets.len() < TENET_CAP {
                    stored.tenets.push(format!("In Year {year} came {}, {how} {}", power.seen(), religion.kind.deity()));
                }
            }
        }
        if reading.is_none() {
            let who = interpreter(world, sid).map_or_else(|| format!("The elders of {place_name}"), |i| {
                if world.citizens[i].occupation == Occupation::Priest {
                    format!("{} the priest of {place_name}", world.citizens[i].name)
                } else {
                    format!("{} of {place_name}", world.citizens[i].name)
                }
            });
            let scripture = if power.scripture() { "; it is scripture now" } else { "" };
            reading = Some((format!("{who} read {} as {how} {}{scripture}", power.seen(), religion.kind.deity()), true));
        }
    }
    reading
}

pub(crate) fn guide_omen(world: &mut World, power: Power, position: (u16, u16), everywhere: bool) {
    let Some((text, _)) = omen(world, power, position, everywhere) else {
        return;
    };
    let drama = if power == Power::Meteor { 55 } else { 45 };
    world.log_drama(EventKind::Omen, text, Vec::new(), position, Drama::new(drama, "omen"));
}

pub(crate) fn assign_priests(world: &mut World) {
    let followed: Vec<u32> = world.realm.faith.of.keys().copied().collect();
    for sid in followed {
        let Some(settlement) = world.settlement(sid) else {
            continue;
        };
        let leader = settlement.leader;
        let members = members_of(world, sid);
        let wanted = 1 + usize::from(members.len() >= 30);
        let have = members.iter().filter(|&&m| world.citizens[m].occupation == Occupation::Priest).count();
        let mut candidates: Vec<usize> = members.into_iter().filter(|&m| free_worker(world, m, sid, leader)).collect();
        candidates.sort_by(|&a, &b| {
            let (ca, cb) = (&world.citizens[a], &world.citizens[b]);
            cb.personality.sociability.total_cmp(&ca.personality.sociability).then(ca.id.cmp(&cb.id))
        });
        for pick in candidates.into_iter().take(wanted.saturating_sub(have)) {
            world.citizens[pick].occupation = Occupation::Priest;
        }
    }
}

pub(crate) fn culture_line(world: &World, settlement: u32) -> Option<String> {
    let religion = religion_of(world, settlement)?;
    let temple = if has_temple(world, settlement) { ", at a temple of their own" } else { "" };
    let sect = if religion.parent.is_some() { format!(" ({})", religion.name) } else { String::new() };
    Some(format!("They pray to {}{sect}{temple}.", religion.kind.deity()))
}

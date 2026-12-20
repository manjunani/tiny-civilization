use std::collections::{BTreeMap, VecDeque};

use serde::{Deserialize, Serialize};

use crate::agent::Item;
use crate::chronicle;
use crate::citizen::{ADULT_AGE, ELDER_AGE, MemoryKind, Occupation, SkillKind, chebyshev};
use crate::decide::SEARCH_LONG;
use crate::directive;
use crate::events::EventKind;
use crate::genome::{MUTATION_SIGMA, PolicyWeights};
use crate::shocks;
use crate::society::{self, Culture, CultureView, FactionCounts};
use crate::tech::{self, Knowledge, Pool, Tech, TechProgress};
use crate::terrain::TileKind;
use crate::world::World;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum BuildingKind {
    House,
    Storehouse,
    Generator,
    Tower,
    Machine,
    Wonder,
    Temple,
    Market,
    Institution,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Rule {
    ShareFood,
    Expand,
    Ration,
    Quarantine,
}

impl Rule {
    fn label(self) -> &'static str {
        match self {
            Rule::ShareFood => "share food",
            Rule::Expand => "expand",
            Rule::Ration => "ration food",
            Rule::Quarantine => "quarantine",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Building {
    pub id: u32,
    pub kind: BuildingKind,
    pub x: u16,
    pub y: u16,
    pub settlement: Option<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RelationView {
    pub id: u32,
    pub value: i8,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SettlementView {
    pub id: u32,
    pub name: String,
    pub leader: Option<u32>,
    pub rule: Option<Rule>,
    pub population: u32,
    pub food: u32,
    pub wood: u32,
    pub stone: u32,
    pub x: u16,
    pub y: u16,
    pub awareness: u8,
    pub factions: FactionCounts,
    pub culture: CultureView,
    pub relations: Vec<RelationView>,
    pub policy: PolicyWeights,
    pub records: u32,
    pub library: Vec<Tech>,
    pub parent: Option<u32>,
    pub known: Vec<Tech>,
    pub progress: Vec<TechProgress>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub energy: Option<crate::cosmos::SettlementEnergy>,
    #[serde(default)]
    pub faith: i8,
    #[serde(default)]
    pub founded_year: u64,
    #[serde(default)]
    pub peak_population: u32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub exonyms: Vec<crate::language::Exonym>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub guilds: Vec<crate::houses::GuildView>,
    #[serde(default)]
    pub translators: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub religion: Option<u32>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub temple: bool,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub priests: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub currency: Option<crate::commerce::Currency>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub market: bool,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub trade_volume: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prices: Option<crate::commerce::Prices>,
    #[serde(default, skip_serializing_if = "is_zero_u8")]
    pub wealth_spread: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub richest: Option<u32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub crafts: Vec<crate::crafts::CraftView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub defences: Vec<crate::disasters::Defence>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub nomadic: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub camp: Option<[u16; 2]>,
    #[serde(default, skip_serializing_if = "is_zero_u8")]
    pub people: u8,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub sick: u32,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub quarantine: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub league: Option<u32>,
}

fn is_zero(value: &u32) -> bool {
    *value == 0
}

fn is_zero_u8(value: &u8) -> bool {
    *value == 0
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ProjectKind {
    Generator,
    Tower,
    Machine,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Project {
    pub kind: ProjectKind,
    pub site: (u16, u16),
    pub progress: f32,
}

#[derive(Clone, Debug)]
pub(crate) struct Settlement {
    pub id: u32,
    pub name: String,
    pub center: (u16, u16),
    pub leader: Option<u32>,
    pub rule: Option<Rule>,
    pub food: u32,
    pub wood: u32,
    pub stone: u32,
    pub storehouse: u32,
    pub low_food_days: u32,
    pub empty_days: u32,
    pub famine_season: Option<u64>,
    pub records: u32,
    pub library_techs: Vec<Tech>,
    pub recording: f32,
    pub skill_ceiling: [f32; 10],
    pub weights: PolicyWeights,
    pub awareness: f32,
    pub culture: Culture,
    pub relations: BTreeMap<u32, i8>,
    pub recent_leaders: VecDeque<u32>,
    pub split_days: u32,
    pub parent: Option<u32>,
    pub deaths_recent: f32,
    pub winters_without_houses: u32,
    pub project: Option<Project>,
    pub generator_powered: bool,
    pub settler_cooldown: u64,
    pub festival_until: u64,
    pub last_raid_tick: Option<u64>,
    pub knowledge: Knowledge,
    pub faith: i16,
    pub last_trades: BTreeMap<u32, u64>,
    pub peak_population: u32,
    pub founded: u64,
    pub dilemma_season: Option<u64>,
    pub taboo_tested: Option<u64>,
    pub taboo_doubt: u8,
}

impl Settlement {
    pub fn policy(&self) -> PolicyWeights {
        crate::culture::biased(self.weights, &self.culture)
    }

    pub fn relation(&self, other: u32) -> i8 {
        self.relations.get(&other).copied().unwrap_or(0)
    }

    pub fn has_library(&self) -> bool {
        self.records > 0 || !self.library_techs.is_empty()
    }
}

pub(crate) fn set_relation(world: &mut World, a: u32, b: u32, value: i32) {
    let value = value.clamp(-100, 100) as i8;
    if let Some(index) = world.settlement_index(a) {
        world.settlements[index].relations.insert(b, value);
    }
    if let Some(index) = world.settlement_index(b) {
        world.settlements[index].relations.insert(a, value);
    }
}

pub(crate) fn adjust_relation(world: &mut World, a: u32, b: u32, delta: i32) {
    if a == b {
        return;
    }
    let current = world.settlement(a).map_or(0, |s| i32::from(s.relation(b)));
    set_relation(world, a, b, current + delta);
}

const NAME_STARTS: [&str; 20] = [
    "Ash", "Brin", "Cold", "Elm", "Fen", "Gold", "Hollow", "Iron", "Lark", "Mill", "Oak", "Pine", "Red", "Stone", "Thorn",
    "Wil", "Amber", "Clay", "Dun", "Rowan",
];
const NAME_ENDS: [&str; 12] = [
    "ford", "dle", "brook", "stead", "wick", "ton", "field", "haven", "moor", "dale", "mere", "by",
];

pub(crate) fn settlement_name(world: &mut World) -> String {
    for _ in 0..12 {
        let start = NAME_STARTS[world.rng.below(NAME_STARTS.len() as u32) as usize];
        let end = NAME_ENDS[world.rng.below(NAME_ENDS.len() as u32) as usize];
        let name = format!("{start}{end}");
        if !world.used_settlement_names.contains(&name) {
            world.used_settlement_names.push(name.clone());
            return name;
        }
    }
    let name = format!("New Hope {}", world.next_settlement_id);
    world.used_settlement_names.push(name.clone());
    name
}

pub(crate) fn house_residents(world: &World) -> BTreeMap<u32, u32> {
    let mut residents = BTreeMap::new();
    for citizen in &world.citizens {
        if !citizen.alive {
            continue;
        }
        if let Some(home) = citizen.home {
            *residents.entry(home).or_insert(0) += 1;
            if citizen.pregnant_until.is_some() {
                *residents.entry(home).or_insert(0) += 1;
            }
        }
    }
    residents
}

pub(crate) fn run(world: &mut World) {
    let hour = world.tick % 24;
    if hour == 1 {
        let seasonal = std::mem::take(&mut world.election_due);
        found_settlements(world);
        join_loose_houses(world);
        sync_membership(world);
        assign_housing(world);
        spoil_food(world);
        remove_empty(world);
        let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
        for id in ids {
            let leader_valid = world
                .settlement(id)
                .and_then(|s| s.leader)
                .and_then(|leader| world.citizen_index(leader))
                .is_some_and(|index| world.citizens[index].alive && world.citizens[index].settlement == Some(id));
            if !leader_valid || seasonal {
                elect_leader(world, id, seasonal);
            }
        }
    }
}

fn found_settlements(world: &mut World) {
    let spacing = reach(world).spacing;
    let mut failed_sites: Vec<u32> = Vec::new();
    loop {
        let residents = house_residents(world);
        let unassigned: Vec<(u32, (u16, u16))> = world
            .buildings
            .iter()
            .filter(|b| b.kind == BuildingKind::House && b.settlement.is_none())
            .filter(|b| residents.get(&b.id).copied().unwrap_or(0) > 0)
            .map(|b| (b.id, (b.x, b.y)))
            .collect();
        let mut chosen: Option<Vec<(u32, (u16, u16))>> = None;
        for &(id, position) in &unassigned {
            if failed_sites.contains(&id) {
                continue;
            }
            if world.settlements.iter().any(|s| chebyshev(s.center, position) <= spacing) {
                continue;
            }
            let cluster: Vec<(u32, (u16, u16))> =
                unassigned.iter().copied().filter(|(_, other)| chebyshev(*other, position) <= 6).collect();
            if cluster.len() >= 3 {
                chosen = Some(cluster);
                break;
            }
        }
        let Some(cluster) = chosen else {
            break;
        };
        if !found(world, &cluster) {
            failed_sites.extend(cluster.iter().map(|(id, _)| *id));
        }
    }
}

pub(crate) fn free_site_near(world: &World, center: (u16, u16), radius: i32) -> Option<(u16, u16)> {
    let mut pathfinder = crate::pathfind::Pathfinder::default();
    let grid = &world.grid;
    let start = if grid.walkable(i32::from(center.0), i32::from(center.1)) {
        center
    } else {
        world.nearest_walkable(center)?
    };
    pathfinder
        .search(grid, start, 400, |idx| {
            let position = grid.xy(idx);
            world.building_at[idx] == 0
                && !matches!(grid.tiles[idx].kind, TileKind::Farm | TileKind::Shallows)
                && chebyshev(position, center) <= radius
        })
        .map(|(idx, _)| grid.xy(idx))
}

pub(crate) fn found(world: &mut World, cluster: &[(u32, (u16, u16))]) -> bool {
    let count = cluster.len() as u32;
    let sum_x: u32 = cluster.iter().map(|(_, p)| u32::from(p.0)).sum();
    let sum_y: u32 = cluster.iter().map(|(_, p)| u32::from(p.1)).sum();
    let center = ((sum_x / count) as u16, (sum_y / count) as u16);
    let Some(store_site) = free_site_near(world, center, 6) else {
        return false;
    };
    let id = world.next_settlement_id;
    world.next_settlement_id += 1;
    let name = settlement_name(world);
    let storehouse = world.place_building(BuildingKind::Storehouse, store_site, Some(id));
    let house_ids: Vec<u32> = cluster.iter().map(|(hid, _)| *hid).collect();
    let mut origins: BTreeMap<u32, (u32, bool)> = BTreeMap::new();
    let mut founder_weights: Vec<PolicyWeights> = Vec::new();
    let mut founder_indices: Vec<usize> = Vec::new();
    for (index, citizen) in world.citizens.iter().enumerate() {
        if citizen.alive && citizen.home.is_some_and(|home| house_ids.contains(&home)) {
            founder_indices.push(index);
            founder_weights.push(citizen.gene_weights);
            if let Some((origin, schism)) = citizen.origin {
                let entry = origins.entry(origin).or_insert((0, schism));
                entry.0 += 1;
                entry.1 |= schism;
            }
        }
    }
    let parent = origins
        .iter()
        .filter(|(origin, _)| world.settlement(**origin).is_some())
        .max_by_key(|(origin, (count, _))| (*count, std::cmp::Reverse(**origin)))
        .map(|(origin, (_, schism))| (*origin, *schism));
    let mut rng = world.rng.clone();
    let (weights, mut culture) = match parent.and_then(|(origin, _)| world.settlement(origin)) {
        Some(mother) => (mother.weights.mutated(&mut rng, MUTATION_SIGMA), mother.culture.drifted(&mut rng)),
        None => (PolicyWeights::average(&founder_weights), Culture::new(&mut rng)),
    };
    world.rng = rng;
    if parent.is_some() {
        crate::culture::mutate_daughter(&mut culture, world.config.seed, id, world.tick);
    } else {
        crate::culture::seed_new(&mut culture, world.config.seed, id, world.tick);
    }
    let origin_ids: Vec<u32> = origins.keys().copied().collect();
    let (name, weights) = match crate::disasters::refound(world, &origin_ids) {
        Some((refounded, old_culture, old_weights)) => {
            culture = old_culture;
            (refounded, old_weights)
        }
        _ => (crate::language::local_place_name(world, &name, &culture.dialect), weights),
    };
    crate::herds::cradle_culture(world, &founder_indices, &mut culture, id);
    let others: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    let mut relations = BTreeMap::new();
    for other in others {
        let value = match parent {
            Some((origin, schism)) if origin == other => {
                if schism {
                    -25
                } else {
                    20
                }
            }
            _ => 0,
        };
        relations.insert(other, value);
    }
    let ceiling = [100.0; 10];
    let knowledge = tech::founding_knowledge(world, &founder_indices, parent.is_some());
    world.settlements.push(Settlement {
        id,
        name: name.clone(),
        center,
        leader: None,
        rule: None,
        food: 0,
        wood: 0,
        stone: 0,
        storehouse,
        low_food_days: 0,
        empty_days: 0,
        famine_season: None,
        records: 0,
        library_techs: Vec::new(),
        recording: 0.0,
        skill_ceiling: ceiling,
        weights,
        awareness: 0.0,
        culture,
        relations: relations.clone(),
        recent_leaders: VecDeque::new(),
        split_days: 0,
        parent: parent.map(|(origin, _)| origin),
        deaths_recent: 0.0,
        winters_without_houses: 0,
        project: None,
        generator_powered: false,
        settler_cooldown: world.tick + u64::from(world.config.ticks_per_year) * 3,
        festival_until: 0,
        last_raid_tick: None,
        knowledge,
        faith: 0,
        last_trades: BTreeMap::new(),
        peak_population: 0,
        founded: world.tick,
        dilemma_season: None,
        taboo_tested: None,
        taboo_doubt: 0,
    });
    for (other, value) in relations {
        if let Some(index) = world.settlement_index(other) {
            world.settlements[index].relations.insert(id, value);
        }
    }
    for building in world.buildings.iter_mut() {
        if house_ids.contains(&building.id) {
            building.settlement = Some(id);
        }
    }
    let tick = world.tick;
    let mut founders = Vec::new();
    for citizen in world.citizens.iter_mut() {
        if !citizen.alive {
            continue;
        }
        let lives_here = citizen.home.is_some_and(|home| house_ids.contains(&home));
        let wandering_near = citizen.home.is_none()
            && citizen.settlement.is_none()
            && citizen.settler_target.is_none()
            && citizen.exiled_until.is_none_or(|until| until <= tick)
            && chebyshev(citizen.position(), center) <= 8;
        if lives_here || wandering_near {
            citizen.settlement = Some(id);
            citizen.remember(tick, MemoryKind::Settled, format!("Became a founder of {name}"));
            founders.push(citizen.id);
        }
    }
    let text = format!("{} was founded by {}", name, crate::text::count(cluster.len() as u64, "household", "households"));
    founders.truncate(12);
    world.log(EventKind::SettlementFounded, text.clone(), founders, center);
    let title = match parent.and_then(|(origin, _)| world.settlement(origin)) {
        Some(mother) => format!("{} founded from {}", name, mother.name),
        None => format!("{name} founded"),
    };
    chronicle::record(world, title, text);
    chronicle::on_settlement_founded(world);
    elect_leader(world, id, false);
    true
}

fn join_loose_houses(world: &mut World) {
    let centers: Vec<(u32, (u16, u16))> = world.settlements.iter().map(|s| (s.id, s.center)).collect();
    let mut joined: Vec<(u32, u32)> = Vec::new();
    for building in world.buildings.iter_mut() {
        if building.kind != BuildingKind::House || building.settlement.is_some() {
            continue;
        }
        if let Some((sid, _)) = centers.iter().find(|(_, c)| chebyshev(*c, (building.x, building.y)) <= 9) {
            building.settlement = Some(*sid);
            joined.push((building.id, *sid));
        }
    }
    let tick = world.tick;
    for citizen in world.citizens.iter_mut() {
        if let Some(home) = citizen.home {
            if let Some((_, sid)) = joined.iter().find(|(hid, _)| *hid == home) {
                if citizen.exiled_from_settlement(*sid, tick) {
                    citizen.home = None;
                } else {
                    citizen.settlement = Some(*sid);
                }
            }
        }
    }
}

fn sync_membership(world: &mut World) {
    let tick = world.tick;
    let homes: BTreeMap<u32, Option<u32>> = world
        .buildings
        .iter()
        .filter(|b| b.kind == BuildingKind::House)
        .map(|b| (b.id, b.settlement))
        .collect();
    for citizen in world.citizens.iter_mut() {
        if !citizen.alive {
            continue;
        }
        if let Some(home) = citizen.home {
            match homes.get(&home) {
                Some(Some(sid)) if citizen.exiled_from_settlement(*sid, tick) => citizen.home = None,
                Some(Some(sid)) => citizen.settlement = Some(*sid),
                Some(None) => {}
                None => citizen.home = None,
            }
        }
    }
    let valid: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for citizen in world.citizens.iter_mut() {
        if citizen.settlement.is_some_and(|sid| !valid.contains(&sid)) {
            citizen.settlement = None;
        }
    }
}

pub(crate) fn food_capacity(world: &World, settlement: u32, members: u32) -> u32 {
    let base = 40 + 12 * members;
    let pottery = if settlement_knows(world, settlement, Tech::Pottery) { base * 3 / 2 } else { base };
    if crate::wonders::has(world, settlement, crate::wonders::WonderKind::GreatGranary) { pottery * 3 / 2 } else { pottery }
}

pub(crate) fn settlement_knows(world: &World, settlement: u32, tech: Tech) -> bool {
    world.settlement(settlement).is_some_and(|s| s.knowledge.known.has(tech))
}

fn relieve_crowding(world: &mut World) {
    let residents = house_residents(world);
    let tick = world.tick;
    for (&house, &count) in &residents {
        if count <= 4 {
            continue;
        }
        let mut excess = count - 4;
        let occupants: Vec<usize> = (0..world.citizens.len())
            .rev()
            .filter(|&i| world.citizens[i].alive && world.citizens[i].home == Some(house))
            .collect();
        for &i in &occupants {
            if excess == 0 {
                break;
            }
            let c = &world.citizens[i];
            let family = occupants.iter().any(|&j| {
                let o = &world.citizens[j];
                j != i && (Some(o.id) == c.partner || o.parents.contains(&c.id) || c.parents.contains(&o.id))
            });
            if !family && c.is_adult(world.config.ticks_per_year) {
                let citizen = &mut world.citizens[i];
                citizen.home = None;
                citizen.remember(tick, MemoryKind::Moved, "Moved out of a crowded house".to_string());
                excess -= 1;
            }
        }
    }
}

pub(crate) fn assign_housing(world: &mut World) {
    relieve_crowding(world);
    let mut residents = house_residents(world);
    let houses: Vec<(u32, (u16, u16), Option<u32>)> = world
        .buildings
        .iter()
        .filter(|b| b.kind == BuildingKind::House)
        .map(|b| (b.id, (b.x, b.y), b.settlement))
        .collect();
    let tick = world.tick;
    for index in 0..world.citizens.len() {
        let citizen = &world.citizens[index];
        if !citizen.alive || citizen.home.is_some() || citizen.settler_target.is_some() {
            continue;
        }
        if citizen.goal == crate::citizen::Goal::Migrate && !citizen.path.is_empty() {
            continue;
        }
        let has_room = |residents: &BTreeMap<u32, u32>, id: u32| residents.get(&id).copied().unwrap_or(0) < 4;
        let mut choice: Option<u32> = None;
        let mut family: Vec<u32> = citizen.parents.clone();
        if let Some(partner) = citizen.partner {
            family.insert(0, partner);
        }
        for member in family {
            if let Some(member_index) = world.citizen_index(member) {
                let member = &world.citizens[member_index];
                if member.alive {
                    if let Some(home) = member.home {
                        if has_room(&residents, home) {
                            choice = Some(home);
                            break;
                        }
                    }
                }
            }
        }
        let position = citizen.position();
        if choice.is_none() {
            let mut best: Option<(i32, u32)> = None;
            for (id, house_position, settlement) in &houses {
                if !has_room(&residents, *id) {
                    continue;
                }
                if settlement.is_some_and(|sid| citizen.exiled_from_settlement(sid, tick)) {
                    continue;
                }
                let distance = chebyshev(position, *house_position);
                let fits = match citizen.settlement {
                    Some(sid) => *settlement == Some(sid) || distance <= 10,
                    None => distance <= 10,
                };
                if fits && best.is_none_or(|(d, _)| distance < d) {
                    best = Some((distance, *id));
                }
            }
            choice = best.map(|(_, id)| id);
        }
        if let Some(home) = choice {
            *residents.entry(home).or_insert(0) += 1;
            let settlement = houses.iter().find(|(id, _, _)| *id == home).and_then(|(_, _, s)| *s);
            let citizen = &mut world.citizens[index];
            citizen.home = Some(home);
            if settlement.is_some() {
                citizen.settlement = settlement;
            }
            citizen.remember(tick, MemoryKind::Moved, "Moved into a house".to_string());
        }
    }
}

fn spoil_food(world: &mut World) {
    let capacities: Vec<u32> = world
        .settlements
        .iter()
        .map(|s| food_capacity(world, s.id, population_of(world, s.id)))
        .collect();
    let granaries: Vec<bool> = world
        .settlements
        .iter()
        .map(|s| crate::wonders::has(world, s.id, crate::wonders::WonderKind::GreatGranary))
        .collect();
    for ((settlement, capacity), granary) in world.settlements.iter_mut().zip(capacities).zip(granaries) {
        let rate = if settlement.knowledge.known.has(Tech::Pottery) { 6 } else { 20 } / if granary { 2 } else { 1 };
        if settlement.food > capacity {
            settlement.food = capacity + (settlement.food - capacity) * 3 / 4;
        }
        let goods_capacity = 150 + capacity;
        if settlement.wood > goods_capacity {
            settlement.wood = goods_capacity + (settlement.wood - goods_capacity) * 3 / 4;
        }
        if settlement.stone > goods_capacity {
            settlement.stone = goods_capacity + (settlement.stone - goods_capacity) * 3 / 4;
        }
        if settlement.food > 0 {
            let loss = (settlement.food * rate).div_ceil(1000);
            settlement.food = settlement.food.saturating_sub(loss);
        }
    }
}

fn remove_empty(world: &mut World) {
    let mut abandoned = Vec::new();
    for index in 0..world.settlements.len() {
        let id = world.settlements[index].id;
        let members = world.citizens.iter().filter(|c| c.alive && c.settlement == Some(id)).count();
        let settlement = &mut world.settlements[index];
        if members == 0 {
            settlement.empty_days += 1;
        } else {
            settlement.empty_days = 0;
        }
        if settlement.empty_days >= 7 {
            abandoned.push(id);
        }
    }
    for id in abandoned {
        let Some(index) = world.settlements.iter().position(|s| s.id == id) else {
            continue;
        };
        let settlement = world.settlements.remove(index);
        world.remove_building(settlement.storehouse);
        for building in world.buildings.iter_mut() {
            if building.settlement == Some(id) {
                building.settlement = None;
            }
        }
        for other in world.settlements.iter_mut() {
            other.relations.remove(&id);
            if other.parent == Some(id) {
                other.parent = None;
            }
        }
        let text = format!("{} was abandoned", settlement.name);
        world.log(EventKind::Migration, text.clone(), Vec::new(), settlement.center);
        chronicle::record(world, format!("{} fell", settlement.name), text);
        crate::lore::on_abandoned(world, &settlement);
        crate::realm::on_abandoned(world, id);
        crate::saga::on_abandoned(world, id);
    }
}

pub(crate) fn elect_leader(world: &mut World, id: u32, seasonal: bool) {
    let tpy = world.config.ticks_per_year;
    let members: Vec<usize> = (0..world.citizens.len())
        .filter(|&i| {
            let c = &world.citizens[i];
            c.alive && c.settlement == Some(id) && c.is_adult(tpy)
        })
        .collect();
    let Some(settlement_index) = world.settlement_index(id) else {
        return;
    };
    if members.is_empty() {
        world.settlements[settlement_index].leader = None;
        return;
    }
    let recent: Vec<u32> = world.settlements[settlement_index].recent_leaders.iter().rev().take(2).copied().collect();
    let mut best: Option<(f32, usize)> = None;
    let mut second: Option<(f32, usize)> = None;
    for &candidate in &members {
        let candidate_id = world.citizens[candidate].id;
        if world.citizens[candidate].is_agent() && recent.contains(&candidate_id) {
            continue;
        }
        let mut affinity_sum = 0.0;
        for &voter in &members {
            if voter != candidate {
                affinity_sum += f32::from(world.citizens[voter].affinity(candidate_id));
            }
        }
        let average = if members.len() > 1 { affinity_sum / (members.len() - 1) as f32 } else { 0.0 };
        let c = &world.citizens[candidate];
        let score = c.skills.get(SkillKind::Leadership) + c.personality.ambition * 20.0 + average * 0.5;
        if best.is_none_or(|(s, _)| score > s) {
            second = best;
            best = Some((score, candidate));
        } else if second.is_none_or(|(s, _)| score > s) {
            second = Some((score, candidate));
        }
    }
    let Some((best_score, winner)) = best else {
        world.settlements[settlement_index].leader = None;
        return;
    };
    let runner_up = second.filter(|(score, _)| *score >= best_score * 0.85).map(|(_, index)| world.citizens[index].id);
    let winner_id = world.citizens[winner].id;
    let previous = world.settlements[settlement_index].leader;
    if seasonal || previous.is_none() {
        let recent = &mut world.settlements[settlement_index].recent_leaders;
        recent.push_back(winner_id);
        while recent.len() > 3 {
            recent.pop_front();
        }
    }
    if previous != Some(winner_id) {
        if let Some(old) = previous.and_then(|old| world.citizen_index(old)) {
            if world.citizens[old].occupation == Occupation::Leader {
                world.citizens[old].occupation = Occupation::Gatherer;
            }
        }
        world.settlements[settlement_index].leader = Some(winner_id);
        let tick = world.tick;
        let name = world.settlements[settlement_index].name.clone();
        let citizen = &mut world.citizens[winner];
        citizen.occupation = Occupation::Leader;
        citizen.remember(tick, MemoryKind::Led, format!("Chosen to lead {name}"));
        let text = format!("{} was chosen to lead {}", citizen.name, name);
        let position = citizen.position();
        world.log(EventKind::LeaderChosen, text, vec![winner_id], position);
        society::on_new_leader(world, id, winner_id);
        crate::rivalry::on_new_leader(world, id, winner_id, previous, runner_up);
    }
    choose_rule(world, id);
}

pub(crate) fn choose_rule(world: &mut World, id: u32) {
    let Some(index) = world.settlement_index(id) else {
        return;
    };
    let members: Vec<usize> = (0..world.citizens.len())
        .filter(|&i| world.citizens[i].alive && world.citizens[i].settlement == Some(id))
        .collect();
    if members.is_empty() {
        return;
    }
    let inventory_food: u32 = members.iter().map(|&i| u32::from(world.citizens[i].inventory.food)).sum();
    let food_per_head = (world.settlements[index].food + inventory_food) as f32 / members.len() as f32;
    let homeless = members.iter().filter(|&&i| world.citizens[i].home.is_none()).count();
    let capacity = world.buildings.iter().filter(|b| b.kind == BuildingKind::House && b.settlement == Some(id)).count() * 4;
    let leader = world.settlements[index].leader.and_then(|l| world.citizen_index(l));
    let generosity = leader.map_or(0.5, |l| world.citizens[l].personality.generosity);
    let infected = shocks::plague_active(world)
        && members.iter().any(|&i| world.citizens[i].infected(world.tick));
    let mut rule = if infected {
        Rule::Quarantine
    } else if food_per_head < 4.0 {
        Rule::Ration
    } else if homeless > 0 || capacity < members.len() + 2 {
        Rule::Expand
    } else {
        Rule::ShareFood
    };
    if rule == Rule::Expand && homeless == 0 && generosity > 0.7 {
        rule = Rule::ShareFood;
    }
    if rule == Rule::Expand && homeless == 0 && world.settlements[index].policy().share_vs_hoard > 0.7 {
        rule = Rule::ShareFood;
    }
    if world.settlements[index].rule != Some(rule) {
        world.settlements[index].rule = Some(rule);
        let name = world.settlements[index].name.clone();
        let center = world.settlements[index].center;
        let (leader_name, leader_id) = leader.map_or(("The elders".to_string(), Vec::new()), |l| {
            (world.citizens[l].name.clone(), vec![world.citizens[l].id])
        });
        let text = format!("{} set the rule in {}: {}", leader_name, name, rule.label());
        world.log(EventKind::RuleSet, text, leader_id, center);
    }
}

pub(crate) fn migration_and_trade(world: &mut World) {
    if world.tick % 24 != 2 {
        return;
    }
    watch_food(world);
    if std::mem::take(&mut world.trade_due) && world.settlements.iter().any(|s| s.knowledge.known.has(Tech::Trade)) {
        trade(world);
    }
}

fn watch_food(world: &mut World) {
    let season_index = world.tick / world.season_len();
    let days_per_season = world.days_per_season();
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        let members: Vec<usize> = (0..world.citizens.len())
            .filter(|&i| world.citizens[i].alive && world.citizens[i].settlement == Some(id))
            .collect();
        if members.is_empty() {
            continue;
        }
        let inventory_food: u32 = members.iter().map(|&i| u32::from(world.citizens[i].inventory.food)).sum();
        let hunger: f32 = members.iter().map(|&i| world.citizens[i].hunger).sum::<f32>() / members.len() as f32;
        let Some(index) = world.settlement_index(id) else {
            continue;
        };
        let food_per_head = (world.settlements[index].food + inventory_food) as f32 / members.len() as f32;
        let low = food_per_head < 4.0 && hunger > 45.0;
        let settlement = &mut world.settlements[index];
        if low {
            settlement.low_food_days += 1;
        } else {
            settlement.low_food_days = settlement.low_food_days.saturating_sub(1);
        }
        if settlement.low_food_days >= 2 && settlement.famine_season != Some(season_index) {
            settlement.famine_season = Some(season_index);
            let text = format!("Famine grips {}", settlement.name);
            let center = settlement.center;
            world.log(EventKind::Famine, text, Vec::new(), center);
            crate::culture::famine_dilemma(world, id, season_index);
        }
        crate::culture::test_taboo(world, id, season_index);
        if world.settlements[index].low_food_days >= days_per_season {
            world.settlements[index].low_food_days = 0;
            migrate(world, id);
        }
    }
    let wanderers: Vec<usize> = (0..world.citizens.len())
        .filter(|&i| world.citizens[i].alive && world.citizens[i].settlement.is_none())
        .collect();
    if wanderers.len() >= 5 {
        let hunger: f32 = wanderers.iter().map(|&i| world.citizens[i].hunger).sum::<f32>() / wanderers.len() as f32;
        if hunger > 70.0 && world.wanderer_famine_season != Some(season_index) {
            world.wanderer_famine_season = Some(season_index);
            let text = "Hunger spreads among the wanderers".to_string();
            world.log(EventKind::Famine, text, Vec::new(), world.map_center());
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Reach {
    pub settle: (i32, i32),
    pub schism: (i32, i32),
    pub migrate: (i32, i32),
    pub exile: (i32, i32),
    pub neighbour: i32,
    pub spacing: i32,
}

pub(crate) fn reach(world: &World) -> Reach {
    if world.is_earth() {
        Reach { settle: (6, 14), schism: (6, 14), migrate: (6, 20), exile: (6, 20), neighbour: 20, spacing: 9 }
    } else {
        Reach { settle: (16, 40), schism: (14, 40), migrate: (14, 50), exile: (12, 30), neighbour: 60, spacing: 12 }
    }
}

pub(crate) fn best_food_region(world: &World, from: (u16, u16), range: (i32, i32), avoid: i32) -> Option<(u16, u16)> {
    let (min_distance, max_distance) = range;
    let grid = &world.grid;
    let step = if max_distance <= 20 { 3 } else { 6 };
    let mut best: Option<(u32, (u16, u16))> = None;
    let mut y = 3u16;
    while y + 3 < grid.height {
        let mut x = 3u16;
        while x + 3 < grid.width {
            let distance = chebyshev((x, y), from);
            if distance >= min_distance
                && distance <= max_distance
                && grid.walkable(i32::from(x), i32::from(y))
                && world.reachable(from, (x, y))
                && world.settlements.iter().all(|s| chebyshev(s.center, (x, y)) > avoid)
            {
                let mut score = 0u32;
                for dy in -3i32..=3 {
                    for dx in -3i32..=3 {
                        let tile = grid.tile((i32::from(x) + dx) as u16, (i32::from(y) + dy) as u16);
                        score += u32::from(tile.food);
                    }
                }
                if best.is_none_or(|(s, _)| score > s) {
                    best = Some((score, (x, y)));
                }
            }
            x += step;
        }
        y += step;
    }
    best.map(|(_, position)| position)
}

pub(crate) fn settlement_score(world: &World, id: u32) -> f32 {
    let Some(settlement) = world.settlement(id) else {
        return f32::MIN;
    };
    let members = population_of(world, id).max(1) as f32;
    let carried: u32 = world
        .citizens
        .iter()
        .filter(|c| c.alive && c.settlement == Some(id))
        .map(|c| u32::from(c.inventory.food))
        .sum();
    let food_per_head = (settlement.food + carried) as f32 / members;
    let survival = 1.0 - settlement.deaths_recent / (members + settlement.deaths_recent).max(1.0);
    food_per_head.min(20.0) + survival * 10.0
}

fn better_settlement(world: &World, id: u32) -> Option<(u32, (u16, u16))> {
    let center = world.settlement(id)?.center;
    let neighbour = reach(world).neighbour;
    let own = settlement_score(world, id);
    let quarantined = |sid: u32| world.settlement(sid).is_some_and(|s| s.rule == Some(Rule::Quarantine));
    world
        .settlements
        .iter()
        .filter(|s| {
            s.id != id
                && chebyshev(s.center, center) <= neighbour
                && s.relation(id) >= -10
                && !quarantined(s.id)
                && world.reachable(center, s.center)
        })
        .map(|s| (settlement_score(world, s.id), s.id))
        .filter(|(score, _)| *score > own + 2.0)
        .max_by(|a, b| a.0.total_cmp(&b.0).then(b.1.cmp(&a.1)))
        .and_then(|(_, sid)| {
            let settlement = world.settlement(sid)?;
            let store = world.building(settlement.storehouse).map_or(settlement.center, |b| (b.x, b.y));
            Some((sid, store))
        })
}

fn migrate(world: &mut World, id: u32) {
    let Some(index) = world.settlement_index(id) else {
        return;
    };
    let tpy = world.config.ticks_per_year;
    let leader = world.settlements[index].leader;
    let center = world.settlements[index].center;
    let name = world.settlements[index].name.clone();
    let mut candidates: Vec<usize> = (0..world.citizens.len())
        .filter(|&i| {
            let c = &world.citizens[i];
            c.alive && c.settlement == Some(id) && c.is_adult(tpy) && Some(c.id) != leader && !c.is_agent()
        })
        .collect();
    if candidates.is_empty() {
        return;
    }
    let members = world.citizens.iter().filter(|c| c.alive && c.settlement == Some(id)).count();
    let count = (members / 3).max(1);
    candidates.sort_by(|&a, &b| {
        let ca = &world.citizens[a];
        let cb = &world.citizens[b];
        let affinity_a = leader.map_or(0, |l| ca.affinity(l));
        let affinity_b = leader.map_or(0, |l| cb.affinity(l));
        affinity_a
            .cmp(&affinity_b)
            .then(cb.weights.explore_vs_stay.total_cmp(&ca.weights.explore_vs_stay))
            .then(cb.personality.ambition.total_cmp(&ca.personality.ambition))
            .then(ca.id.cmp(&cb.id))
    });
    let destination = better_settlement(world, id);
    let Some(target) = destination.map(|(_, store)| store).or_else(|| best_food_region(world, center, reach(world).migrate, 0)) else {
        return;
    };
    let joining = destination.map(|(sid, _)| sid);
    let mut movers: Vec<usize> = Vec::new();
    for &leader_of_household in candidates.iter().take(count) {
        if movers.contains(&leader_of_household) {
            continue;
        }
        movers.push(leader_of_household);
        let mover = &world.citizens[leader_of_household];
        let home = mover.home;
        let partner = mover.partner;
        let mover_id = mover.id;
        for other in 0..world.citizens.len() {
            let c = &world.citizens[other];
            if !c.alive || movers.contains(&other) || c.is_agent() || Some(c.id) == leader {
                continue;
            }
            let is_partner = Some(c.id) == partner;
            let is_child = !c.is_adult(tpy) && (c.parents.contains(&mover_id) || (home.is_some() && c.home == home));
            if is_partner || is_child {
                movers.push(other);
            }
        }
    }
    let mut pathfinder = std::mem::take(&mut world.pathfinder);
    let tick = world.tick;
    let mut ids = Vec::new();
    for &mover in &movers {
        let start = world.citizens[mover].position();
        pathfinder.can_sail = world.can_sail(mover);
        let path = pathfinder.path_to(&world.grid, start, target, SEARCH_LONG);
        let citizen = &mut world.citizens[mover];
        citizen.home = None;
        citizen.settlement = None;
        citizen.origin = Some((id, false));
        if joining.is_none() {
            citizen.joined_settlement = None;
        }
        if citizen.occupation == Occupation::Leader {
            citizen.occupation = Occupation::Gatherer;
        }
        citizen.remember(tick, MemoryKind::Migrated, format!("Left {name} in search of food"));
        match path {
            Some(path) => {
                citizen.goal = crate::citizen::Goal::Migrate;
                citizen.target = Some(target);
                citizen.path = path;
            }
            None => {
                citizen.goal = crate::citizen::Goal::Idle;
                citizen.path.clear();
            }
        }
        ids.push(citizen.id);
    }
    world.pathfinder = pathfinder;
    let destination_name = joining.and_then(|sid| world.settlement(sid)).map(|s| s.name.clone());
    let text = match (movers.len(), destination_name) {
        (1, Some(other)) => format!("1 person left {name} for {other}"),
        (count, Some(other)) => format!("{count} people left {name} for {other}"),
        (1, None) => format!("1 person left {} in search of food", name),
        (count, None) => format!("{} people left {} in search of food", count, name),
    };
    ids.truncate(12);
    world.log(EventKind::Migration, text, ids, center);
}

fn trade(world: &mut World) {
    let count = world.settlements.len();
    for a in 0..count {
        for b in (a + 1)..count {
            let (first, second) = (&world.settlements[a].knowledge.known, &world.settlements[b].knowledge.known);
            if !first.has(Tech::Trade) && !second.has(Tech::Trade) {
                continue;
            }
            let lit = crate::wonders::has(world, world.settlements[a].id, crate::wonders::WonderKind::Lighthouse)
                || crate::wonders::has(world, world.settlements[b].id, crate::wonders::WonderKind::Lighthouse);
            let range = if first.has(Tech::Radio) && second.has(Tech::Radio) { i32::MAX } else if lit { 90 } else { 60 };
            if chebyshev(world.settlements[a].center, world.settlements[b].center) > range {
                continue;
            }
            let id_b = world.settlements[b].id;
            if world.settlements[a].relation(id_b) < -30 {
                continue;
            }
            if world.settlements[a].rule == Some(Rule::Quarantine) || world.settlements[b].rule == Some(Rule::Quarantine) {
                continue;
            }
            if crate::outbreak::closed(world, world.settlements[a].id) || crate::outbreak::closed(world, id_b) || crate::diplomacy::at_war(world, world.settlements[a].id, id_b) {
                continue;
            }
            for (giver, taker) in [(a, b), (b, a)] {
                if try_trade(world, giver, taker) {
                    break;
                }
            }
        }
    }
}

pub(crate) fn population_of(world: &World, id: u32) -> u32 {
    world.citizens.iter().filter(|c| c.alive && c.settlement == Some(id)).count() as u32
}

fn leader_trading(world: &World, index: usize) -> f32 {
    world.settlements[index]
        .leader
        .and_then(|l| world.citizen_index(l))
        .map_or(0.0, |l| world.citizens[l].skills.get(SkillKind::Trading))
}

fn try_trade(world: &mut World, giver: usize, taker: usize) -> bool {
    let giver_members = population_of(world, world.settlements[giver].id).max(1);
    let taker_members = population_of(world, world.settlements[taker].id).max(1);
    let giver_surplus = world.settlements[giver].food as i64 - i64::from(giver_members) * 8;
    let taker_surplus = world.settlements[taker].food as i64 - i64::from(taker_members) * 8;
    if giver_surplus <= 10 || taker_surplus >= 0 {
        return false;
    }
    if world.settlements[giver].culture.taboo == Item::Food {
        return false;
    }
    let taboo = world.settlements[taker].culture.taboo;
    let wood_surplus = if taboo == Item::Wood { 0 } else { world.settlements[taker].wood as i64 - 30 };
    let stone_surplus = if taboo == Item::Stone { 0 } else { world.settlements[taker].stone as i64 - 20 };
    let (goods, goods_surplus) = if wood_surplus >= stone_surplus { ("wood", wood_surplus) } else { ("stone", stone_surplus) };
    if goods_surplus <= 10 {
        return false;
    }
    let skill = leader_trading(world, giver).max(leader_trading(world, taker));
    let base = giver_surplus.min(-taker_surplus).min(40).min(goods_surplus);
    let (giver_id, taker_id) = (world.settlements[giver].id, world.settlements[taker].id);
    let spoken = crate::language::translator_bonus(world, giver_id, taker_id) + crate::commerce::currency_bonus(world, giver_id, taker_id);
    let food_amount = ((base as f32) * (1.0 + skill / 100.0 + spoken)).min(giver_surplus as f32) as u32;
    let goods_amount = base as u32;
    if food_amount == 0 || goods_amount == 0 {
        return false;
    }
    world.settlements[giver].food -= food_amount;
    world.settlements[taker].food += food_amount;
    if goods == "wood" {
        world.settlements[taker].wood -= goods_amount;
        world.settlements[giver].wood += goods_amount;
    } else {
        world.settlements[taker].stone -= goods_amount;
        world.settlements[giver].stone += goods_amount;
    }
    for index in [giver, taker] {
        if let Some(l) = world.settlements[index].leader.and_then(|l| world.citizen_index(l)) {
            world.citizens[l].skills.grow(SkillKind::Trading, 2.0);
        }
    }
    let text = format!(
        "{} traded {} food to {} for {} {}",
        world.settlements[giver].name, food_amount, world.settlements[taker].name, goods_amount, goods
    );
    let position = world.settlements[giver].center;
    world.log(EventKind::Trade, text, Vec::new(), position);
    let tick = world.tick;
    world.settlements[giver].last_trades.insert(taker_id, tick);
    world.settlements[taker].last_trades.insert(giver_id, tick);
    world.counters.trades += 1;
    trade_knowledge(world, giver_id, taker_id);
    adjust_relation(world, giver_id, taker_id, 6);
    society::spread_culture(world, giver_id, taker_id);
    shocks::spread_by_trade(world, giver_id, taker_id);
    crate::commerce::on_trade(world, giver_id, taker_id, food_amount, goods_amount);
    true
}

fn trade_knowledge(world: &mut World, a: u32, b: u32) {
    let (Some(first), Some(second)) = (world.settlement(a), world.settlement(b)) else {
        return;
    };
    let (known_a, known_b) = (first.knowledge.known, second.knowledge.known);
    let (leader_a, leader_b) = (first.leader, second.leader);
    let amount = tech::TUNING.trade_amount;
    tech::contribute_pool(world, Pool::Settlement(a), leader_a, tech::Activity::Trade, amount, false);
    tech::contribute_pool(world, Pool::Settlement(b), leader_b, tech::Activity::Trade, amount, false);
    tech::spread(world, Pool::Settlement(a), known_b, tech::TUNING.trade_share, None);
    tech::spread(world, Pool::Settlement(b), known_a, tech::TUNING.trade_share, None);
}

pub(crate) fn assign_occupations(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let leaders: Vec<u32> = world.settlements.iter().filter_map(|s| s.leader).collect();
    for citizen in world.citizens.iter_mut() {
        if !citizen.alive {
            continue;
        }
        let age = citizen.age_years(tpy);
        if age < ADULT_AGE {
            citizen.occupation = Occupation::Child;
            continue;
        }
        if leaders.contains(&citizen.id) {
            citizen.occupation = Occupation::Leader;
            continue;
        }
        if age >= ELDER_AGE {
            citizen.occupation = Occupation::Elder;
            continue;
        }
        if citizen.occupation == Occupation::Child || citizen.occupation == Occupation::Elder || citizen.occupation == Occupation::Leader {
            citizen.occupation = Occupation::Gatherer;
        }
        if citizen.settlement.is_some() || citizen.is_agent() {
            continue;
        }
        citizen.occupation = if citizen.personality.curiosity > 0.85 {
            Occupation::Scholar
        } else if citizen.home.is_none() || citizen.settler_target.is_some() {
            Occupation::Builder
        } else if citizen.known.has(Tech::Agriculture) && citizen.skills.get(SkillKind::Farming) + 5.0 >= citizen.skills.get(SkillKind::Gathering) {
            Occupation::Farmer
        } else {
            Occupation::Gatherer
        };
    }
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        assign_settlement(world, id);
    }
    crate::language::assign_translators(world);
    crate::realm::assign_roles(world);
}

fn assign_settlement(world: &mut World, id: u32) {
    let tpy = world.config.ticks_per_year;
    let Some(index) = world.settlement_index(id) else {
        return;
    };
    let leader = world.settlements[index].leader;
    let rule = world.settlements[index].rule;
    let workers: Vec<usize> = (0..world.citizens.len())
        .filter(|&i| {
            let c = &world.citizens[i];
            c.alive
                && c.settlement == Some(id)
                && !c.is_agent()
                && Some(c.id) != leader
                && c.age_years(tpy) >= ADULT_AGE
                && c.age_years(tpy) < ELDER_AGE
        })
        .collect();
    let members = world.citizens.iter().filter(|c| c.alive && c.settlement == Some(id)).count();
    let homeless = world.citizens.iter().filter(|c| c.alive && c.settlement == Some(id) && c.home.is_none()).count();
    let inventory_food: u32 = world
        .citizens
        .iter()
        .filter(|c| c.alive && c.settlement == Some(id))
        .map(|c| u32::from(c.inventory.food))
        .sum();
    let food_per_head = (world.settlements[index].food + inventory_food) as f32 / members.max(1) as f32;
    let bias = directive::occupation_bias(world, id);
    let weights = world.settlements[index].policy();
    let n = members;
    let adults = workers.len();
    let expand = rule == Some(Rule::Expand);
    let hungry = food_per_head < 3.0;
    let scholar_share = 0.04 + 0.3 * weights.research_vs_food;
    let scholars = if n >= 5 && !hungry {
        ((adults as f32 * scholar_share).round() as usize).max(1)
    } else if n >= 5 {
        1
    } else {
        0
    } + bias.scholars;
    let project_builders = usize::from(world.settlements[index].project.is_some()) * 2;
    let builders = if homeless > 0 {
        (homeless / 2).clamp(1, 3)
    } else if expand {
        2
    } else if n >= 6 {
        1
    } else {
        0
    } + bias.builders
        + project_builders
        + usize::from(weights.build_vs_gather > 0.65 && n >= 8);
    let farm_share = 0.45 - 0.2 * weights.research_vs_food;
    let farmers = if world.settlements[index].knowledge.known.has(Tech::Agriculture) {
        ((n as f32 * farm_share) as usize).max(1) + if food_per_head < 6.0 { n / 10 } else { 0 } + bias.farmers
    } else {
        0
    };
    let generator = world.buildings.iter().any(|b| b.kind == BuildingKind::Generator && b.settlement == Some(id));
    let woodcutters = 1 + n / 10 + usize::from(expand) + if generator { 1 + n / 12 } else { 0 };
    let miners = if n >= 4 { 1 + n / 14 } else { 0 };
    let slots: [(Occupation, usize, SkillKind); 6] = [
        (Occupation::Farmer, if hungry { farmers } else { 0 }, SkillKind::Farming),
        (Occupation::Scholar, scholars, SkillKind::Research),
        (Occupation::Builder, builders, SkillKind::Building),
        (Occupation::Farmer, if hungry { 0 } else { farmers }, SkillKind::Farming),
        (Occupation::Woodcutter, woodcutters, SkillKind::Woodcutting),
        (Occupation::Miner, miners, SkillKind::Mining),
    ];
    let mut assigned: Vec<bool> = vec![false; workers.len()];
    let mut result: Vec<Occupation> = vec![Occupation::Gatherer; workers.len()];
    for (occupation, wanted, skill) in slots {
        for _ in 0..wanted {
            let mut best: Option<(f32, usize)> = None;
            for (slot, &worker) in workers.iter().enumerate() {
                if assigned[slot] {
                    continue;
                }
                let c = &world.citizens[worker];
                let mut score = c.skills.get(skill);
                if occupation == Occupation::Scholar {
                    score += c.personality.curiosity * 30.0;
                }
                if occupation == Occupation::Builder {
                    score += c.personality.ambition * 10.0 + c.gene_weights.build_vs_gather * 20.0;
                }
                if c.occupation == occupation {
                    score += 15.0;
                }
                if best.is_none_or(|(s, _)| score > s) {
                    best = Some((score, slot));
                }
            }
            match best {
                Some((_, slot)) => {
                    assigned[slot] = true;
                    result[slot] = occupation;
                }
                None => break,
            }
        }
    }
    for (slot, &worker) in workers.iter().enumerate() {
        world.citizens[worker].occupation = result[slot];
    }
}

pub(crate) fn settlement_view(world: &World, settlement: &Settlement) -> SettlementView {
    let round = |value: f32| (value * 1000.0).round() / 1000.0;
    let genes = settlement.policy().genes();
    let economy = world.realm.commerce.economies.get(&settlement.id);
    let (wealth_spread, richest) = if economy.is_some_and(|e| e.currency.is_some()) {
        crate::commerce::wealth_of(world, settlement.id)
    } else {
        (0, None)
    };
    SettlementView {
        id: settlement.id,
        name: settlement.name.clone(),
        leader: settlement.leader,
        rule: settlement.rule,
        population: population_of(world, settlement.id),
        food: settlement.food,
        wood: settlement.wood,
        stone: settlement.stone,
        x: settlement.center.0,
        y: settlement.center.1,
        awareness: settlement.awareness.clamp(0.0, 100.0).round() as u8,
        factions: society::faction_counts(world, settlement.id),
        culture: crate::culture::view(world, settlement),
        relations: settlement.relations.iter().map(|(id, value)| RelationView { id: *id, value: *value }).collect(),
        policy: PolicyWeights::from_genes([round(genes[0]), round(genes[1]), round(genes[2]), round(genes[3]), round(genes[4])]),
        records: settlement.records,
        library: settlement.library_techs.clone(),
        parent: settlement.parent,
        known: settlement.knowledge.known.techs(),
        progress: tech::progress_view(&settlement.knowledge, world.tech.sailing_enabled),
        energy: crate::cosmos::settlement_energy(world, settlement.id),
        faith: settlement.faith.clamp(-100, 100) as i8,
        founded_year: crate::lore::year_of(world, settlement.founded),
        peak_population: settlement.peak_population,
        exonyms: crate::language::exonyms(world, settlement),
        guilds: crate::houses::guild_views(world, settlement.id),
        translators: world
            .citizens
            .iter()
            .filter(|c| c.alive && c.settlement == Some(settlement.id) && c.occupation == Occupation::Translator)
            .count() as u32,
            religion: world.realm.faith.of.get(&settlement.id).copied(),
            temple: crate::faith::has_temple(world, settlement.id),
            priests: crate::faith::priests(world, settlement.id),
            currency: economy.and_then(|e| e.currency),
            market: economy.is_some_and(|e| e.market.is_some()),
            trade_volume: economy.map_or(0, |e| e.volume),
            prices: crate::commerce::prices(world, settlement.id),
            wealth_spread,
            richest,
            crafts: crate::crafts::views(world, settlement.id),
            defences: crate::disasters::defences(world, settlement.id),
            nomadic: world.realm.wilds.nomads.contains(&settlement.id),
            camp: crate::herds::camp(world, settlement.id),
            people: crate::herds::people_of_settlement(world, settlement.id),
            sick: crate::outbreak::sick_in(world, settlement.id),
            quarantine: crate::outbreak::closed(world, settlement.id),
            league: crate::diplomacy::league_of(world, settlement.id),
    }
}

pub(crate) fn members_of(world: &World, id: u32) -> Vec<usize> {
    (0..world.citizens.len())
        .filter(|&i| world.citizens[i].alive && world.citizens[i].settlement == Some(id))
        .collect()
}

pub(crate) fn food_per_head(world: &World, id: u32) -> f32 {
    let members = members_of(world, id);
    let carried: u32 = members.iter().map(|&i| u32::from(world.citizens[i].inventory.food)).sum();
    let stored = world.settlement(id).map_or(0, |s| s.food);
    (stored + carried) as f32 / members.len().max(1) as f32
}

pub(crate) fn send_settlers(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let tick = world.tick;
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        let Some(index) = world.settlement_index(id) else {
            continue;
        };
        let settlement = &world.settlements[index];
        if settlement.settler_cooldown > tick || world.settlements.len() >= 8 {
            continue;
        }
        let explore = settlement.policy().explore_vs_stay;
        let members = population_of(world, id) as usize;
        let threshold = (34.0 - explore * 20.0) as usize;
        if members < threshold || food_per_head(world, id) < 5.0 {
            continue;
        }
        let center = settlement.center;
        let leader = settlement.leader;
        let reach = reach(world);
        let Some(target) = best_food_region(world, center, reach.settle, reach.spacing) else {
            continue;
        };
        let mut candidates: Vec<usize> = (0..world.citizens.len())
            .filter(|&i| {
                let c = &world.citizens[i];
                c.alive
                    && c.settlement == Some(id)
                    && c.is_adult(tpy)
                    && c.age_years(tpy) < 45
                    && Some(c.id) != leader
                    && !c.is_agent()
                    && c.occupation != Occupation::Scholar
            })
            .collect();
        candidates.sort_by(|&a, &b| {
            world.citizens[b]
                .weights
                .explore_vs_stay
                .total_cmp(&world.citizens[a].weights.explore_vs_stay)
                .then(world.citizens[a].id.cmp(&world.citizens[b].id))
        });
        let party: Vec<usize> = candidates.into_iter().take(4 + members / 12).collect();
        if party.len() < 4 {
            continue;
        }
        world.settlements[index].settler_cooldown = tick + u64::from(tpy) * 4;
        let name = world.settlements[index].name.clone();
        let mut pathfinder = std::mem::take(&mut world.pathfinder);
        let mut ids_moved = Vec::new();
        for &member in &party {
            let start = world.citizens[member].position();
            pathfinder.can_sail = world.can_sail(member);
            let Some(path) = pathfinder.path_to(&world.grid, start, target, SEARCH_LONG) else {
                continue;
            };
            let citizen = &mut world.citizens[member];
            citizen.home = None;
            citizen.settlement = None;
            citizen.origin = Some((id, false));
            citizen.settler_target = Some(target);
            citizen.settler_since = Some(tick);
            citizen.occupation = Occupation::Builder;
            citizen.goal = crate::citizen::Goal::Migrate;
            citizen.target = Some(target);
            citizen.path = path;
            citizen.inventory.food = citizen.inventory.food.max(10);
            citizen.remember(tick, MemoryKind::Migrated, format!("Set out from {name} to found a new home"));
            ids_moved.push(citizen.id);
        }
        world.pathfinder = pathfinder;
        if ids_moved.is_empty() {
            continue;
        }
        let text = format!("{} set out from {} to found a daughter settlement", crate::text::count(ids_moved.len() as u64, "settler", "settlers"), name);
        world.log(EventKind::Migration, text, ids_moved, center);
    }
}

#[cfg(test)]
mod tests {
    use crate::world::{Config, World};

    #[test]
    fn elections_and_trade_fall_due_once_per_season() {
        let mut world = World::new(Config::default());
        let mut elections = 0;
        let mut trades = 0;
        for _ in 0..world.config.ticks_per_year + 24 {
            let (election, trade) = (world.election_due, world.trade_due);
            world.step();
            elections += u32::from(election && !world.election_due);
            trades += u32::from(trade && !world.trade_due);
        }
        assert_eq!((elections, trades), (4, 4));
    }
}

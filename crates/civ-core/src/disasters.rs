use std::collections::{BTreeSet, VecDeque};

use serde::{Deserialize, Serialize};

use crate::chronicle;
use crate::citizen::{Goal, Harm, MemoryKind, Occupation, chebyshev};
use crate::decide::SEARCH_LONG;
use crate::environment::{LocalSeason, Weather};
use crate::events::{Drama, EventKind};
use crate::faith::Power;
use crate::genome::PolicyWeights;
use crate::lore::{roll, year_of};
use crate::realm::place;
use crate::settlement::{BuildingKind, best_food_region, members_of, reach};
use crate::society::Culture;
use crate::tech::Tech;
use crate::terrain::TileKind;
use crate::world::World;

const FLOOD_SALT: u64 = 0xD15A_0001;
const FIRE_SALT: u64 = 0xD15A_0002;
const QUAKE_SALT: u64 = 0xD15A_0003;
const DROUGHT_SALT: u64 = 0xD15A_0004;
const EXODUS_SALT: u64 = 0xD15A_0005;
const CREEP_SALT: u64 = 0xD15A_0006;
const SEA_SALT: u64 = 0xD15A_0007;
const HURT_SALT: u64 = 0xD15A_0008;
const FLOOD_CHANCE: f32 = 0.003;
const FIRE_CHANCE: f32 = 0.003;
const FIRE_DROUGHT_CHANCE: f32 = 0.02;
const QUAKE_CHANCE: f32 = 0.0015;
const DROUGHT_CHANCE: f32 = 0.1;
const DROUGHT_RADIUS: i32 = 14;
const DROUGHT_CAP: usize = 2;
const EXODUS_CHANCE: f32 = 0.04;
const EXODUS_KEEP_YEARS: u64 = 5;
const HISTORY_CAP: usize = 12;
const BURN_RADIUS: i32 = 3;
const BURN_CAP: usize = 20;
const CREEP_SAMPLES: u64 = 60;
const SEA_EVERY_YEARS: u64 = 25;
const SEA_TILES: usize = 6;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum HazardKind {
    Flood,
    Wildfire,
    Earthquake,
    Drought,
    Exodus,
    Climate,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Defence {
    Levee,
    Firebreak,
}

#[derive(Clone, Debug)]
pub(crate) struct Drought {
    pub center: (u16, u16),
    pub radius: i32,
    pub since: u64,
    pub until: u64,
}

#[derive(Clone, Debug)]
pub(crate) struct Mark {
    pub kind: HazardKind,
    pub position: (u16, u16),
    pub tick: u64,
    pub settlement: Option<u32>,
}

#[derive(Clone, Debug)]
pub(crate) struct Exodus {
    pub from: u32,
    pub name: String,
    pub culture: Culture,
    pub weights: PolicyWeights,
    pub tick: u64,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Nature {
    pub droughts: Vec<Drought>,
    pub history: VecDeque<Mark>,
    pub levees: BTreeSet<u32>,
    pub firebreaks: BTreeSet<u32>,
    pub flooded: Vec<(u32, u64)>,
    pub burned: Vec<(u32, u64)>,
    pub exodus: Vec<Exodus>,
    pub desert_crept: u32,
    pub sea_rose: u32,
    pub decade_crept: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct HazardView {
    pub kind: HazardKind,
    pub x: u16,
    pub y: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settlement: Option<u32>,
    pub year: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub radius: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub until_year: Option<u64>,
    pub active: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClimateView {
    pub desert_crept: u32,
    pub sea_rose: u32,
    pub droughts: u32,
}

impl ClimateView {
    pub fn is_calm(&self) -> bool {
        *self == ClimateView::default()
    }
}

pub(crate) fn views(world: &World) -> Vec<HazardView> {
    let nature = &world.realm.nature;
    let mut out: Vec<HazardView> = nature
        .droughts
        .iter()
        .map(|d| HazardView {
            kind: HazardKind::Drought,
            x: d.center.0,
            y: d.center.1,
            settlement: None,
            year: year_of(world, d.since),
            radius: Some(d.radius as u16),
            until_year: Some(year_of(world, d.until)),
            active: true,
        })
        .collect();
    out.extend(nature.history.iter().rev().map(|m| HazardView {
        kind: m.kind,
        x: m.position.0,
        y: m.position.1,
        settlement: m.settlement,
        year: year_of(world, m.tick),
        radius: None,
        until_year: None,
        active: false,
    }));
    out.truncate(16);
    out
}

pub(crate) fn climate(world: &World) -> ClimateView {
    let nature = &world.realm.nature;
    ClimateView { desert_crept: nature.desert_crept, sea_rose: nature.sea_rose, droughts: nature.droughts.len() as u32 }
}

pub(crate) fn defences(world: &World, settlement: u32) -> Vec<Defence> {
    let mut out = Vec::new();
    if world.realm.nature.levees.contains(&settlement) {
        out.push(Defence::Levee);
    }
    if world.realm.nature.firebreaks.contains(&settlement) {
        out.push(Defence::Firebreak);
    }
    out
}

fn remember_mark(world: &mut World, kind: HazardKind, position: (u16, u16), settlement: Option<u32>) {
    let tick = world.tick;
    let history = &mut world.realm.nature.history;
    history.push_back(Mark { kind, position, tick, settlement });
    while history.len() > HISTORY_CAP {
        history.pop_front();
    }
}

fn wet(world: &World, idx: usize) -> bool {
    let grid = &world.grid;
    if grid.river(idx) {
        return true;
    }
    let (x, y) = grid.xy(idx);
    [(0i32, -1i32), (1, 0), (0, 1), (-1, 0)].iter().any(|(dx, dy)| {
        let nx = i32::from(x) + dx;
        let ny = i32::from(y) + dy;
        grid.contains(nx, ny) && matches!(grid.tile(nx as u16, ny as u16).kind, TileKind::Water | TileKind::Shallows)
    })
}

fn tiles_near(world: &World, center: (u16, u16), radius: i32) -> Vec<usize> {
    let mut out = Vec::new();
    for dy in -radius..=radius {
        for dx in -radius..=radius {
            let x = i32::from(center.0) + dx;
            let y = i32::from(center.1) + dy;
            if world.grid.contains(x, y) {
                out.push(world.grid.idx(x as u16, y as u16));
            }
        }
    }
    out
}

fn injure(world: &mut World, near: &[usize], settlement: u32, chance: f32, damage: f32, harm: Harm, salt: u64) -> Vec<u32> {
    let day = world.tick / 24;
    let mut hurt = Vec::new();
    for member in members_of(world, settlement) {
        let position = world.citizens[member].position();
        let idx = world.grid.idx(position.0, position.1);
        if !near.contains(&idx) || world.citizens[member].is_agent() {
            continue;
        }
        if roll(world, HURT_SALT ^ salt, u64::from(world.citizens[member].id), day) >= chance {
            continue;
        }
        let citizen = &mut world.citizens[member];
        citizen.health -= damage;
        citizen.harm = harm;
        hurt.push(citizen.id);
        if hurt.len() >= 3 {
            break;
        }
    }
    hurt
}

fn reading(world: &mut World, power: Power, position: (u16, u16)) -> String {
    match crate::faith::omen(world, power, position, false) {
        Some((text, true)) => format!(". {text}"),
        _ => String::new(),
    }
}

pub(crate) fn daily(world: &mut World) {
    let tick = world.tick;
    let tpy = u64::from(world.config.ticks_per_year);
    world.realm.nature.flooded.retain(|(_, t)| t + 2 * tpy > tick);
    world.realm.nature.burned.retain(|(_, t)| t + 2 * tpy > tick);
    world.realm.nature.exodus.retain(|e| e.tick + EXODUS_KEEP_YEARS * tpy > tick);
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for sid in ids {
        flood(world, sid);
        wildfire(world, sid);
        earthquake(world, sid);
        defend(world, sid);
        consider_exodus(world, sid);
    }
    parch(world);
}

fn flood(world: &mut World, settlement: u32) {
    let Some(center) = world.settlement(settlement).map(|s| s.center) else {
        return;
    };
    let season = world.local_season_at(center.1);
    if !matches!(season, LocalSeason::Spring | LocalSeason::Wet) {
        return;
    }
    let near = tiles_near(world, center, 3);
    if !near.iter().any(|&idx| wet(world, idx)) {
        return;
    }
    let levee = world.realm.nature.levees.contains(&settlement);
    let weather = world.weather_at(center);
    let mut chance = FLOOD_CHANCE * if matches!(weather, Weather::Rain | Weather::Storm) { 2.0 } else { 1.0 };
    if levee {
        chance *= 0.5;
    }
    let day = world.tick / 24;
    if roll(world, FLOOD_SALT, u64::from(settlement), day) >= chance {
        return;
    }
    let area = tiles_near(world, center, 7);
    let mut drowned: u64 = 0;
    for &idx in &area {
        if world.grid.tiles[idx].kind == TileKind::Farm && wet(world, idx) && world.grid.tiles[idx].growth > 1 {
            if levee && roll(world, FLOOD_SALT ^ 1, idx as u64, day) < 0.5 {
                continue;
            }
            world.grid.tiles[idx].growth = 1;
            drowned += 1;
        }
    }
    let spoiled = world.settlement_index(settlement).map_or(0, |i| {
        let loss = world.settlements[i].food * if levee { 5 } else { 15 } / 100;
        world.settlements[i].food -= loss;
        loss
    });
    let mut swept = false;
    if !levee && roll(world, FLOOD_SALT ^ 2, u64::from(settlement), day) < 0.3 {
        let house = world
            .buildings
            .iter()
            .filter(|b| b.kind == BuildingKind::House && b.settlement == Some(settlement))
            .find(|b| {
                let idx = world.grid.idx(b.x, b.y);
                area.contains(&idx) && wet(world, idx)
            })
            .map(|b| b.id);
        if let Some(house) = house {
            world.remove_building(house);
            swept = true;
        }
    }
    let wet_area: Vec<usize> = area.iter().copied().filter(|&idx| wet(world, idx)).collect();
    let hurt = if levee { Vec::new() } else { injure(world, &wet_area, settlement, 0.25, 25.0, Harm::Flood, 1) };
    world.realm.nature.flooded.push((settlement, world.tick));
    remember_mark(world, HazardKind::Flood, center, Some(settlement));
    let tick = world.tick;
    for member in members_of(world, settlement) {
        world.citizens[member].remember(tick, MemoryKind::Disaster, "Saw the river rise".to_string());
    }
    let house = if swept { "; a house was swept away" } else { "" };
    let read = reading(world, Power::Flood, center);
    let text = format!(
        "The water rose over {}: {} drowned and {spoiled} food spoiled{house}{read}",
        place(world, settlement),
        crate::text::count(drowned, "field", "fields")
    );
    world.log_drama(EventKind::Flood, text, hurt, center, Drama::new(70, "flood"));
}

fn wildfire(world: &mut World, settlement: u32) {
    let Some(center) = world.settlement(settlement).map(|s| s.center) else {
        return;
    };
    let season = world.local_season_at(center.1);
    if !matches!(season, LocalSeason::Summer | LocalSeason::Dry) {
        return;
    }
    let chance = match world.weather_at(center) {
        Weather::Drought => FIRE_DROUGHT_CHANCE,
        Weather::Clear => FIRE_CHANCE,
        _ => return,
    };
    let day = world.tick / 24;
    if roll(world, FIRE_SALT, u64::from(settlement), day) >= chance {
        return;
    }
    let forest: Vec<usize> = tiles_near(world, center, 6).into_iter().filter(|&idx| world.grid.tiles[idx].kind.has_wood()).collect();
    if forest.len() < 12 {
        return;
    }
    let spark = forest[crate::lore::pick(world, FIRE_SALT, u64::from(settlement), day, forest.len())];
    let mut burned: Vec<usize> = tiles_near(world, world.grid.xy(spark), BURN_RADIUS)
        .into_iter()
        .filter(|&idx| world.grid.tiles[idx].kind.has_wood() && world.building_at[idx] == 0)
        .collect();
    burned.truncate(BURN_CAP);
    for &idx in &burned {
        world.grid.set_kind(idx, TileKind::Grass);
        let tile = &mut world.grid.tiles[idx];
        tile.wood = 0;
        tile.food = 0;
    }
    let firebreak = world.realm.nature.firebreaks.contains(&settlement);
    let mut lost = 0;
    if !firebreak {
        let houses: Vec<u32> = world
            .buildings
            .iter()
            .filter(|b| b.kind == BuildingKind::House)
            .filter(|b| burned.iter().any(|&idx| chebyshev(world.grid.xy(idx), (b.x, b.y)) <= 1))
            .map(|b| b.id)
            .take(2)
            .collect();
        for house in houses {
            if roll(world, FIRE_SALT ^ 3, u64::from(house), day) < 0.35 {
                world.remove_building(house);
                lost += 1;
            }
        }
    }
    let scorched: Vec<usize> = burned.iter().flat_map(|&idx| tiles_near(world, world.grid.xy(idx), 1)).collect();
    let hurt = injure(world, &scorched, settlement, 0.3, 20.0, Harm::Fire, 2);
    world.realm.nature.burned.push((settlement, world.tick));
    let position = world.grid.xy(spark);
    remember_mark(world, HazardKind::Wildfire, position, Some(settlement));
    let houses = match lost {
        0 => String::new(),
        1 => " and a house".to_string(),
        n => format!(" and {n} houses"),
    };
    let read = reading(world, Power::Fire, position);
    let text = format!("Fire swept the woods by {}: {} of forest burned{houses}{read}", place(world, settlement), crate::text::count(burned.len() as u64, "patch", "patches"));
    world.log_drama(EventKind::Wildfire, text, hurt, position, Drama::new(70, "fire"));
}

fn earthquake(world: &mut World, settlement: u32) {
    let Some(center) = world.settlement(settlement).map(|s| s.center) else {
        return;
    };
    let day = world.tick / 24;
    if roll(world, QUAKE_SALT, u64::from(settlement), day) >= QUAKE_CHANCE {
        return;
    }
    let near = tiles_near(world, center, 8);
    if near.iter().filter(|&&idx| world.grid.tiles[idx].kind == TileKind::Mountain).count() < 2 {
        return;
    }
    let standing: Vec<u32> = world
        .buildings
        .iter()
        .filter(|b| b.settlement == Some(settlement) && matches!(b.kind, BuildingKind::House | BuildingKind::Temple | BuildingKind::Market))
        .filter(|b| chebyshev((b.x, b.y), center) <= 7)
        .map(|b| b.id)
        .collect();
    let mut fallen: u64 = 0;
    for (n, building) in standing.iter().enumerate() {
        if fallen >= 2 {
            break;
        }
        if roll(world, QUAKE_SALT ^ 1, u64::from(*building), day + n as u64) < 0.5 {
            world.remove_building(*building);
            fallen += 1;
        }
    }
    let area = tiles_near(world, center, 7);
    let hurt = injure(world, &area, settlement, 0.4, 35.0, Harm::Quake, 3);
    remember_mark(world, HazardKind::Earthquake, center, Some(settlement));
    let tick = world.tick;
    for member in members_of(world, settlement) {
        world.citizens[member].remember(tick, MemoryKind::Disaster, "Felt the earth shake".to_string());
    }
    let read = reading(world, Power::Quake, center);
    let text = format!(
        "The earth shook beneath {}: {} fell and {} hurt{read}",
        place(world, settlement),
        crate::text::count(fallen, "building", "buildings"),
        crate::text::count(hurt.len() as u64, "person was", "people were")
    );
    world.log_drama(EventKind::Earthquake, text, hurt, center, Drama::new(75, "quake"));
}

fn defend(world: &mut World, settlement: u32) {
    let Some(index) = world.settlement_index(settlement) else {
        return;
    };
    let flooded = world.realm.nature.flooded.iter().any(|(sid, _)| *sid == settlement);
    if flooded
        && !world.realm.nature.levees.contains(&settlement)
        && world.settlements[index].knowledge.known.has(Tech::Masonry)
        && world.settlements[index].stone >= 40
    {
        world.settlements[index].stone -= 30;
        world.realm.nature.levees.insert(settlement);
        let text = format!("{} raised a levee of earth and stone against the water", place(world, settlement));
        let center = world.settlements[index].center;
        world.log_drama(EventKind::DefenseBuilt, text, Vec::new(), center, Drama::new(25, "defence"));
        return;
    }
    let burned = world.realm.nature.burned.iter().any(|(sid, _)| *sid == settlement);
    if burned && !world.realm.nature.firebreaks.contains(&settlement) && members_of(world, settlement).len() >= 5 {
        world.realm.nature.firebreaks.insert(settlement);
        let text = format!("{} cut a firebreak between its houses and the woods", place(world, settlement));
        let center = world.settlements[index].center;
        world.log_drama(EventKind::DefenseBuilt, text, Vec::new(), center, Drama::new(25, "defence"));
    }
}

fn in_drought(world: &World, position: (u16, u16)) -> Option<&Drought> {
    world.realm.nature.droughts.iter().find(|d| chebyshev(d.center, position) <= d.radius)
}

fn parch(world: &mut World) {
    let tick = world.tick;
    let ended: Vec<Drought> = world.realm.nature.droughts.iter().filter(|d| d.until <= tick).cloned().collect();
    world.realm.nature.droughts.retain(|d| d.until > tick);
    for drought in ended {
        let names = settlements_in(world, drought.center, drought.radius);
        let text = if names.is_empty() { "The long drought broke at last".to_string() } else { format!("The long drought over {} broke at last", list(&names)) };
        world.log_drama(EventKind::DroughtEnded, text, Vec::new(), drought.center, Drama::new(35, "drought"));
    }
    let day = tick / 24;
    let seed = world.config.seed;
    let droughts = world.realm.nature.droughts.clone();
    for drought in droughts {
        for idx in tiles_near(world, drought.center, drought.radius) {
            let tile = &mut world.grid.tiles[idx];
            match tile.kind {
                TileKind::Grass | TileKind::Forest | TileKind::Jungle | TileKind::Tundra => {
                    if tile.food > 0 && crate::rng::hash_unit(seed ^ DROUGHT_SALT, idx as u64, day) < 0.2 {
                        tile.food -= 1;
                    }
                }
                TileKind::Farm => {
                    if tile.growth > 1 {
                        tile.growth = tile.growth.saturating_sub(300).max(1);
                    }
                }
                _ => {}
            }
        }
    }
}

fn settlements_in(world: &World, center: (u16, u16), radius: i32) -> Vec<String> {
    world.settlements.iter().filter(|s| chebyshev(s.center, center) <= radius).map(|s| s.name.clone()).take(4).collect()
}

fn list(names: &[String]) -> String {
    match names.split_last() {
        Some((last, [])) => last.clone(),
        Some((last, rest)) => format!("{} and {last}", rest.join(", ")),
        None => String::new(),
    }
}

pub(crate) fn yearly(world: &mut World) {
    begin_drought(world);
    creep_desert(world);
    if world.year() % SEA_EVERY_YEARS == 0 {
        raise_sea(world);
    }
    if world.year() % 10 == 0 && world.realm.nature.decade_crept > 0 {
        let crept = std::mem::take(&mut world.realm.nature.decade_crept);
        let text = format!(
            "The climate is drifting: in ten years the dry land crept over {} that had been green",
            crate::text::count(u64::from(crept), "field", "fields")
        );
        let center = world.map_center();
        remember_mark(world, HazardKind::Climate, center, None);
        world.log_drama(EventKind::ClimateShift, text.clone(), Vec::new(), center, Drama::new(45, "climate"));
        chronicle::record(world, "The climate drifts".to_string(), text);
    }
}

fn begin_drought(world: &mut World) {
    if world.realm.nature.droughts.len() >= DROUGHT_CAP || world.settlements.is_empty() {
        return;
    }
    let year = world.year();
    if roll(world, DROUGHT_SALT, year, 1) >= DROUGHT_CHANCE {
        return;
    }
    let pick = crate::lore::pick(world, DROUGHT_SALT, year, 2, world.settlements.len());
    let center = world.settlements[pick].center;
    if in_drought(world, center).is_some() {
        return;
    }
    let tpy = u64::from(world.config.ticks_per_year);
    let years = 1 + crate::lore::pick(world, DROUGHT_SALT, year, 3, 3) as u64;
    let since = world.tick;
    world.realm.nature.droughts.push(Drought { center, radius: DROUGHT_RADIUS, since, until: since + years * tpy });
    remember_mark(world, HazardKind::Drought, center, Some(world.settlements[pick].id));
    let names = settlements_in(world, center, DROUGHT_RADIUS);
    let text = format!(
        "A long drought settled over {}; the elders say it may last {}",
        list(&names),
        crate::text::count(years, "year", "years")
    );
    world.log_drama(EventKind::DroughtBegan, text.clone(), Vec::new(), center, Drama::new(60, "drought"));
    chronicle::record(world, "The long drought".to_string(), text);
}

fn creep_desert(world: &mut World) {
    let count = world.grid.tiles.len() as u64;
    let year = world.year();
    let seed = world.config.seed;
    let wanted = if world.is_earth() { 3 } else { 1 };
    let mut crept = 0;
    for sample in 0..CREEP_SAMPLES {
        if crept >= wanted {
            break;
        }
        let idx = (crate::rng::hash3(seed ^ CREEP_SALT, year, sample) % count) as usize;
        if world.grid.tiles[idx].kind != TileKind::Grass || world.building_at[idx] != 0 {
            continue;
        }
        let (x, y) = world.grid.xy(idx);
        let sandy = [(0i32, -1i32), (1, 0), (0, 1), (-1, 0)]
            .iter()
            .filter(|(dx, dy)| {
                let nx = i32::from(x) + dx;
                let ny = i32::from(y) + dy;
                world.grid.contains(nx, ny) && world.grid.tile(nx as u16, ny as u16).kind == TileKind::Sand && !world.grid.river(world.grid.idx(nx as u16, ny as u16))
            })
            .count();
        if sandy < 2 || world.grid.river(idx) {
            continue;
        }
        world.grid.set_kind(idx, TileKind::Sand);
        world.grid.tiles[idx].food = 0;
        crept += 1;
    }
    world.realm.nature.desert_crept += crept;
    world.realm.nature.decade_crept += crept;
}

fn raise_sea(world: &mut World) {
    let count = world.grid.tiles.len() as u64;
    let year = world.year();
    let seed = world.config.seed;
    let mut drowned = Vec::new();
    for sample in 0..CREEP_SAMPLES * 4 {
        if drowned.len() >= SEA_TILES {
            break;
        }
        let idx = (crate::rng::hash3(seed ^ SEA_SALT, year, sample) % count) as usize;
        if world.grid.tiles[idx].kind != TileKind::Sand || world.building_at[idx] != 0 || drowned.contains(&idx) {
            continue;
        }
        let (x, y) = world.grid.xy(idx);
        let shore = [(0i32, -1i32), (1, 0), (0, 1), (-1, 0)].iter().any(|(dx, dy)| {
            let nx = i32::from(x) + dx;
            let ny = i32::from(y) + dy;
            world.grid.contains(nx, ny) && world.grid.tile(nx as u16, ny as u16).kind == TileKind::Water
        });
        let someone = world.citizens.iter().any(|c| c.alive && c.position() == (x, y));
        if shore && !someone {
            drowned.push(idx);
        }
    }
    for &idx in &drowned {
        world.grid.set_kind(idx, TileKind::Shallows);
        world.grid.tiles[idx].food = 0;
    }
    world.realm.nature.sea_rose += drowned.len() as u32;
    if let Some(&first) = drowned.first() {
        let position = world.grid.xy(first);
        let text = format!("The sea rose a hand's breadth: {} of shore went under the waves", crate::text::count(drowned.len() as u64, "stretch", "stretches"));
        remember_mark(world, HazardKind::Climate, position, None);
        world.log_drama(EventKind::ClimateShift, text, Vec::new(), position, Drama::new(45, "climate"));
    }
}

fn consider_exodus(world: &mut World, settlement: u32) {
    let Some(s) = world.settlement(settlement) else {
        return;
    };
    if s.low_food_days < 3 || members_of(world, settlement).len() < 5 {
        return;
    }
    let tpy = u64::from(world.config.ticks_per_year);
    let parched = in_drought(world, s.center).is_some_and(|d| world.tick.saturating_sub(d.since) >= tpy);
    let barren = {
        let near = tiles_near(world, s.center, 5);
        let sand = near.iter().filter(|&&idx| world.grid.tiles[idx].kind == TileKind::Sand && !world.grid.river(idx)).count();
        sand * 2 >= near.len()
    };
    if !parched && !barren {
        return;
    }
    if world.realm.nature.exodus.iter().any(|e| e.from == settlement) {
        return;
    }
    if roll(world, EXODUS_SALT, u64::from(settlement), world.tick / 24) >= EXODUS_CHANCE {
        return;
    }
    exodus(world, settlement, if parched { "the long drought" } else { "the creeping sand" });
}

fn exodus(world: &mut World, settlement: u32, reason: &str) {
    let Some(index) = world.settlement_index(settlement) else {
        return;
    };
    let center = world.settlements[index].center;
    let reach = reach(world);
    let Some(target) = best_food_region(world, center, reach.settle, reach.spacing) else {
        return;
    };
    let name = world.settlements[index].name.clone();
    let culture = world.settlements[index].culture.clone();
    let weights = world.settlements[index].weights;
    let tick = world.tick;
    let tpy = world.config.ticks_per_year;
    world.realm.nature.exodus.push(Exodus { from: settlement, name: name.clone(), culture, weights, tick });
    let members = members_of(world, settlement);
    let mut pathfinder = std::mem::take(&mut world.pathfinder);
    let mut moved = Vec::new();
    for member in members {
        if world.citizens[member].is_agent() {
            continue;
        }
        let start = world.citizens[member].position();
        pathfinder.can_sail = world.can_sail(member);
        let path = pathfinder.path_to(&world.grid, start, target, SEARCH_LONG);
        let adult = world.citizens[member].is_adult(tpy);
        let citizen = &mut world.citizens[member];
        citizen.home = None;
        citizen.settlement = None;
        citizen.origin = Some((settlement, false));
        if adult {
            citizen.settler_target = Some(target);
            citizen.settler_since = Some(tick);
            if citizen.occupation != Occupation::Elder {
                citizen.occupation = Occupation::Builder;
            }
        }
        if let Some(path) = path {
            citizen.goal = Goal::Migrate;
            citizen.target = Some(target);
            citizen.path = path;
        }
        citizen.remember(tick, MemoryKind::Disaster, format!("Left {name} when the land failed"));
        moved.push(citizen.id);
    }
    world.pathfinder = pathfinder;
    if let Some(index) = world.settlement_index(settlement) {
        world.settlements[index].leader = None;
    }
    remember_mark(world, HazardKind::Exodus, center, Some(settlement));
    let text = format!("{reason} broke {name}: all {} of its people set out to find a new home", moved.len());
    let text = crate::wonders::capitalised(&text);
    moved.truncate(12);
    world.log_drama(EventKind::Exodus, text.clone(), moved, center, Drama::new(80, "exodus"));
    chronicle::record(world, format!("The exodus from {name}"), text);
}

pub(crate) fn refound(world: &mut World, origins: &[u32]) -> Option<(String, Culture, PolicyWeights)> {
    let position = world.realm.nature.exodus.iter().position(|e| origins.contains(&e.from))?;
    let record = world.realm.nature.exodus.remove(position);
    let name = format!("New {}", record.name);
    if world.used_settlement_names.contains(&name) {
        return None;
    }
    world.used_settlement_names.push(name.clone());
    Some((name, record.culture, record.weights))
}

pub(crate) fn culture_line(world: &World, settlement: u32) -> Option<String> {
    match defences(world, settlement).as_slice() {
        [] => None,
        [Defence::Levee] => Some("A levee guards them from the water.".to_string()),
        [Defence::Firebreak] => Some("A firebreak guards their houses from the woods.".to_string()),
        _ => Some("A levee and a firebreak guard them from water and fire.".to_string()),
    }
}

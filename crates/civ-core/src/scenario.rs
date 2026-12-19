use serde::{Deserialize, Serialize};

use crate::chronicle;
use crate::citizen::chebyshev;
use crate::environment::{LocalSeason, Weather};
use crate::events::EventKind;
use crate::settlement::{self, BuildingKind, free_site_near, set_relation};
use crate::shocks::{self, ShockKind};
use crate::tech::{self, Tech};
use crate::terrain::TileKind;
use crate::world::World;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum ScenarioKind {
    FamineRelief,
    ClimateShock,
    Pandemic,
    LiteracyDrive,
    EnergyTransition,
    PeaceAndTrade,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum ScenarioStatus {
    Active,
    Won,
    Lost,
}

#[derive(Clone, Debug)]
pub(crate) struct ScenarioState {
    pub kind: ScenarioKind,
    pub status: ScenarioStatus,
    pub start_population: u32,
    pub start_forest: u32,
    pub season_index: u64,
    pub season_starvation: u32,
    pub clean_seasons: u32,
    pub sickness_at_start: u32,
    pub trades_at_start: u32,
    pub plague_started: bool,
    pub rivals: Vec<u32>,
    pub last_season: LocalSeason,
}

impl ScenarioKind {
    fn title(self) -> &'static str {
        match self {
            ScenarioKind::FamineRelief => "Famine relief",
            ScenarioKind::ClimateShock => "Climate shock",
            ScenarioKind::Pandemic => "Pandemic",
            ScenarioKind::LiteracyDrive => "Literacy drive",
            ScenarioKind::EnergyTransition => "Energy transition",
            ScenarioKind::PeaceAndTrade => "Peace and trade",
        }
    }
}

pub(crate) fn forest_cover(world: &World) -> u32 {
    world.grid.tiles.iter().filter(|t| t.kind == TileKind::Forest).count() as u32
}

pub(crate) fn status(world: &World) -> Option<ScenarioStatus> {
    world.scenario.as_ref().map(|s| s.status)
}

pub(crate) fn wood_regrowth_permille(world: &World) -> u64 {
    match world.scenario.as_ref().map(|s| s.kind) {
        Some(ScenarioKind::EnergyTransition) => 500,
        _ => 1000,
    }
}

pub(crate) fn extended_winter_at(world: &World, local: LocalSeason) -> bool {
    if world.scenario.as_ref().map(|s| s.kind) != Some(ScenarioKind::ClimateShock) {
        return false;
    }
    let tpy = u64::from(world.config.ticks_per_year);
    let extra = (world.tick / tpy).min(6);
    if extra == 0 {
        return false;
    }
    let days_per_season = u64::from(world.days_per_season());
    let day = (world.tick % world.season_len()) / 24;
    match local {
        LocalSeason::Autumn => day + extra >= days_per_season,
        LocalSeason::Spring => day * 2 < extra,
        _ => false,
    }
}

pub(crate) fn setup(world: &mut World, kind: ScenarioKind) {
    let start_population = world.living_count();
    world.scenario = Some(ScenarioState {
        kind,
        status: ScenarioStatus::Active,
        start_population,
        start_forest: forest_cover(world),
        season_index: 0,
        season_starvation: 0,
        clean_seasons: 0,
        sickness_at_start: world.counters.sickness_deaths,
        trades_at_start: world.counters.trades,
        plague_started: false,
        rivals: Vec::new(),
        last_season: world.local_season_at(world.origin.1),
    });
    match kind {
        ScenarioKind::FamineRelief => {
            world.weather = Weather::Drought;
            for cell in world.weather_cells.iter_mut() {
                *cell = Weather::Drought;
            }
            world.weather_hold = world.days_per_season() * 2;
            let radius = if world.is_earth() { 3 } else { 8 };
            let centers = band_centers(world);
            for (x, y) in centers {
                blight(world, (x, y), radius);
            }
        }
        ScenarioKind::PeaceAndTrade => found_towns(world, -40, true),
        ScenarioKind::Pandemic if world.is_earth() => found_towns(world, 30, false),
        _ => {}
    }
    let text = format!("Scenario: {}", kind.title());
    world.log(EventKind::DirectiveIssued, text.clone(), Vec::new(), world.map_center());
    chronicle::record(world, text.clone(), format!("{text} began with {start_population} people"));
}

fn band_centers(world: &World) -> Vec<(u16, u16)> {
    if world.is_earth() {
        return world.bands.clone();
    }
    let mut centers: Vec<(u16, u16)> = Vec::new();
    for citizen in world.citizens.iter().filter(|c| c.alive) {
        let position = citizen.position();
        if centers.iter().all(|c| chebyshev(*c, position) > 12) {
            centers.push(position);
        }
    }
    centers
}

fn blight(world: &mut World, center: (u16, u16), radius: i32) {
    for dy in -radius..=radius {
        for dx in -radius..=radius {
            let x = i32::from(center.0) + dx;
            let y = i32::from(center.1) + dy;
            if world.grid.contains(x, y) && dx * dx + dy * dy <= radius * radius {
                let tile = world.grid.tile_mut(x as u16, y as u16);
                tile.food = 0;
            }
        }
    }
}

fn found_towns(world: &mut World, relation: i32, rivals: bool) {
    if rivals {
        tech::grant(world, Tech::Trade);
    }
    let centers = band_centers(world);
    let reach = if world.is_earth() { 3 } else { 10 };
    let site_radius = if world.is_earth() { 3 } else { 6 };
    let earth = world.is_earth();
    let mut founded: Vec<u32> = Vec::new();
    let mut housed: Vec<usize> = Vec::new();
    for center in centers.into_iter().take(2) {
        let members: Vec<usize> = (0..world.citizens.len())
            .filter(|&i| {
                world.citizens[i].alive
                    && chebyshev(world.citizens[i].position(), center) <= reach
                    && (!earth || !housed.contains(&i))
            })
            .collect();
        housed.extend(members.iter().copied().take(12));
        let mut cluster: Vec<(u32, (u16, u16))> = Vec::new();
        for house in 0..3 {
            let Some(site) = free_site_near(world, center, site_radius) else {
                break;
            };
            let id = world.place_building(BuildingKind::House, site, None);
            cluster.push((id, site));
            for &member in members.iter().skip(house * 4).take(4) {
                world.citizens[member].home = Some(id);
            }
        }
        if cluster.len() < 3 {
            continue;
        }
        let before = world.settlements.len();
        if settlement::found(world, &cluster) && world.settlements.len() > before {
            let id = world.settlements[world.settlements.len() - 1].id;
            if let Some(index) = world.settlement_index(id) {
                world.settlements[index].food = 60;
                world.settlements[index].wood = 40;
                world.settlements[index].stone = 30;
            }
            founded.push(id);
        }
    }
    if founded.len() == 2 {
        set_relation(world, founded[0], founded[1], relation);
    }
    if !rivals {
        return;
    }
    if let Some(state) = world.scenario.as_mut() {
        state.rivals = founded;
    }
}

fn conclude(world: &mut World, status: ScenarioStatus, reason: String) {
    let Some(state) = world.scenario.as_mut() else {
        return;
    };
    state.status = status;
    let title = state.kind.title();
    let (kind, verb) = match status {
        ScenarioStatus::Won => (EventKind::ScenarioWon, "won"),
        _ => (EventKind::ScenarioLost, "lost"),
    };
    let text = format!("Scenario {verb}: {title} ({reason})");
    world.log(kind, text.clone(), Vec::new(), world.map_center());
    chronicle::record(world, format!("{title} {verb}"), text);
}

pub(crate) fn update(world: &mut World) {
    if world.tick % 24 != 10 {
        return;
    }
    let Some(state) = world.scenario.clone() else {
        return;
    };
    if state.status != ScenarioStatus::Active {
        return;
    }
    let tpy = u64::from(world.config.ticks_per_year);
    let years = world.tick / tpy;
    let population = world.living_count();
    let start = state.start_population.max(1);
    let season_index = world.tick / world.season_len();
    if season_index != state.season_index {
        let starved = world.counters.starvation_deaths;
        let season = world.local_season_at(world.origin.1);
        let previous = state.last_season;
        if let Some(s) = world.scenario.as_mut() {
            let clean = starved == s.season_starvation;
            s.clean_seasons = if clean { s.clean_seasons + 1 } else { 0 };
            s.season_starvation = starved;
            s.season_index = season_index;
            s.last_season = season;
        }
        if state.kind == ScenarioKind::ClimateShock && previous == LocalSeason::Winter {
            winter_check(world);
        }
    }
    let Some(state) = world.scenario.clone() else {
        return;
    };
    if state.status != ScenarioStatus::Active {
        return;
    }
    match state.kind {
        ScenarioKind::FamineRelief => {
            if population * 2 < start {
                conclude(world, ScenarioStatus::Lost, "the population halved".to_string());
            } else if state.clean_seasons >= 2 {
                conclude(world, ScenarioStatus::Won, "two seasons without starvation".to_string());
            } else if years >= 3 {
                conclude(world, ScenarioStatus::Lost, "year 3 passed".to_string());
            }
        }
        ScenarioKind::ClimateShock => {
            let homeless = world.citizens.iter().any(|c| c.alive && c.home.is_none());
            if years == 5 && population >= start && !homeless {
                conclude(world, ScenarioStatus::Won, "everyone housed in year 6".to_string());
            } else if years >= 6 {
                conclude(world, ScenarioStatus::Lost, "year 6 ended with people unhoused or lost".to_string());
            }
        }
        ScenarioKind::Pandemic => {
            if !state.plague_started && world.tick >= 10 * 24 {
                shocks::start(world, ShockKind::Plague, 0.7);
                if let Some(s) = world.scenario.as_mut() {
                    s.plague_started = true;
                }
            }
            let deaths = world.counters.sickness_deaths.saturating_sub(state.sickness_at_start);
            if deaths * 10 >= start * 4 {
                conclude(world, ScenarioStatus::Lost, format!("{deaths} died of sickness"));
            } else if state.plague_started && world.shock.is_none() && world.tech.has(Tech::Medicine) && deaths * 5 < start {
                conclude(world, ScenarioStatus::Won, "Medicine discovered and the plague contained".to_string());
            } else if years >= 5 {
                conclude(world, ScenarioStatus::Lost, "year 5 passed".to_string());
            }
        }
        ScenarioKind::LiteracyDrive => {
            let adults: Vec<f32> = world
                .citizens
                .iter()
                .filter(|c| c.alive && c.is_adult(world.config.ticks_per_year))
                .map(|c| crate::citizen::SKILL_KINDS.iter().map(|k| c.skills.get(*k)).fold(0.0, f32::max))
                .collect();
            let skilled = adults.iter().filter(|v| **v >= 50.0).count();
            if world.tech.has(Tech::Writing) && !adults.is_empty() && skilled * 10 >= adults.len() * 6 {
                conclude(world, ScenarioStatus::Won, "Writing and a skilled people".to_string());
            } else if years >= 8 {
                conclude(world, ScenarioStatus::Lost, "year 8 passed".to_string());
            }
        }
        ScenarioKind::EnergyTransition => {
            let cover = forest_cover(world);
            let start_forest = state.start_forest.max(1);
            if cover * 10 < start_forest * 4 {
                conclude(world, ScenarioStatus::Lost, "the forests fell below 40%".to_string());
            } else if world.tech.has(Tech::Electricity) && cover * 10 >= start_forest * 7 {
                conclude(world, ScenarioStatus::Won, "Electricity with the forests standing".to_string());
            } else if years >= 15 {
                conclude(world, ScenarioStatus::Lost, "year 15 passed".to_string());
            }
        }
        ScenarioKind::PeaceAndTrade => {
            if state.rivals.len() < 2 || state.rivals.iter().any(|id| world.settlement(*id).is_none()) {
                conclude(world, ScenarioStatus::Lost, "a settlement was destroyed".to_string());
                return;
            }
            let quiet_since = world.counters.last_conflict_death.unwrap_or(0);
            let trades = world.counters.trades.saturating_sub(state.trades_at_start);
            if world.tick.saturating_sub(quiet_since) >= 5 * tpy && trades >= 8 {
                conclude(world, ScenarioStatus::Won, format!("five quiet years and {trades} trades"));
            }
        }
    }
}

fn winter_check(world: &mut World) {
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    let mut failed = None;
    for id in ids {
        let houses = world.buildings.iter().any(|b| b.kind == BuildingKind::House && b.settlement == Some(id));
        let Some(index) = world.settlement_index(id) else {
            continue;
        };
        if houses {
            world.settlements[index].winters_without_houses = 0;
        } else {
            world.settlements[index].winters_without_houses += 1;
            if world.settlements[index].winters_without_houses >= 2 {
                failed = Some(world.settlements[index].name.clone());
            }
        }
    }
    if let Some(name) = failed {
        conclude(world, ScenarioStatus::Lost, format!("{name} spent two winters without houses"));
    }
}

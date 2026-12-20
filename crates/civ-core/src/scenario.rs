use serde::{Deserialize, Serialize};

use crate::chronicle;
use crate::earth::Cradle;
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
    IndusFloods,
    AndesHeights,
    IslandSeafarers,
    TwoRivers,
    BronzeCollapse,
    StatueIsland,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ScenarioBrief {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<ScenarioKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cradle: Option<Cradle>,
    pub title: String,
    pub question: String,
    pub watch: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub win: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lose: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<ScenarioStatus>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub by_year: Option<u64>,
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
    pub pressure_year: u64,
    pub collapsed: bool,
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
            ScenarioKind::IndusFloods => "The Indus floods",
            ScenarioKind::AndesHeights => "The high Andes",
            ScenarioKind::IslandSeafarers => "Seafarers or stagnation",
            ScenarioKind::TwoRivers => "Two rivers, one floodplain",
            ScenarioKind::BronzeCollapse => "The bronze collapse",
            ScenarioKind::StatueIsland => "The island of statues",
        }
    }

    fn question(self) -> &'static str {
        match self {
            ScenarioKind::FamineRelief => "The fields are blighted and the rain will not come. Can they get through two seasons without anyone starving?",
            ScenarioKind::ClimateShock => "The winters grow longer every year. Will everyone have a roof by Year 6?",
            ScenarioKind::Pandemic => "A plague is coming. Will they find Medicine before it takes four in ten?",
            ScenarioKind::LiteracyDrive => "Can most adults master a craft, with Writing to keep it, by Year 8?",
            ScenarioKind::EnergyTransition => "The forests regrow slowly. Can they reach Electricity with most trees still standing?",
            ScenarioKind::PeaceAndTrade => "Two towns that dislike each other. Can they trade for five quiet years?",
            ScenarioKind::IndusFloods => "The river floods every year, leaving rich silt and sometimes ruin. Will the Indus people learn to write before Year 12?",
            ScenarioKind::AndesHeights => "Thin air, frost and steep slopes. Can a mountain people learn to terrace and feed a city by Year 15?",
            ScenarioKind::IslandSeafarers => "An island of crowded valleys. Will they take to the sea and settle far away, or stay and stagnate?",
            ScenarioKind::TwoRivers => "Two towns share one floodplain and one flood. Will they share the water, or fight for it?",
            ScenarioKind::BronzeCollapse => "In Year 4 the bronze trade collapses: caravans stop and friends become rivals. Who keeps their knowledge?",
            ScenarioKind::StatueIsland => "Every town wants its monument, and monuments eat timber. Will the island keep its forests?",
        }
    }

    fn terms(self) -> (&'static str, &'static str, u64, &'static [&'static str]) {
        match self {
            ScenarioKind::FamineRelief => ("two seasons in a row without a death from hunger", "the population halves, or Year 3 passes", 3, &["Famine events", "food per head", "deaths from starvation"]),
            ScenarioKind::ClimateShock => ("everyone housed in Year 6 with no fewer people", "two winters without houses, or Year 6 ends with people unhoused", 6, &["houses built", "homeless citizens", "winter length"]),
            ScenarioKind::Pandemic => ("Medicine discovered and the plague contained with fewer than one in five dead", "four in ten dead of sickness, or Year 5 passes", 5, &["sickness deaths", "Medicine progress", "quarantines"]),
            ScenarioKind::LiteracyDrive => ("Writing known and six in ten adults skilled", "Year 8 passes", 8, &["Writing", "skilled adults", "teachers and apprentices"]),
            ScenarioKind::EnergyTransition => ("Electricity with seven tenths of the forest standing", "the forest falls below four tenths, or Year 15 passes", 15, &["forest cover", "wood burned", "Electricity progress"]),
            ScenarioKind::PeaceAndTrade => ("five years without a conflict death and eight trades", "either town is destroyed", 0, &["raids and battles", "trades", "relations between the towns"]),
            ScenarioKind::IndusFloods => ("Writing known with no fewer people than at the start", "the population halves, or Year 12 passes", 12, &["the yearly flood", "Writing progress", "food after each flood"]),
            ScenarioKind::AndesHeights => ("a settlement that terraces its fields, with half again as many people", "the population halves, or Year 15 passes", 15, &["frost on the high fields", "Terraces craft", "population"]),
            ScenarioKind::IslandSeafarers => ("Sailing known and a settlement founded 20 tiles from the first camp", "Year 15 passes", 15, &["Sailing progress", "crowded valleys", "new settlements across the water"]),
            ScenarioKind::TwoRivers => ("both towns standing after 10 years, as friends or without a death in battle", "either town is destroyed", 10, &["the shared flood", "grievance and raids", "trade between the towns"]),
            ScenarioKind::BronzeCollapse => ("Bronze and Writing both still known after 12 years", "Bronze is forgotten everywhere, or the population halves", 12, &["the collapse in Year 4", "who still knows Bronze", "trade restarting in Year 6"]),
            ScenarioKind::StatueIsland => ("after 20 years, no fewer people and half the forest standing", "the forest falls below a quarter, or the population halves", 20, &["forest cover", "wonders under way", "timber in the stores"]),
        }
    }
}

fn cradle_question(cradle: Cradle) -> &'static str {
    match cradle {
        Cradle::EastAfrica => "Out of the rift: will they stay by the lakes, or walk out across the world?",
        Cradle::Nile => "The river floods on time every year. Will its people learn to count the days?",
        Cradle::TwoRivers => "Two rivers and little rain: will they dig canals together, or fight over the water?",
        Cradle::Indus => "Floods give and take. Will the Indus people write before they forget?",
        Cradle::YellowRiver => "The yellow river changes its course. Will they tame it, or follow it?",
        Cradle::NigerBend => "Gold and salt meet at the bend. Will trade make them rich, or make them rivals?",
        Cradle::Mesoamerica => "Maize and highlands and no beasts to pull a plough: how far can hands alone carry them?",
        Cradle::Andes => "Thin air and steep slopes: can a mountain people feed a city?",
        Cradle::NewGuinea => "An island of valleys: will they take to the sea, or stay and stagnate?",
    }
}

pub(crate) fn brief(world: &World) -> Option<ScenarioBrief> {
    match world.scenario.as_ref() {
        Some(state) => {
            let (win, lose, by, watch) = state.kind.terms();
            Some(ScenarioBrief {
                kind: Some(state.kind),
                cradle: None,
                title: state.kind.title().to_string(),
                question: state.kind.question().to_string(),
                watch: watch.iter().map(|w| w.to_string()).collect(),
                win: Some(win.to_string()),
                lose: Some(lose.to_string()),
                status: Some(state.status),
                by_year: (by > 0).then_some(by),
            })
        }
        None if world.is_earth() => {
            let cradle = world.config.start.unwrap_or(Cradle::EastAfrica);
            Some(ScenarioBrief {
                kind: None,
                cradle: Some(cradle),
                title: format!("The cradle of {}", cradle.name().trim_start_matches("the ")),
                question: cradle_question(cradle).to_string(),
                watch: vec!["settlements founded".to_string(), "discoveries".to_string(), "the Escape Ladder".to_string()],
                win: None,
                lose: None,
                status: None,
                by_year: None,
            })
        }
        None => None,
    }
}

pub(crate) fn trade_blocked(world: &World) -> bool {
    world.scenario.as_ref().is_some_and(|s| {
        s.kind == ScenarioKind::BronzeCollapse && s.collapsed && world.tick < 5 * u64::from(world.config.ticks_per_year)
    })
}

pub(crate) fn forest_cover(world: &World) -> u32 {
    world.grid.tiles.iter().filter(|t| t.kind == TileKind::Forest).count() as u32
}

pub(crate) fn status(world: &World) -> Option<ScenarioStatus> {
    world.scenario.as_ref().map(|s| s.status)
}

pub(crate) fn wood_regrowth_permille(world: &World) -> u64 {
    match world.scenario.as_ref().map(|s| s.kind) {
        Some(ScenarioKind::EnergyTransition) | Some(ScenarioKind::StatueIsland) => 500,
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
        pressure_year: 0,
        collapsed: false,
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
        ScenarioKind::TwoRivers => keep_towns(world, 0),
        ScenarioKind::BronzeCollapse => {
            keep_towns(world, 25);
            for tech in [Tech::Agriculture, Tech::Pottery, Tech::Trade, Tech::Bronze] {
                tech::grant(world, tech);
            }
        }
        ScenarioKind::StatueIsland => tech::grant(world, Tech::Masonry),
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

fn keep_towns(world: &mut World, relation: i32) {
    let before: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    found_towns(world, relation, false);
    let towns: Vec<u32> = world.settlements.iter().map(|s| s.id).filter(|id| !before.contains(id)).collect();
    if let Some(state) = world.scenario.as_mut() {
        state.rivals = towns;
    }
}

fn pressure(world: &mut World, text: String, at: (u16, u16)) {
    world.log(EventKind::Pressure, text, Vec::new(), at);
}

fn river_near(world: &World, center: (u16, u16), reach: i32) -> Vec<usize> {
    let mut tiles = Vec::new();
    for dy in -reach..=reach {
        for dx in -reach..=reach {
            let x = i32::from(center.0) + dx;
            let y = i32::from(center.1) + dy;
            if world.grid.contains(x, y) {
                let idx = world.grid.idx(x as u16, y as u16);
                if world.grid.flags[idx] & crate::earth::RIVER_FLAG != 0 && world.grid.tiles[idx].kind != TileKind::Water {
                    tiles.push(idx);
                }
            }
        }
    }
    tiles
}

fn pressures(world: &mut World, state: &ScenarioState) {
    let tpy = u64::from(world.config.ticks_per_year);
    let year = world.tick / tpy;
    let day = (world.tick % tpy) / 24;
    let per_year = (tpy / 24).max(4);
    let yearly = day == per_year / 4 && state.pressure_year != year + 1;
    if yearly && let Some(s) = world.scenario.as_mut() {
        s.pressure_year = year + 1;
    }
    let towns: Vec<(u32, String, (u16, u16))> = world.settlements.iter().map(|s| (s.id, s.name.clone(), s.center)).collect();
    match state.kind {
        ScenarioKind::IndusFloods if yearly => {
            for (id, name, center) in towns {
                let silt = river_near(world, center, 8);
                if silt.is_empty() {
                    continue;
                }
                let hard = year % 3 == 2;
                for idx in silt {
                    let tile = &mut world.grid.tiles[idx];
                    tile.food = tile.food.saturating_add(if hard { 5 } else { 20 });
                }
                if hard && let Some(index) = world.settlement_index(id) {
                    let food = world.settlements[index].food;
                    world.settlements[index].food = food - food / 5;
                }
                let text = if hard {
                    format!("The Indus came too high this year: {name} lost a fifth of its stores, but the silt stayed behind")
                } else {
                    format!("The Indus flooded and drew back, leaving rich silt in the fields of {name}")
                };
                pressure(world, text, center);
            }
        }
        ScenarioKind::AndesHeights => {
            for (id, name, center) in towns {
                if crate::crafts::holds(world, id, crate::crafts::Craft::Terraces) {
                    continue;
                }
                if let Some(index) = world.settlement_index(id) {
                    let food = world.settlements[index].food;
                    world.settlements[index].food = food - food / 100;
                }
                if yearly {
                    pressure(world, format!("Frost on the high fields of {name}: without terraces the thin soil washes away"), center);
                }
            }
        }
        ScenarioKind::IslandSeafarers if yearly && year >= 4 && !world.tech.has(Tech::Sailing) => {
            for (id, name, center) in towns {
                if let Some(index) = world.settlement_index(id) {
                    let food = world.settlements[index].food;
                    world.settlements[index].food = food - food / 5;
                    world.settlements[index].awareness = (world.settlements[index].awareness - 5.0).max(0.0);
                }
                pressure(world, format!("The valleys around {name} grow crowded and the soil tired; nobody has learned to sail"), center);
            }
        }
        ScenarioKind::TwoRivers if yearly => {
            for (id, _, _) in &towns {
                if let Some(index) = world.settlement_index(*id) {
                    let food = world.settlements[index].food;
                    world.settlements[index].food = food - food / 10;
                }
            }
            if let [a, b] = state.rivals[..]
                && world.settlement(a).is_some()
                && world.settlement(b).is_some()
            {
                let friends = world.settlement(a).is_some_and(|s| s.relation(b) >= 20);
                if !friends {
                    settlement::adjust_relation(world, a, b, -10);
                }
                let at = world.settlement(a).map_or(world.map_center(), |s| s.center);
                let text = if friends {
                    "The flood spread over the shared plain; the two towns dug the channels together".to_string()
                } else {
                    "The flood spread over the shared plain, and each town blamed the other for the broken channels".to_string()
                };
                pressure(world, text, at);
            }
        }
        ScenarioKind::BronzeCollapse if year >= 3 && !state.collapsed => {
            if let Some(s) = world.scenario.as_mut() {
                s.collapsed = true;
            }
            world.realm.commerce.journeys.clear();
            for i in 0..state.rivals.len() {
                for j in (i + 1)..state.rivals.len() {
                    set_relation(world, state.rivals[i], state.rivals[j], -30);
                }
            }
            world.weather = Weather::Drought;
            for cell in world.weather_cells.iter_mut() {
                *cell = Weather::Drought;
            }
            world.weather_hold = world.days_per_season() * 2;
            let at = towns.first().map_or(world.map_center(), |(_, _, c)| *c);
            pressure(world, "The bronze trade collapsed: the caravans stopped, the tin never came, and old friends turned to grievance".to_string(), at);
        }
        ScenarioKind::StatueIsland => {
            for (id, name, center) in towns {
                let building = world.lore.wonders.iter().any(|w| w.settlement == Some(id) && w.completed.is_none() && w.ruined.is_none());
                if building && let Some(index) = world.settlement_index(id) {
                    world.settlements[index].wood = world.settlements[index].wood.saturating_sub(2);
                }
                if yearly {
                    let cover = forest_cover(world);
                    if cover * 10 < state.start_forest * 6 {
                        pressure(world, format!("The last tall trees fell on the hills of {name} to roll the great stones"), center);
                    }
                }
            }
        }
        _ => {}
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
    pressures(world, &state);
    let Some(state) = world.scenario.clone() else {
        return;
    };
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
                conclude(world, ScenarioStatus::Won, format!("five quiet years and {}", crate::text::count(u64::from(trades), "trade", "trades")));
            }
        }
        ScenarioKind::IndusFloods => {
            if population * 2 < start {
                conclude(world, ScenarioStatus::Lost, "the population halved".to_string());
            } else if world.tech.has(Tech::Writing) && population >= start {
                conclude(world, ScenarioStatus::Won, "the Indus wrote down its floods".to_string());
            } else if years >= 12 {
                conclude(world, ScenarioStatus::Lost, "Year 12 passed without Writing".to_string());
            }
        }
        ScenarioKind::AndesHeights => {
            let terraced = world.settlements.iter().any(|s| crate::crafts::holds(world, s.id, crate::crafts::Craft::Terraces));
            if population * 2 < start {
                conclude(world, ScenarioStatus::Lost, "the population halved".to_string());
            } else if terraced && population * 2 >= start * 3 {
                conclude(world, ScenarioStatus::Won, "the slopes are terraced and the people half again as many".to_string());
            } else if years >= 15 {
                conclude(world, ScenarioStatus::Lost, "Year 15 passed".to_string());
            }
        }
        ScenarioKind::IslandSeafarers => {
            let far = world.settlements.iter().any(|s| chebyshev(s.center, world.origin) >= 20);
            if world.tech.has(Tech::Sailing) && far {
                conclude(world, ScenarioStatus::Won, "they took to the sea and settled far away".to_string());
            } else if years >= 15 {
                conclude(world, ScenarioStatus::Lost, "Year 15 passed and they stayed in their valleys".to_string());
            }
        }
        ScenarioKind::TwoRivers => {
            if state.rivals.len() < 2 || state.rivals.iter().any(|id| world.settlement(*id).is_none()) {
                conclude(world, ScenarioStatus::Lost, "a town on the floodplain was destroyed".to_string());
            } else if years >= 10 {
                let friends = world.settlement(state.rivals[0]).is_some_and(|s| s.relation(state.rivals[1]) >= 20);
                let peaceful = world.counters.last_conflict_death.is_none();
                if friends || peaceful {
                    conclude(world, ScenarioStatus::Won, "both towns stand and share the water".to_string());
                } else {
                    conclude(world, ScenarioStatus::Lost, "they stand, but they fought for the water".to_string());
                }
            }
        }
        ScenarioKind::BronzeCollapse => {
            let bronze = world.settlements.iter().any(|s| crate::settlement::settlement_knows(world, s.id, Tech::Bronze));
            if population * 2 < start {
                conclude(world, ScenarioStatus::Lost, "the population halved".to_string());
            } else if years >= 4 && !bronze {
                conclude(world, ScenarioStatus::Lost, "Bronze was forgotten everywhere".to_string());
            } else if years >= 12 {
                if bronze && world.tech.has(Tech::Writing) {
                    conclude(world, ScenarioStatus::Won, "they kept Bronze and wrote it down".to_string());
                } else {
                    conclude(world, ScenarioStatus::Lost, "Year 12 passed without Bronze and Writing together".to_string());
                }
            }
        }
        ScenarioKind::StatueIsland => {
            let cover = forest_cover(world);
            let start_forest = state.start_forest.max(1);
            if cover * 4 < start_forest || population * 2 < start {
                conclude(world, ScenarioStatus::Lost, "the forest fell, and the island could not feed its people".to_string());
            } else if years >= 20 {
                if population >= start && cover * 2 >= start_forest {
                    conclude(world, ScenarioStatus::Won, "the statues stand and so do the trees".to_string());
                } else {
                    conclude(world, ScenarioStatus::Lost, "Year 20 came with too few trees or people".to_string());
                }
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

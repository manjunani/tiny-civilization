use serde::{Deserialize, Serialize};

use crate::earth::{POLAR, TROPIC, WEATHER_CELLS};
use crate::events::EventKind;
use crate::rng::{Rng, hash3};
use crate::scenario;
use crate::shocks;
use crate::terrain::{RIPE, RIVER_FOOD_CAP, TileKind};
use crate::world::World;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Season {
    Spring,
    Summer,
    Autumn,
    Winter,
}

impl Season {
    pub(crate) fn from_index(index: u64) -> Season {
        match index % 4 {
            0 => Season::Spring,
            1 => Season::Summer,
            2 => Season::Autumn,
            _ => Season::Winter,
        }
    }

    fn index(self) -> u64 {
        match self {
            Season::Spring => 0,
            Season::Summer => 1,
            Season::Autumn => 2,
            Season::Winter => 3,
        }
    }

    pub(crate) fn as_local(self) -> LocalSeason {
        match self {
            Season::Spring => LocalSeason::Spring,
            Season::Summer => LocalSeason::Summer,
            Season::Autumn => LocalSeason::Autumn,
            Season::Winter => LocalSeason::Winter,
        }
    }

    pub(crate) fn local(self, latitude: Option<f32>) -> LocalSeason {
        let Some(latitude) = latitude else {
            return self.as_local();
        };
        if latitude.abs() <= TROPIC {
            let northern_wet = matches!(self, Season::Summer | Season::Autumn);
            let wet = if latitude >= 0.0 { northern_wet } else { !northern_wet };
            return if wet { LocalSeason::Wet } else { LocalSeason::Dry };
        }
        let shifted = Season::from_index(self.index() + if latitude < 0.0 { 2 } else { 0 });
        if latitude.abs() > POLAR && matches!(shifted, Season::Spring | Season::Autumn) {
            LocalSeason::Winter
        } else {
            shifted.as_local()
        }
    }

    pub(crate) fn label(self) -> &'static str {
        self.as_local().label()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum LocalSeason {
    Spring,
    Summer,
    Autumn,
    Winter,
    Wet,
    Dry,
}

impl LocalSeason {
    fn regrowth_permille(self) -> u64 {
        match self {
            LocalSeason::Spring => 1200,
            LocalSeason::Summer => 1000,
            LocalSeason::Autumn => 700,
            LocalSeason::Winter => 100,
            LocalSeason::Wet => 1200,
            LocalSeason::Dry => 650,
        }
    }

    fn farm_permille(self) -> u64 {
        match self {
            LocalSeason::Spring => 1000,
            LocalSeason::Summer => 1100,
            LocalSeason::Autumn => 800,
            LocalSeason::Winter => 0,
            LocalSeason::Wet => 1100,
            LocalSeason::Dry => 750,
        }
    }

    pub(crate) fn label(self) -> &'static str {
        match self {
            LocalSeason::Spring => "Spring",
            LocalSeason::Summer => "Summer",
            LocalSeason::Autumn => "Autumn",
            LocalSeason::Winter => "Winter",
            LocalSeason::Wet => "Wet",
            LocalSeason::Dry => "Dry",
        }
    }

    pub(crate) fn begins(self) -> &'static str {
        match self {
            LocalSeason::Spring => "Spring begins",
            LocalSeason::Summer => "Summer begins",
            LocalSeason::Autumn => "Autumn begins",
            LocalSeason::Winter => "Winter begins",
            LocalSeason::Wet => "The wet season begins",
            LocalSeason::Dry => "The dry season begins",
        }
    }

    pub(crate) fn is_tropical(self) -> bool {
        matches!(self, LocalSeason::Wet | LocalSeason::Dry)
    }

    fn distribution(self) -> [(Weather, u32); 5] {
        let weights = match self {
            LocalSeason::Spring => [550, 330, 90, 30, 0],
            LocalSeason::Summer => [560, 160, 100, 180, 0],
            LocalSeason::Autumn => [500, 300, 150, 50, 0],
            LocalSeason::Winter => [350, 80, 120, 0, 450],
            LocalSeason::Wet => [420, 400, 150, 30, 0],
            LocalSeason::Dry => [560, 80, 60, 300, 0],
        };
        [
            (Weather::Clear, weights[0]),
            (Weather::Rain, weights[1]),
            (Weather::Storm, weights[2]),
            (Weather::Drought, weights[3]),
            (Weather::Snow, weights[4]),
        ]
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Weather {
    Clear,
    Rain,
    Storm,
    Drought,
    Snow,
}

impl Weather {
    fn regrowth_permille(self) -> u64 {
        match self {
            Weather::Clear => 1000,
            Weather::Rain => 1500,
            Weather::Storm => 800,
            Weather::Drought => 20,
            Weather::Snow => 50,
        }
    }

    fn farm_permille(self) -> u64 {
        match self {
            Weather::Clear => 1000,
            Weather::Rain => 1400,
            Weather::Storm => 700,
            Weather::Drought => 30,
            Weather::Snow => 0,
        }
    }

    pub(crate) fn label(self) -> &'static str {
        match self {
            Weather::Clear => "clear skies",
            Weather::Rain => "rain",
            Weather::Storm => "a storm",
            Weather::Drought => "drought",
            Weather::Snow => "snow",
        }
    }

    fn stay_probability(self, season: LocalSeason) -> f32 {
        match (self, season) {
            (Weather::Snow, LocalSeason::Winter) => 0.65,
            (Weather::Snow, _) => 0.0,
            (Weather::Drought, LocalSeason::Summer) => 0.82,
            (Weather::Drought, LocalSeason::Winter) => 0.3,
            (Weather::Drought, LocalSeason::Dry) => 0.75,
            (Weather::Drought, _) => 0.6,
            (Weather::Clear, _) => 0.6,
            (Weather::Rain, LocalSeason::Wet) => 0.6,
            (Weather::Rain, _) => 0.5,
            (Weather::Storm, _) => 0.3,
        }
    }
}

fn next_weather(rng: &mut Rng, current: Weather, season: LocalSeason) -> Option<Weather> {
    if rng.unit() < current.stay_probability(season) {
        return None;
    }
    let distribution = season.distribution();
    let total: u32 = distribution.iter().map(|(_, weight)| *weight).sum();
    let mut roll = rng.below(total);
    let mut next = current;
    for (weather, weight) in distribution {
        if roll < weight {
            next = weather;
            break;
        }
        roll -= weight;
    }
    (next != current).then_some(next)
}

fn log_weather_change(world: &mut World, current: Weather, next: Weather) {
    let notable = matches!(next, Weather::Drought | Weather::Storm | Weather::Snow) || current == Weather::Drought;
    if notable {
        let text = if current == Weather::Drought {
            format!("The drought broke; now {}", next.label())
        } else {
            format!("The weather turned to {}", next.label())
        };
        world.log(EventKind::WeatherChange, text, Vec::new(), world.map_center());
    }
}

pub(crate) fn update(world: &mut World) {
    let tick = world.tick;
    let season_len = world.season_len();
    if tick % season_len == 0 {
        world.election_due = true;
        world.trade_due = true;
        world.grid.rest_fallow();
        let season = world.season_at(tick);
        if season != world.season {
            let previous = world.season;
            world.season = season;
            if world.is_earth() {
                if world.weather_hold == 0 {
                    for cell in 0..WEATHER_CELLS {
                        if world.cell_season(cell) == LocalSeason::Winter {
                            world.weather_cells[cell] = Weather::Snow;
                        }
                    }
                    world.weather = world.weather_cells[world.focus_cell()];
                }
            } else if season == Season::Winter && world.weather != Weather::Snow && world.weather_hold == 0 {
                world.weather = Weather::Snow;
            }
            let year = world.year();
            let focus = world.focus();
            let before = previous.local(world.grid.latitude(focus.1));
            let after = world.local_season_at(focus.1);
            if !world.is_earth() || after != before {
                let text = format!("{} (year {})", after.begins(), year);
                world.log(EventKind::Season, text, Vec::new(), focus);
            }
        }
    }
    if tick % 24 == 0 {
        if world.is_earth() {
            roll_cells(world);
        } else {
            roll_weather(world);
        }
    }
    regrow(world);
}

fn roll_weather(world: &mut World) {
    if world.weather_hold > 0 {
        world.weather_hold -= 1;
        return;
    }
    let current = world.weather;
    let season = world.season.as_local();
    let Some(next) = next_weather(&mut world.rng, current, season) else {
        return;
    };
    world.weather = next;
    log_weather_change(world, current, next);
}

fn roll_cells(world: &mut World) {
    if world.weather_hold > 0 {
        world.weather_hold -= 1;
        return;
    }
    let focus = world.focus_cell();
    let before = world.weather_cells[focus];
    for cell in 0..WEATHER_CELLS {
        let season = world.cell_season(cell);
        let current = world.weather_cells[cell];
        if let Some(next) = next_weather(&mut world.rng, current, season) {
            world.weather_cells[cell] = next;
        }
    }
    let after = world.weather_cells[focus];
    world.weather = after;
    if after != before {
        log_weather_change(world, before, after);
    }
}

fn roll_permille(seed: u64, idx: usize, tick: u64, salt: u64, chance_per_100k: u64) -> bool {
    hash3(seed ^ salt, idx as u64, tick) % 100_000 < chance_per_100k
}

#[derive(Clone, Copy, Debug)]
struct Growth {
    factor: u64,
    wood_factor: u64,
    farm_step: u16,
    river_farm_step: u16,
    withering: bool,
}

fn growth(world: &World, season: LocalSeason, weather: Weather, shock: u64) -> Growth {
    let factor = season.regrowth_permille() * weather.regrowth_permille() / 1000 * shock / 1000;
    let farm_factor = season.farm_permille() * weather.farm_permille() / 1000 * shock / 1000;
    let wood_factor = factor * scenario::wood_regrowth_permille(world) / 1000;
    let river_weather = if weather == Weather::Drought { (1000 + weather.farm_permille()) / 2 } else { weather.farm_permille() };
    let river_factor = season.farm_permille() * river_weather / 1000 * shock / 1000;
    Growth {
        factor,
        wood_factor,
        farm_step: (8 * 45 * farm_factor / 1000) as u16,
        river_farm_step: (8 * 45 * river_factor / 1000) as u16,
        withering: weather == Weather::Drought,
    }
}

fn regrow(world: &mut World) {
    let tick = world.tick;
    let seed = world.config.seed;
    let shock = shocks::regrowth_permille(world);
    let width = world.grid.width;
    let height = world.grid.height;
    let earth = world.is_earth();
    let first_row = (tick % 8) as u16;
    let island_growth = growth(world, world.season.as_local(), world.weather, shock);
    let mut reforest = Vec::new();
    for y in (first_row..height).step_by(8) {
        let row_growth: Vec<Growth> = if earth {
            let season = world.local_season_at(y);
            (0..crate::earth::WEATHER_COLUMNS as u16)
                .map(|column| {
                    let x = column * width / crate::earth::WEATHER_COLUMNS as u16;
                    growth(world, season, world.weather_at((x, y)), shock)
                })
                .collect()
        } else {
            vec![island_growth]
        };
        for x in 0..width {
            let g = if earth { row_growth[usize::from(x) * row_growth.len() / usize::from(width)] } else { row_growth[0] };
            let factor = g.factor;
            let wood_factor = g.wood_factor;
            let withering = g.withering;
            let idx = world.grid.idx(x, y);
            let river = world.grid.flags[idx] & crate::earth::RIVER_FLAG != 0;
            let tile = &mut world.grid.tiles[idx];
            match tile.kind {
                TileKind::Grass => {
                    if tile.food < tile.scaled_cap(8) && roll_permille(seed, idx, tick, 1, 12 * factor) {
                        tile.food += 1;
                    }
                    if withering && tile.food > 0 && roll_permille(seed, idx, tick, 8, 20_000) {
                        tile.food -= 1;
                    }
                    if world.building_at[idx] == 0 && roll_permille(seed, idx, tick, 2, 20 * wood_factor / 1000) {
                        reforest.push(idx);
                    }
                }
                TileKind::Forest => {
                    if tile.food < tile.scaled_cap(12) && roll_permille(seed, idx, tick, 3, 10 * factor) {
                        tile.food += 1;
                    }
                    if withering && tile.food > 0 && roll_permille(seed, idx, tick, 9, 10_000) {
                        tile.food -= 1;
                    }
                    if tile.wood < tile.scaled_cap(60) && roll_permille(seed, idx, tick, 4, 8 * wood_factor) {
                        tile.wood += 1;
                    }
                }
                TileKind::Sand => {
                    if river {
                        if tile.food < tile.scaled_cap(RIVER_FOOD_CAP) && roll_permille(seed, idx, tick, 5, 12 * factor) {
                            tile.food += 1;
                        }
                    } else if tile.food < 2 && roll_permille(seed, idx, tick, 5, 5 * factor) {
                        tile.food += 1;
                    }
                }
                TileKind::Hills => {
                    if tile.food < 3 && roll_permille(seed, idx, tick, 6, 5 * factor) {
                        tile.food += 1;
                    }
                    if tile.stone < 50 && roll_permille(seed, idx, tick, 7, 3000) {
                        tile.stone += 1;
                    }
                }
                TileKind::Farm => {
                    let step = if river { g.river_farm_step } else { g.farm_step };
                    if tile.growth > 0 && tile.growth < RIPE {
                        tile.growth = tile.growth.saturating_add(step).min(RIPE);
                    }
                }
                TileKind::Tundra => {
                    if tile.food < tile.scaled_cap(3) && roll_permille(seed, idx, tick, 10, 4 * factor) {
                        tile.food += 1;
                    }
                }
                TileKind::Jungle => {
                    if tile.food < tile.scaled_cap(14) && roll_permille(seed, idx, tick, 11, 12 * factor) {
                        tile.food += 1;
                    }
                    if withering && tile.food > 0 && roll_permille(seed, idx, tick, 12, 10_000) {
                        tile.food -= 1;
                    }
                    if tile.wood < tile.scaled_cap(60) && roll_permille(seed, idx, tick, 13, 8 * wood_factor) {
                        tile.wood += 1;
                    }
                }
                TileKind::Water | TileKind::Mountain | TileKind::Shallows => {}
            }
        }
    }
    for idx in reforest {
        let (x, y) = world.grid.xy(idx);
        let next_to_forest = [(0i32, -1i32), (1, 0), (0, 1), (-1, 0)].iter().any(|(dx, dy)| {
            let nx = i32::from(x) + dx;
            let ny = i32::from(y) + dy;
            world.grid.contains(nx, ny) && world.grid.tile(nx as u16, ny as u16).kind == TileKind::Forest
        });
        if next_to_forest {
            world.grid.set_kind(idx, TileKind::Forest);
            let tile = &mut world.grid.tiles[idx];
            tile.wood = 8;
            tile.food = tile.food.min(4);
        }
    }
}

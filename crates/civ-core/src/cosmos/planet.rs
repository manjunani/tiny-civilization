use super::energy::{EnergySource, pow10_milli, ratio_milli};
use super::view::{Climber, Detail, LinkKind, PlanetLink, PlanetView};
use crate::chronicle;
use crate::citizen::chebyshev;
use crate::environment::Weather;
use crate::events::EventKind;
use crate::rng::hash3;
use crate::settlement::{BuildingKind, members_of};
use crate::tech::Tech;
use crate::terrain::TileKind;
use crate::world::World;

pub(crate) const PREINDUSTRIAL_CARBON_MILLI: u32 = 280_000;
pub(crate) const CRISIS_MILLI_C: i32 = 2_000;
pub(crate) const CRISIS_OVER_MILLI_C: i32 = 1_500;
pub(crate) const EFFECTS_MILLI_C: i32 = 500;
pub(crate) const FLOOD_MILLI_C: i32 = 1_000;
pub(crate) const FLOOD_CAP: u32 = 24;
pub(crate) const MIRROR_GRID_MILLI: u16 = 300;
const DRIVE_CAP: u32 = 100_000;
const FREE_GROWTH_PERMILLE: u32 = 120;
const GRID_RATE: u32 = 8;
const CLEAN_RATE: u32 = 3;
const MIRROR_RATE: u64 = 4_000;
const GENERATOR_CARBON_MILLI: u32 = 4;
const GRID_CARBON: u64 = 1_600;
const SEQUESTER_RATE: u32 = 2;
const WEATHER_SALT: u64 = 0x434C_494D;
const FLOOD_SALT: u64 = 0x464C_4F4F;

#[derive(Clone, Debug)]
pub(crate) struct Planet {
    pub singularity_seen: bool,
    pub drive: u32,
    pub free_drive: u32,
    pub grid_micro: u32,
    pub clean_micro: u32,
    pub mirror_micro: u64,
    pub carbon_milli: u32,
    pub crisis: bool,
    pub flooded: u32,
    pub plateau: bool,
    pub aligned: bool,
}

impl Default for Planet {
    fn default() -> Planet {
        Planet {
            singularity_seen: false,
            drive: 0,
            free_drive: 0,
            grid_micro: 0,
            clean_micro: 0,
            mirror_micro: 0,
            carbon_milli: PREINDUSTRIAL_CARBON_MILLI,
            crisis: false,
            flooded: 0,
            plateau: false,
            aligned: false,
        }
    }
}

impl Planet {
    pub fn warming_milli_c(&self) -> i32 {
        (self.carbon_milli.saturating_sub(PREINDUSTRIAL_CARBON_MILLI) / 100) as i32
    }

    pub fn clean_milli(&self) -> u16 {
        (self.clean_micro / 1000).min(1000) as u16
    }

    pub fn built_grid_milli(&self) -> u16 {
        (self.grid_micro / 1000).min(1000) as u16
    }

    pub fn mirrors(&self) -> u32 {
        (self.mirror_micro / 1_000_000) as u32
    }

    pub fn carbon_ppm(&self) -> u32 {
        self.carbon_milli / 1000
    }

    pub fn hash_into(&self, hash: u64) -> u64 {
        let mut hash = hash3(hash, u64::from(self.drive) << 32 | u64::from(self.free_drive), u64::from(self.singularity_seen));
        hash = hash3(hash, u64::from(self.grid_micro) << 32 | u64::from(self.clean_micro), self.mirror_micro);
        hash3(hash, u64::from(self.carbon_milli) << 8 | u64::from(self.crisis), u64::from(self.flooded))
    }
}

pub(crate) fn relay_share_milli(world: &World) -> u16 {
    ratio_milli(world.ladder.relay.len() as u64, world.settlements.len() as u64)
}

pub(crate) fn grid_share_milli(world: &World) -> u16 {
    relay_share_milli(world).max(world.cosmos.planet.built_grid_milli())
}

pub(crate) fn update(world: &mut World) {
    let machine = world.machine.as_ref().map(|m| (m.singularity_tick.is_some(), m.working(), m.capability, m.aligned()));
    let breakout = world.ladder.escape_route == Some(crate::machine::EscapeRoute::Breakout);
    let planet = &mut world.cosmos.planet;
    let mut drive = 0u32;
    match machine {
        Some((true, true, capability, aligned)) => {
            planet.singularity_seen = true;
            planet.aligned = aligned;
            drive = (capability.clamp(0.0, 1000.0) * 100.0) as u32;
        }
        Some((true, false, capability, _)) => {
            planet.singularity_seen = true;
            if planet.free_drive == 0 {
                planet.free_drive = ((capability.clamp(0.0, 1000.0) * 100.0) as u32).max(100);
            }
        }
        _ => {}
    }
    if planet.free_drive > 0 {
        planet.free_drive = (planet.free_drive + planet.free_drive * FREE_GROWTH_PERMILLE / 1000).min(DRIVE_CAP);
        drive = drive.max(planet.free_drive);
    }
    planet.drive = drive.min(DRIVE_CAP);
    planet.plateau = planet.singularity_seen && planet.drive == 0;
    let climber = if breakout || planet.free_drive > 0 {
        Climber::Machine
    } else if planet.singularity_seen {
        Climber::Concord
    } else {
        Climber::Humans
    };
    world.cosmos.climber = climber;
    world.cosmos.route = world.ladder.escape_route;
    grow(world);
    carbon(world);
    crisis(world);
    weather(world);
    flood(world);
}

fn grow(world: &mut World) {
    let planet = &mut world.cosmos.planet;
    let drive = planet.drive;
    if drive == 0 {
        return;
    }
    let halted = planet.crisis;
    if !halted {
        planet.grid_micro = (planet.grid_micro + drive * GRID_RATE / 100).min(1_000_000);
    }
    let clean_rate = if planet.aligned && world.cosmos.climber == Climber::Concord { CLEAN_RATE * 2 } else { CLEAN_RATE };
    let clean_rate = if planet.crisis { clean_rate * 3 } else { clean_rate };
    planet.clean_micro = (planet.clean_micro + drive * clean_rate / 100).min(1_000_000);
    if planet.built_grid_milli() >= MIRROR_GRID_MILLI && !halted {
        planet.mirror_micro = (planet.mirror_micro + u64::from(drive) * MIRROR_RATE / 100).min(4_000_000_000);
    }
}

fn carbon(world: &mut World) {
    let generators = world.settlements.iter().filter(|s| s.generator_powered).count() as u32;
    let grid = u64::from(world.cosmos.planet.built_grid_milli());
    let clean = u64::from(world.cosmos.planet.clean_milli());
    let planet = &mut world.cosmos.planet;
    let emitted = generators * GENERATOR_CARBON_MILLI + (grid * (1000 - clean) * GRID_CARBON / 1_000_000) as u32;
    let sequestered = u32::from(planet.clean_milli().saturating_sub(600)) * SEQUESTER_RATE;
    planet.carbon_milli = (planet.carbon_milli + emitted).saturating_sub(sequestered).max(PREINDUSTRIAL_CARBON_MILLI);
}

fn crisis(world: &mut World) {
    let warming = world.cosmos.planet.warming_milli_c();
    if !world.cosmos.planet.crisis && warming >= CRISIS_MILLI_C {
        world.cosmos.planet.crisis = true;
        let text = format!(
            "Climate crisis: the planet has warmed {}.{} degrees; the grid stops growing until clean power catches up",
            warming / 1000,
            (warming % 1000) / 100
        );
        super::log(world, EventKind::ClimateCrisis, text.clone());
        chronicle::record(world, "Climate crisis".to_string(), text);
    } else if world.cosmos.planet.crisis && warming < CRISIS_OVER_MILLI_C {
        world.cosmos.planet.crisis = false;
        let text = "The climate crisis eased: clean power brought the warming down".to_string();
        chronicle::record(world, "The crisis eased".to_string(), text);
    }
}

fn weather(world: &mut World) {
    let warming = world.cosmos.planet.warming_milli_c();
    if warming < EFFECTS_MILLI_C {
        return;
    }
    let chance = ((warming - EFFECTS_MILLI_C) / 20) as u64;
    let day = world.tick / 24;
    let roll = hash3(world.config.seed ^ WEATHER_SALT, day, 0) % 1000;
    if roll >= chance {
        return;
    }
    let summer = matches!(world.season, crate::environment::Season::Summer);
    let weather = if summer { Weather::Drought } else { Weather::Storm };
    if world.is_earth() {
        let cell = (hash3(world.config.seed ^ WEATHER_SALT, day, 1) % world.weather_cells.len().max(1) as u64) as usize;
        if let Some(slot) = world.weather_cells.get_mut(cell) {
            *slot = weather;
        }
        if cell == world.focus_cell() {
            world.weather = weather;
        }
    } else {
        world.weather = weather;
    }
}

pub(crate) fn crop_factor(world: &World, y: u16) -> f32 {
    let warming = world.cosmos.planet.warming_milli_c();
    if warming < EFFECTS_MILLI_C {
        return 1.0;
    }
    let heat = (warming - EFFECTS_MILLI_C) as f32 / 1000.0;
    match world.grid.latitude(y) {
        Some(latitude) => {
            let latitude = latitude.abs();
            if latitude < 25.0 {
                (1.0 - 0.12 * heat).max(0.6)
            } else if latitude > 45.0 {
                (1.0 + 0.06 * heat).min(1.2)
            } else {
                (1.0 - 0.03 * heat).max(0.8)
            }
        }
        None => (1.0 - 0.05 * heat).max(0.7),
    }
}

fn flood(world: &mut World) {
    let warming = world.cosmos.planet.warming_milli_c();
    if warming < FLOOD_MILLI_C {
        return;
    }
    let target = ((warming - FLOOD_MILLI_C) / 100).max(1) as u32;
    if world.cosmos.planet.flooded >= target.min(FLOOD_CAP) {
        return;
    }
    let count = world.grid.tiles.len();
    if count == 0 {
        return;
    }
    let start = (hash3(world.config.seed ^ FLOOD_SALT, world.tick / 24, 0) % count as u64) as usize;
    for step in 0..count {
        let idx = (start + step * 7919) % count;
        if !floodable(world, idx) {
            continue;
        }
        world.grid.set_kind(idx, TileKind::Shallows);
        let tile = &mut world.grid.tiles[idx];
        tile.food = 0;
        tile.wood = 0;
        tile.growth = 0;
        world.cosmos.planet.flooded += 1;
        let (x, y) = world.grid.xy(idx);
        if world.cosmos.planet.flooded == 1 {
            let text = format!("The sea rose over the shore at ({x}, {y})");
            world.log(EventKind::ClimateCrisis, text, Vec::new(), (x, y));
        }
        return;
    }
}

fn floodable(world: &World, idx: usize) -> bool {
    let tile = &world.grid.tiles[idx];
    if !matches!(tile.kind, TileKind::Sand | TileKind::Grass) || world.building_at[idx] != 0 {
        return false;
    }
    let (x, y) = world.grid.xy(idx);
    let mut coast = false;
    for (dx, dy) in [(-1i32, 0i32), (1, 0), (0, -1), (0, 1)] {
        let nx = i32::from(x) + dx;
        let ny = i32::from(y) + dy;
        if world.grid.contains(nx, ny) && world.grid.tile(nx as u16, ny as u16).kind == TileKind::Water {
            coast = true;
        }
    }
    coast && !world.citizens.iter().any(|c| c.alive && (c.x, c.y) == (x, y))
}

pub(crate) fn daily_sources(world: &mut World) {
    let mut notes: Vec<(Option<u32>, EnergySource, u64)> = Vec::new();
    let earth = world.is_earth();
    for settlement in &world.settlements {
        let members = members_of(world, settlement.id).len() as u64;
        let knows = |tech: Tech| settlement.knowledge.known.has(tech);
        let houses = world.buildings.iter().filter(|b| b.kind == BuildingKind::House && b.settlement == Some(settlement.id)).count() as u64;
        let cold = world.is_cold_at(settlement.center);
        let mut wood = if cold { houses } else { houses / 3 };
        if knows(Tech::Pottery) {
            wood += members / 6;
        }
        if knows(Tech::Bronze) {
            wood += members / 2;
        }
        let mut wind = 0;
        if knows(Tech::Mathematics) {
            wind += members / 4;
        }
        if knows(Tech::Engineering) {
            wind += members / 2;
        }
        if earth && knows(Tech::Sailing) {
            wind += members / 40;
        }
        let towers = world.buildings.iter().filter(|b| b.kind == BuildingKind::Tower && b.settlement == Some(settlement.id)).count() as u64;
        let relay = world.ladder.relay.contains(&settlement.id);
        let compute = world.machine.as_ref().is_some_and(|m| m.working() && m.settlement == settlement.id) && settlement.generator_powered;
        let grid = if relay { 1 + towers } else { 0 } + u64::from(compute);
        notes.push((Some(settlement.id), EnergySource::Wood, wood));
        notes.push((Some(settlement.id), EnergySource::WindWater, wind));
        notes.push((Some(settlement.id), EnergySource::Grid, grid));
    }
    let planet = &world.cosmos.planet;
    if planet.singularity_seen {
        notes.push((None, EnergySource::Machine, u64::from(planet.drive)));
        notes.push((None, EnergySource::Grid, u64::from(planet.built_grid_milli()) * 2));
        notes.push((None, EnergySource::Mirrors, u64::from(planet.mirrors())));
    }
    for (settlement, source, units) in notes {
        if units > 0 {
            super::note(world, settlement, source, units);
        }
    }
}

pub(crate) fn links(world: &World) -> Vec<PlanetLink> {
    let mut links: Vec<PlanetLink> = Vec::new();
    let relay = &world.ladder.relay;
    for pair in relay.windows(2) {
        links.push(PlanetLink { a: pair[0], b: pair[1], kind: LinkKind::Relay });
    }
    let nearest = |id: u32, center: (u16, u16)| {
        world
            .settlements
            .iter()
            .filter(|other| other.id != id)
            .min_by_key(|other| (chebyshev(other.center, center), other.id))
            .map(|other| other.id)
    };
    for settlement in &world.settlements {
        let towered = world.buildings.iter().any(|b| b.kind == BuildingKind::Tower && b.settlement == Some(settlement.id));
        if towered && !relay.contains(&settlement.id) {
            if let Some(other) = nearest(settlement.id, settlement.center) {
                links.push(PlanetLink { a: settlement.id, b: other, kind: LinkKind::Tower });
            }
        }
    }
    let built = usize::from(world.cosmos.planet.built_grid_milli()) * world.settlements.len() / 1000;
    for settlement in world.settlements.iter().take(built) {
        if links.iter().any(|link| link.a == settlement.id || link.b == settlement.id) {
            continue;
        }
        if let Some(other) = nearest(settlement.id, settlement.center) {
            links.push(PlanetLink { a: settlement.id, b: other, kind: LinkKind::Grid });
        }
    }
    links.truncate(64);
    links
}

pub(crate) fn live_view(world: &World, detail: Detail) -> PlanetView {
    let k = world.cosmos.k_milli();
    PlanetView {
        detail,
        population: population_at(world.living_count(), k),
        grid_share_milli: grid_share_milli(world),
        clean_milli: world.cosmos.planet.clean_milli(),
        carbon_ppm: world.cosmos.planet.carbon_ppm(),
        warming_milli_c: world.cosmos.planet.warming_milli_c(),
        flooded_tiles: world.cosmos.planet.flooded,
        mirrors: world.cosmos.planet.mirrors(),
        links: if detail == Detail::Full { links(world) } else { Vec::new() },
    }
}

pub(crate) fn population_at(living: u32, k_milli: i32) -> u64 {
    u64::from(living).saturating_mul(pow10_milli(k_milli.clamp(0, 1200) * 8))
}

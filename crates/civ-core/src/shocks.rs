use serde::{Deserialize, Serialize};

use crate::chronicle;
use crate::citizen::MemoryKind;
use crate::events::EventKind;
use crate::settlement::{self, BuildingKind, Rule, members_of};
use crate::social::population_ceiling;
use crate::tech::Tech;
use crate::terrain::TileKind;
use crate::world::World;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum ShockKind {
    Plague,
    CropFailure,
    HardWinter,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShockView {
    pub kind: ShockKind,
    pub severity: u8,
    pub until_tick: u64,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct ShockState {
    pub kind: ShockKind,
    pub severity: f32,
    pub until_tick: u64,
    pub started_tick: u64,
    pub great: bool,
}

impl ShockKind {
    fn label(self) -> &'static str {
        match self {
            ShockKind::Plague => "A plague",
            ShockKind::CropFailure => "A crop failure",
            ShockKind::HardWinter => "A hard winter",
        }
    }
}

pub(crate) fn view(world: &World) -> Option<ShockView> {
    world.shock.map(|s| ShockView {
        kind: s.kind,
        severity: (s.severity * 100.0).round().clamp(0.0, 100.0) as u8,
        until_tick: s.until_tick,
    })
}

pub(crate) fn schedule_next(world: &mut World) {
    let tpy = u64::from(world.config.ticks_per_year);
    world.next_shock_tick = world.tick + 3 * tpy + u64::from(world.rng.below((3 * tpy) as u32));
}

pub(crate) fn plague_active(world: &World) -> bool {
    world.shock.is_some_and(|s| s.kind == ShockKind::Plague)
}

pub(crate) fn hard_winter(world: &World) -> bool {
    world.shock.is_some_and(|s| s.kind == ShockKind::HardWinter)
}

pub(crate) fn regrowth_permille(world: &World) -> u64 {
    match world.shock {
        Some(s) if s.kind == ShockKind::CropFailure => (1000.0 * (1.0 - 0.8 * s.severity)).max(100.0) as u64,
        Some(s) if s.kind == ShockKind::HardWinter => (1000.0 * (1.0 - 0.7 * s.severity)).max(100.0) as u64,
        _ => 1000,
    }
}

pub(crate) fn hunger_bite(world: &World) -> f32 {
    match world.shock {
        Some(s) if s.kind == ShockKind::HardWinter => 1.0 + 0.3 * s.severity,
        _ => 1.0,
    }
}

pub(crate) fn winter_bite(world: &World) -> f32 {
    match world.shock {
        Some(s) if s.kind == ShockKind::HardWinter => 1.0 + s.severity,
        _ => 1.0,
    }
}

pub(crate) fn plague_drain(world: &World) -> f32 {
    match world.shock {
        Some(s) if s.kind == ShockKind::Plague => {
            let relief = if s.great { 0.9 } else { 0.6 };
            let medicine = if world.tech.has(Tech::Medicine) { relief } else { 1.0 };
            (0.1 + 0.5 * s.severity) * medicine
        }
        _ => 0.0,
    }
}

fn infection_days(world: &World) -> u64 {
    let base = if world.tech.has(Tech::Medicine) { 6 } else { 9 };
    if world.shock.is_some_and(|s| s.great) { base + 4 } else { base }
}

fn severity(world: &World, kind: ShockKind, roll: f32) -> f32 {
    let population = world.living_count() as f32;
    let density = (population / population_ceiling(world) as f32).clamp(0.0, 1.0);
    let mut value = (0.35 + 0.65 * density) * (0.6 + roll * 0.9);
    let stored: u32 = world.settlements.iter().map(|s| s.food).sum();
    let stores_per_head = stored as f32 / population.max(1.0);
    match kind {
        ShockKind::Plague => {
            if world.tech.has(Tech::Medicine) {
                value -= 0.3;
            }
        }
        ShockKind::CropFailure => {
            if world.tech.has(Tech::Pottery) {
                value -= 0.2;
            }
            if stores_per_head > 8.0 {
                value -= 0.15;
            }
            let farms = world.grid.tiles.iter().any(|t| t.kind == TileKind::Farm);
            let forests = world.grid.tiles.iter().any(|t| t.kind == TileKind::Forest);
            if farms && forests {
                value -= 0.1;
            }
        }
        ShockKind::HardWinter => {
            let houses = world.buildings.iter().filter(|b| b.kind == BuildingKind::House).count() as f32;
            if houses * 4.0 >= population * 0.9 {
                value -= 0.2;
            }
            if stores_per_head > 8.0 {
                value -= 0.1;
            }
        }
    }
    value.clamp(0.1, 1.0)
}

pub(crate) fn update(world: &mut World) {
    if world.tick % 24 != 7 {
        return;
    }
    if let Some(shock) = world.shock {
        if world.tick >= shock.until_tick {
            world.shock = None;
            let text = format!("{} has passed", shock.kind.label());
            world.log(EventKind::Shock, text, Vec::new(), world.map_center());
            schedule_next(world);
        } else if shock.kind == ShockKind::Plague {
            refresh_quarantine(world);
        }
        return;
    }
    if world.tick < world.next_shock_tick || world.living_count() == 0 {
        return;
    }
    let kind = match world.rng.below(3) {
        0 => ShockKind::Plague,
        1 => ShockKind::CropFailure,
        _ => ShockKind::HardWinter,
    };
    let kind = if kind == ShockKind::HardWinter && world.is_earth() && world.is_tropical_at(world.focus().1) {
        ShockKind::CropFailure
    } else {
        kind
    };
    let roll = world.rng.unit();
    let great = kind == ShockKind::Plague && world.rng.chance(0.15);
    let value = severity(world, kind, roll);
    start_with(world, kind, if great { value.max(0.9) } else { value }, great);
}

pub(crate) fn start(world: &mut World, kind: ShockKind, severity: f32) {
    start_with(world, kind, severity, false);
}

fn start_with(world: &mut World, kind: ShockKind, severity: f32, great: bool) {
    let season_len = world.season_len();
    let tick = world.tick;
    let until_tick = match kind {
        ShockKind::Plague => tick + season_len * 3 / 2,
        ShockKind::CropFailure => tick + season_len * 3 / 2,
        ShockKind::HardWinter => tick + season_len * 6 / 5,
    };
    world.shock = Some(ShockState { kind, severity, until_tick, started_tick: tick, great });
    match kind {
        ShockKind::Plague => seed_plague(world, if great { 1.6 } else { severity }),
        ShockKind::CropFailure => {
            let keep = 1.0 - 0.6 * severity * if world.tech.has(Tech::Pottery) { 0.5 } else { 1.0 };
            for s in world.settlements.iter_mut() {
                s.food = (s.food as f32 * keep) as u32;
            }
            for (idx, tile) in world.grid.tiles.iter_mut().enumerate() {
                let roll = crate::rng::hash_unit(world.config.seed, idx as u64, tick);
                if tile.kind == TileKind::Farm && tile.growth > 0 && roll < severity {
                    tile.growth = 1;
                }
                if roll < severity {
                    tile.food /= 2;
                }
            }
        }
        ShockKind::HardWinter => {}
    }
    let percent = (severity * 100.0).round() as u32;
    let label = if great { "A great plague" } else { kind.label() };
    let text = format!("{label} struck the land (severity {percent}%)");
    world.log(EventKind::Shock, text.clone(), Vec::new(), world.population_centroid());
    chronicle::record(world, crate::text::humanize_debug(&kind), text);
}

fn seed_plague(world: &mut World, severity: f32) {
    let tick = world.tick;
    let living: Vec<usize> = (0..world.citizens.len()).filter(|&i| world.citizens[i].alive).collect();
    if living.is_empty() {
        return;
    }
    let count = ((living.len() as f32) * 0.2 * severity).ceil().max(1.0) as usize;
    let days = infection_days(world);
    for _ in 0..count {
        let pick = living[world.rng.below(living.len() as u32) as usize];
        let citizen = &mut world.citizens[pick];
        citizen.infected_until = Some(tick + days * 24);
        citizen.remember(tick, MemoryKind::Infected, "Caught the plague".to_string());
    }
    refresh_quarantine(world);
}

fn refresh_quarantine(world: &mut World) {
    let tick = world.tick;
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        let infected = members_of(world, id).iter().any(|&m| world.citizens[m].infected(tick));
        let quarantined = world.settlement(id).is_some_and(|s| s.rule == Some(Rule::Quarantine));
        if infected != quarantined {
            settlement::choose_rule(world, id);
        }
    }
}

fn susceptible(world: &World, index: usize) -> bool {
    let Some(shock) = world.shock.filter(|s| s.kind == ShockKind::Plague) else {
        return false;
    };
    let citizen = &world.citizens[index];
    citizen.alive && citizen.infected_until.is_none_or(|until| until <= shock.started_tick)
}

pub(crate) fn infect(world: &mut World, index: usize) {
    if !susceptible(world, index) {
        return;
    }
    let tick = world.tick;
    let days = infection_days(world);
    let citizen = &mut world.citizens[index];
    citizen.infected_until = Some(tick + days * 24);
    citizen.remember(tick, MemoryKind::Infected, "Caught the plague".to_string());
}

pub(crate) fn spread_by_talk(world: &mut World, a: usize, b: usize) {
    if !plague_active(world) {
        return;
    }
    let tick = world.tick;
    let a_sick = world.citizens[a].infected(tick);
    let b_sick = world.citizens[b].infected(tick);
    if a_sick == b_sick {
        return;
    }
    let quarantined = [a, b].iter().any(|&i| {
        world.citizens[i]
            .settlement
            .and_then(|sid| world.settlement(sid))
            .is_some_and(|s| s.rule == Some(Rule::Quarantine))
    });
    let great = world.shock.is_some_and(|s| s.great);
    let chance = match (quarantined, great) {
        (true, false) => 0.05,
        (true, true) => 0.12,
        (false, false) => 0.25,
        (false, true) => 0.35,
    };
    if world.rng.chance(chance) {
        infect(world, if a_sick { b } else { a });
    }
}

pub(crate) fn spread_by_trade(world: &mut World, a: u32, b: u32) {
    if !plague_active(world) {
        return;
    }
    let tick = world.tick;
    for (from, to) in [(a, b), (b, a)] {
        let sick = members_of(world, from).iter().any(|&m| world.citizens[m].infected(tick));
        if !sick {
            continue;
        }
        let targets = members_of(world, to);
        if targets.is_empty() {
            continue;
        }
        let pick = targets[world.rng.below(targets.len() as u32) as usize];
        infect(world, pick);
    }
}

fn spread_at_home(world: &mut World) {
    if !plague_active(world) {
        return;
    }
    let tick = world.tick;
    let sick_homes: Vec<u32> = world
        .citizens
        .iter()
        .filter(|c| c.alive && c.infected(tick))
        .filter_map(|c| c.home)
        .collect();
    if sick_homes.is_empty() {
        return;
    }
    for index in 0..world.citizens.len() {
        let exposed = world.citizens[index].home.is_some_and(|home| sick_homes.contains(&home));
        if exposed && susceptible(world, index) && world.rng.chance(0.25) {
            infect(world, index);
        }
    }
}

pub(crate) fn recover(world: &mut World) {
    if world.tick % 24 != 7 {
        return;
    }
    spread_at_home(world);
    let tick = world.tick;
    for citizen in world.citizens.iter_mut() {
        if citizen.alive && citizen.infected_until.is_some_and(|until| until <= tick && until + 24 > tick) {
            citizen.remember(tick, MemoryKind::Recovered, "Recovered from the plague".to_string());
        }
    }
}

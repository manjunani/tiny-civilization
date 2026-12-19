use std::collections::BTreeMap;

use civ_core::cosmos::CapReason;
use civ_core::{Config, Era, MapKind, World};

const ERA_BANDS: [(Era, i32, i32); 6] = [
    (Era::Stone, 150, 300),
    (Era::Agrarian, 250, 400),
    (Era::Bronze, 350, 480),
    (Era::Classical, 450, 580),
    (Era::Industrial, 550, 680),
    (Era::Information, 650, 750),
];

fn env_number(name: &str, default: u64) -> u64 {
    std::env::var(name).ok().and_then(|value| value.parse().ok()).unwrap_or(default)
}

fn threads() -> usize {
    env_number("THREADS", 2).clamp(1, 2) as usize
}

struct Run {
    seed: u64,
    samples: Vec<(Era, i32)>,
    peak: i32,
    ceiling: bool,
    singularity: bool,
    type_one_year: Option<u64>,
    eons: bool,
    crises: bool,
}

fn run(seed: u64, years: u64) -> Run {
    let config = Config { seed, map: MapKind::Earth, ..Config::default() };
    let tpy = u64::from(config.ticks_per_year);
    let mut world = World::new(config);
    let mut samples = Vec::new();
    let mut peak = 0;
    let mut ceiling = false;
    let mut type_one_year = None;
    let mut crises = false;
    while world.tick() < years * tpy && !world.in_eons() {
        world.step_n(24 * 5);
        let k = world.kardashev();
        if world.tick() > tpy {
            samples.push((world.headless_result().era, k.milli));
        }
        peak = peak.max(k.milli);
        ceiling |= k.capped_by == Some(CapReason::EarthCeiling);
        crises |= k.capped_by == Some(CapReason::Climate);
        if k.tier >= 1 && type_one_year.is_none() {
            type_one_year = Some(world.tick() / tpy);
        }
        if world.headless_result().population == 0 {
            break;
        }
    }
    let singularity = world.chronicle().iter().any(|entry| entry.title == "Singularity");
    Run { seed, samples, peak, ceiling, singularity, type_one_year, eons: world.in_eons(), crises }
}

fn runs(years: u64) -> Vec<Run> {
    let seeds: Vec<u64> = (1..=env_number("SEEDS", 30)).collect();
    let chunk = seeds.len().div_ceil(threads()).max(1);
    let mut all: Vec<Run> = std::thread::scope(|scope| {
        let handles: Vec<_> = seeds.chunks(chunk).map(|part| scope.spawn(move || part.iter().map(|seed| run(*seed, years)).collect::<Vec<_>>())).collect();
        handles.into_iter().flat_map(|handle| handle.join().unwrap()).collect()
    });
    all.sort_by_key(|run| run.seed);
    for run in &all {
        println!(
            "seed {:>3}: peak K {:>4} singularity {} ceiling {} type I {:?} eons {} climate crisis {}",
            run.seed, run.peak, run.singularity, run.ceiling, run.type_one_year, run.eons, run.crises
        );
    }
    all
}

fn median(values: &mut [i32]) -> Option<i32> {
    if values.is_empty() {
        return None;
    }
    values.sort_unstable();
    Some(values[values.len() / 2])
}

#[test]
#[ignore]
fn kardashev_era_bands() {
    let years = env_number("YEARS", 40);
    let all = runs(years);
    let mut by_era: BTreeMap<Era, Vec<i32>> = BTreeMap::new();
    for run in &all {
        let mut per_era: BTreeMap<Era, Vec<i32>> = BTreeMap::new();
        for (era, k) in &run.samples {
            per_era.entry(*era).or_default().push(*k);
        }
        for (era, mut values) in per_era {
            if let Some(m) = median(&mut values) {
                by_era.entry(era).or_default().push(m);
            }
        }
    }
    let mut misses = Vec::new();
    for (era, low, high) in ERA_BANDS {
        let Some(values) = by_era.get_mut(&era) else {
            println!("{era:?}: no samples");
            continue;
        };
        let count = values.len();
        let m = median(values).unwrap_or(0);
        let inside = (low..=high).contains(&m);
        println!("{era:?}: median K {m} over {count} seeds, band {low}-{high} {}", if inside { "ok" } else { "MISSED" });
        if !inside && count >= 5 {
            misses.push(format!("{era:?} {m}"));
        }
    }
    let unsingular_ceiling = all.iter().filter(|run| run.ceiling && !run.singularity).count();
    let type_one = all.iter().filter(|run| run.type_one_year.is_some()).count();
    let singular = all.iter().filter(|run| run.singularity).count();
    println!("{years} years: {singular} Singularities, {type_one} Type I, {unsingular_ceiling} capped at 0.85 without a Singularity");
    if all.len() == 30 && years == 40 {
        assert!(misses.is_empty(), "era bands missed: {misses:?}");
        assert!(unsingular_ceiling == 0, "{unsingular_ceiling} seeds passed 0.85 without a Singularity");
    }
}

#[test]
#[ignore]
fn kardashev_type_one_rate() {
    let years = env_number("YEARS", 120);
    let all = runs(years);
    let type_one = all.iter().filter(|run| run.type_one_year.is_some()).count();
    let singular = all.iter().filter(|run| run.singularity).count();
    println!("{years} years: {singular} Singularities, {type_one} of {} reached Type I", all.len());
}

#[test]
#[ignore]
fn kardashev_sources_probe() {
    let seed = env_number("SEED", 1);
    let config = Config { seed, map: MapKind::Earth, ..Config::default() };
    let tpy = u64::from(config.ticks_per_year);
    let mut world = World::new(config);
    for year in 1..=env_number("YEARS", 40) {
        world.step_n(tpy as u32);
        let k = world.kardashev();
        let result = world.headless_result();
        let sources: Vec<String> = k.sources.iter().map(|s| format!("{:?}:{}", s.kind, s.millidex)).collect();
        println!("year {year:>3} {:?} pop {} K {} [{}]", result.era, result.population, k.milli, sources.join(" "));
    }
}

#[test]
#[ignore]
fn run_eons_json() {
    let seed = env_number("SEED", 6);
    let years = env_number("YEARS", 60) as u32;
    let turns = env_number("TURNS", 2_000) as u32;
    let config = Config { seed, map: MapKind::Earth, ..Config::default() };
    let started = std::time::Instant::now();
    let base = World::run_eons(config.clone(), years, 0);
    let earth = started.elapsed();
    let started = std::time::Instant::now();
    let summary = World::run_eons(config, years, turns);
    let full = started.elapsed();
    println!("{}", serde_json::to_string(&summary).unwrap());
    eprintln!("earth {:?}, with eons {:?}, {} years before, {} after", earth, full, base.years, summary.years);
}

#[test]
#[ignore]
fn eons_turn_cost() {
    let seed = env_number("SEED", 6);
    let years = env_number("YEARS", 60);
    let turns = env_number("TURNS", 20_000) as u32;
    let config = Config { seed, map: MapKind::Earth, ..Config::default() };
    let tpy = u64::from(config.ticks_per_year);
    let mut world = World::new(config);
    while world.tick() < years * tpy && !world.in_eons() {
        world.step_n(24);
    }
    if !world.in_eons() {
        let _ = world.apply(civ_core::Command::EnterEons);
    }
    assert!(world.in_eons(), "seed {seed} did not reach Type I in {years} years");
    let mut worst = std::time::Duration::ZERO;
    let started = std::time::Instant::now();
    for _ in 0..turns {
        let before = world.eons_turn();
        let turn_started = std::time::Instant::now();
        world.cosmos_step(1);
        worst = worst.max(turn_started.elapsed());
        if world.eons_turn() == before {
            break;
        }
    }
    let elapsed = started.elapsed();
    let ran = world.eons_turn().max(1);
    let summary = world.universe_summary();
    println!(
        "seed {seed}: {ran} turns in {elapsed:?}, mean {:.4} ms, worst {:.4} ms, ending {:?}, tiers {:?}",
        elapsed.as_secs_f64() * 1000.0 / ran as f64,
        worst.as_secs_f64() * 1000.0,
        summary.ending,
        summary.tier_turns.iter().map(|m| m.tier).collect::<Vec<_>>()
    );
}

#[test]
#[ignore]
fn machine_story_probe() {
    let seed = env_number("SEED", 1);
    let years = env_number("YEARS", 120);
    let config = Config { seed, map: MapKind::Earth, ..Config::default() };
    let tpy = u64::from(config.ticks_per_year);
    let mut world = World::new(config);
    while world.tick() < years * tpy && !world.in_eons() {
        world.step_n(24 * 30);
    }
    for entry in world.chronicle() {
        if entry.title.contains("Machine") || entry.title.contains("Rung") || entry.title.contains("Singularity") || entry.title.contains("Escape") || entry.title.contains("Breakout") {
            println!("y{:>3} {} | {}", entry.tick / tpy, entry.title, entry.text);
        }
    }
    println!("machine {:?}", world.machine());
}

#[test]
#[ignore]
fn planet_probe() {
    let seed = env_number("SEED", 6);
    let config = Config { seed, map: MapKind::Earth, ..Config::default() };
    let tpy = config.ticks_per_year;
    let mut world = World::new(config);
    for year in 1..=env_number("YEARS", 45) {
        world.step_n(tpy);
        if world.in_eons() {
            println!("year {year}: Eons");
            break;
        }
        let view = world.cosmos();
        if let Some(planet) = view.planet {
            println!(
                "year {year}: K {} grid {} clean {} carbon {} warming {} flooded {} mirrors {} capped {:?}",
                view.kardashev.milli, planet.grid_share_milli, planet.clean_milli, planet.carbon_ppm, planet.warming_milli_c, planet.flooded_tiles, planet.mirrors, view.kardashev.capped_by
            );
        }
    }
}

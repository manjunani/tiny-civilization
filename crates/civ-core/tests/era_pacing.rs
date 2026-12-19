use civ_core::{Config, Era, MapKind, World};

const STONE_YEARS: u64 = 3;
const AGRARIAN_YEARS: u64 = 2;

fn era_starts(seed: u64, years: u64) -> Vec<(Era, u64)> {
    let mut world = World::new(Config { seed, map: MapKind::Earth, ..Config::default() });
    let tpy = u64::from(world.config().ticks_per_year);
    let mut starts = vec![(Era::Stone, 0)];
    while world.tick() < years * tpy && !world.in_eons() {
        world.step_n(24);
        let era = world.snapshot().stats.era;
        if starts.last().is_some_and(|(last, _)| era > *last) {
            starts.push((era, world.tick()));
        }
    }
    starts
}

fn start_of(starts: &[(Era, u64)], era: Era) -> Option<u64> {
    starts.iter().find(|(e, _)| *e == era).map(|(_, tick)| *tick)
}

#[test]
fn early_eras_last_long_enough_on_earth() {
    for seed in [1u64, 7, 42] {
        let starts = era_starts(seed, STONE_YEARS + AGRARIAN_YEARS + 1);
        let tpy = 720;
        if let Some(agrarian) = start_of(&starts, Era::Agrarian) {
            assert!(agrarian >= STONE_YEARS * tpy, "seed {seed}: Stone ended on day {}", agrarian / 24);
            if let Some(next) = starts.iter().find(|(era, _)| *era > Era::Agrarian).map(|(_, tick)| *tick) {
                assert!(next >= agrarian + AGRARIAN_YEARS * tpy, "seed {seed}: Agrarian lasted {} days", (next - agrarian) / 24);
            }
        }
    }
}

#[test]
#[ignore]
fn era_report() {
    for seed in [1u64, 7, 42] {
        let starts = era_starts(seed, 40);
        let line: Vec<String> = starts.iter().map(|(era, tick)| format!("{era:?}@{:.1}", *tick as f64 / 720.0)).collect();
        println!("earth seed {seed}: {}", line.join(" "));
    }
}

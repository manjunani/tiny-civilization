use civ_core::{Config, MapKind, World};

const SEEDS: [u64; 3] = [1, 7, 42];
const MIN_BIRTHS_BY_YEAR_8: u32 = 12;

fn births_per_year(seed: u64, years: u64) -> Vec<u32> {
    let config = Config { seed, map: MapKind::Earth, ..Config::default() };
    let ticks_per_year = config.ticks_per_year;
    let mut world = World::new(config);
    let mut cumulative = Vec::new();
    for _ in 0..years {
        world.step_n(ticks_per_year);
        cumulative.push(world.snapshot().stats.births);
    }
    cumulative
}

#[test]
fn a_young_earth_settlement_keeps_having_children() {
    for seed in SEEDS {
        let cumulative = births_per_year(seed, 10);
        let by_year_8 = cumulative[7];
        assert!(by_year_8 >= MIN_BIRTHS_BY_YEAR_8, "Earth seed {seed}: {by_year_8} births by year 8, expected at least {MIN_BIRTHS_BY_YEAR_8}; {cumulative:?}");
        for year in 3..=10usize {
            let born = cumulative[year - 1] - cumulative[year - 2];
            assert!(born > 0, "Earth seed {seed}: no births in year {year}; cumulative {cumulative:?}");
        }
    }
}

use civ_core::{Config, MapKind, MovementStats, World};

const DECISIONS_PER_CITIZEN_DAY_LIMIT: f64 = 8.0;

fn measure(config: Config, years: u64) -> MovementStats {
    let ticks = years * u64::from(config.ticks_per_year);
    let mut world = World::new(config);
    while world.tick() < ticks && !world.in_eons() {
        world.step_n(240);
    }
    world.movement_stats()
}

fn describe(label: &str, stats: &MovementStats) {
    println!(
        "{label}: {:.2} decisions and {:.2} direction reversals per citizen per day; {:.1}% of steps reverse direction ({} decisions, {} steps, {} reversals)",
        stats.decisions_per_citizen_day(),
        stats.reversals_per_citizen_day(),
        stats.reversal_share() * 100.0,
        stats.decisions,
        stats.steps,
        stats.reversals
    );
}

#[test]
fn citizens_keep_their_plans_on_earth() {
    let stats = measure(Config { seed: 42, map: MapKind::Earth, ..Config::default() }, 2);
    describe("earth seed 42, 2 years", &stats);
    assert!(
        stats.decisions_per_citizen_day() <= DECISIONS_PER_CITIZEN_DAY_LIMIT,
        "{:.2} decisions per citizen per day",
        stats.decisions_per_citizen_day()
    );
}

#[test]
#[ignore]
fn churn_report() {
    for seed in [7u64, 42] {
        describe(&format!("island seed {seed}, 2 years"), &measure(Config { seed, ..Config::default() }, 2));
        describe(&format!("earth seed {seed}, 2 years"), &measure(Config { seed, map: MapKind::Earth, ..Config::default() }, 2));
    }
}

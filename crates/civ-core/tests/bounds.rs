use civ_core::{Config, World};

#[test]
fn population_stays_bounded_for_ten_thousand_ticks() {
    for seed in [42u64, 7, 1234] {
        let mut world = World::new(Config { seed, ..Config::default() });
        for _ in 0..100 {
            world.step_n(100);
            let population = world.snapshot().stats.population;
            assert!(population > 0, "seed {seed} died out at tick {}", world.tick());
            assert!(population < 400, "seed {seed} exploded to {population} at tick {}", world.tick());
        }
    }
}

use civ_core::{CRADLES, Config, Cradle, MapKind, World};

const YEARS: u64 = 5;
const SEEDS: [u64; 3] = [1, 2, 3];

fn survivors(cradle: Cradle, seed: u64) -> u32 {
    let mut world = World::new(Config { seed, map: MapKind::Earth, start: Some(cradle), ..Config::default() });
    let ticks = YEARS * u64::from(world.config().ticks_per_year);
    while world.tick() < ticks && !world.in_eons() {
        world.step_n(24);
        if world.snapshot().stats.population == 0 {
            break;
        }
    }
    world.snapshot().stats.population
}

#[test]
fn every_cradle_feeds_its_people_for_five_years() {
    let results: Vec<(Cradle, Vec<u32>)> = std::thread::scope(|scope| {
        let handles: Vec<_> = CRADLES
            .iter()
            .map(|&cradle| scope.spawn(move || (cradle, SEEDS.iter().map(|&seed| survivors(cradle, seed)).collect::<Vec<_>>())))
            .collect();
        handles.into_iter().map(|handle| handle.join().unwrap()).collect()
    });
    for (cradle, populations) in &results {
        println!("{cradle:?}: population after {YEARS} years on seeds {SEEDS:?}: {populations:?}");
    }
    for (cradle, populations) in &results {
        for (seed, population) in SEEDS.iter().zip(populations) {
            assert!(*population > 0, "{cradle:?} died out within {YEARS} years on seed {seed}");
        }
    }
}

#[test]
fn new_guinea_stays_parseable_but_is_not_offered() {
    assert!(!CRADLES.contains(&Cradle::NewGuinea));
    let config: Config = serde_json::from_str(r#"{"seed":3,"map":"Earth","start":"NewGuinea"}"#).unwrap();
    assert_eq!(config.start, Some(Cradle::NewGuinea));
}

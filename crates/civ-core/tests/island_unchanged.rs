use civ_core::{Command, Config, Directive, Frame, Weather, World};

fn fnv(hash: &mut u64, text: &str) {
    for byte in text.bytes() {
        *hash ^= u64::from(byte);
        *hash = hash.wrapping_mul(0x100_0000_01b3);
    }
}

fn fold_frame(hash: &mut u64, frame: &Frame) {
    let stats = &frame.stats;
    fnv(
        hash,
        &format!(
            "{} {:?} {:?} {} {} {} {} {} {:?} {} {}",
            frame.tick,
            frame.season,
            frame.weather,
            stats.population,
            stats.births,
            stats.deaths,
            stats.food_total,
            stats.houses,
            stats.technologies,
            stats.escape_rung,
            stats.max_rung
        ),
    );
    for citizen in &frame.citizens {
        fnv(hash, &format!("c{} {} {} {} {} {:?}", citizen.id, citizen.x, citizen.y, citizen.health, citizen.hunger, citizen.goal));
    }
    for settlement in &frame.settlements {
        fnv(hash, &format!("s{} {} {} {} {}", settlement.id, settlement.name, settlement.population, settlement.food, settlement.x));
    }
    for building in &frame.buildings {
        fnv(hash, &format!("b{} {:?} {} {}", building.id, building.kind, building.x, building.y));
    }
}

fn freedom_fingerprint(seed: u64, ticks: u32) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    let mut world = World::new(Config { seed, ..Config::default() });
    fnv(&mut hash, &format!("{:?}", world.terrain().tiles));
    for _ in 0..(ticks / 500) {
        world.step_n(500);
        fold_frame(&mut hash, &world.snapshot());
    }
    hash
}

fn directive_fingerprint() -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    let mut world = World::new(Config { seed: 42, ..Config::default().directive_mode() });
    for step in 0..20u32 {
        match step {
            3 => world.apply(Command::DropFood { x: 40, y: 30, amount: 300 }).unwrap(),
            6 => world.apply(Command::SetWeather { weather: Weather::Rain }).unwrap(),
            9 => world.apply(Command::Directive { settlement: None, directive: Directive::BuildHouses { count: 3 } }).unwrap(),
            12 => world.apply(Command::Meteor { x: 50, y: 20 }).unwrap(),
            _ => {}
        }
        world.step_n(100);
        fold_frame(&mut hash, &world.snapshot());
    }
    hash
}

#[test]
fn island_runs_match_the_recorded_fingerprints() {
    let observed = [freedom_fingerprint(7, 6000), freedom_fingerprint(42, 6000), directive_fingerprint()];
    assert_eq!(observed, [3008405648406929018, 12730538068277069028, 15695890739846453320]);
}

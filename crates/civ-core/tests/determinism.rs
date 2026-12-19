use civ_core::{Command, Config, Directive, Weather, World};

fn scripted_run(seed: u64) -> String {
    let mut world = World::new(Config { seed, ..Config::default().directive_mode() });
    let mut last = String::new();
    for step in 0..20u32 {
        match step {
            3 => world.apply(Command::DropFood { x: 40, y: 30, amount: 300 }).unwrap(),
            6 => world.apply(Command::SetWeather { weather: Weather::Rain }).unwrap(),
            9 => world.apply(Command::Directive { settlement: None, directive: Directive::BuildHouses { count: 3 } }).unwrap(),
            12 => world.apply(Command::Meteor { x: 50, y: 20 }).unwrap(),
            _ => {}
        }
        world.step_n(100);
        last = serde_json::to_string(&world.frame()).unwrap();
    }
    last
}

#[test]
fn same_seed_and_commands_give_identical_frames() {
    let first = scripted_run(42);
    let second = scripted_run(42);
    assert_eq!(first, second);
    let world = World::new(Config::default().directive_mode());
    assert_eq!(world.tick(), 0);
}

#[test]
fn different_seeds_diverge() {
    let a = World::new(Config { seed: 1, ..Config::default() }).terrain();
    let b = World::new(Config { seed: 2, ..Config::default() }).terrain();
    assert_ne!(a.tiles, b.tiles);
    assert_eq!(a.tiles.len(), 96 * 64);
}

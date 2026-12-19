use std::collections::BTreeSet;

use civ_core::{Command, Config, EventKind, Weather, World};

#[test]
fn default_world_grows_a_civilization() {
    let mut world = World::new(Config::default().directive_mode());
    let mut kinds = BTreeSet::new();
    for _ in 0..50 {
        world.step_n(100);
        for event in world.frame().events {
            kinds.insert(format!("{:?}", event.kind));
        }
    }
    for expected in ["Built", "SettlementFounded", "LeaderChosen", "RuleSet", "Birth", "Death", "Pairing", "Discovery"] {
        assert!(kinds.contains(expected), "missing {expected} in {kinds:?}");
    }
    let frame = world.snapshot();
    assert!(frame.stats.houses >= 3);
    assert!(!frame.settlements.is_empty());
    assert!(frame.stats.technologies.len() >= 2);
    assert!(world.terrain().tiles.contains(&6), "no farms were tilled");
}

#[test]
fn a_long_drought_brings_famine_and_migration() {
    let mut world = World::new(Config::default().directive_mode());
    world.step_n(1000);
    world.frame();
    let mut famine = false;
    let mut migration = false;
    for _ in 0..30 {
        world.apply(Command::SetWeather { weather: Weather::Drought }).unwrap();
        world.step_n(100);
        for event in world.frame().events {
            famine |= event.kind == EventKind::Famine;
            migration |= event.kind == EventKind::Migration;
        }
        if famine && migration {
            break;
        }
    }
    assert!(famine, "no famine under a long drought");
    assert!(migration, "no migration under a long drought");
}

use civ_core::{Command, Config, World};

#[test]
fn frame_events_are_only_new_events() {
    let mut world = World::new(Config::default().directive_mode());
    world.step_n(300);
    let first = world.frame();
    assert!(!first.events.is_empty());
    let empty = world.frame();
    assert!(empty.events.is_empty());
    assert!(empty.tile_changes.is_empty());
    world.apply(Command::Meteor { x: 30, y: 30 }).unwrap();
    world.step();
    let next = world.frame();
    let last_seen = first.events.iter().map(|e| e.id).max().unwrap();
    assert!(next.events.iter().all(|e| e.id > last_seen));
    assert!(next.events.iter().any(|e| e.text.contains("meteor")));
    assert!(!next.tile_changes.is_empty());
    let mut ids: Vec<u64> = next.events.iter().map(|e| e.id).collect();
    ids.dedup();
    assert_eq!(ids.len(), next.events.len());
}

#[test]
fn frame_json_has_the_contract_shape() {
    let mut world = World::new(Config::default().directive_mode());
    world.step_n(200);
    let value: serde_json::Value = serde_json::to_value(world.frame()).unwrap();
    for key in ["tick", "day", "season", "year", "weather", "citizens", "buildings", "settlements", "tile_changes", "stats", "events", "directives"] {
        assert!(value.get(key).is_some(), "frame lacks {key}");
    }
    assert_eq!(value["sim_version"], serde_json::json!(civ_core::SIM_VERSION));
    let citizen = &value["citizens"][0];
    for key in ["id", "name", "x", "y", "occupation", "goal", "health", "hunger", "energy", "age", "settlement", "agent"] {
        assert!(citizen.get(key).is_some(), "citizen lacks {key}");
    }
    for key in ["population", "births", "deaths", "food_total", "houses", "technologies", "agents", "era"] {
        assert!(value["stats"].get(key).is_some(), "stats lacks {key}");
    }
    let id = value["citizens"][0]["id"].as_u64().unwrap() as u32;
    let detail = serde_json::to_value(world.inspect(id).unwrap()).unwrap();
    assert_eq!(detail["controller"], serde_json::json!("Rule"));
    assert!(detail.get("x").is_some() && detail.get("memories").is_some() && detail["skills"].get("teaching").is_some());
}

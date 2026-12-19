use civ_core::{Command, Config, Directive, Tech, Weather, World};

#[test]
fn every_command_applies() {
    let mut world = World::new(Config::default().directive_mode());
    world.step_n(50);
    let citizen = world.snapshot().citizens[0].id;
    let commands = vec![
        r#"{"type":"DropFood","x":10,"y":10,"amount":200}"#.to_string(),
        r#"{"type":"SetWeather","weather":"Drought"}"#.to_string(),
        r#"{"type":"Blight","x":10,"y":10,"radius":6}"#.to_string(),
        format!(r#"{{"type":"Bless","citizen":{citizen}}}"#),
        r#"{"type":"SpawnCitizen","x":10,"y":10}"#.to_string(),
        r#"{"type":"Meteor","x":10,"y":10}"#.to_string(),
        r#"{"type":"Directive","settlement":null,"directive":{"type":"Festival"}}"#.to_string(),
        r#"{"type":"GrantTech","tech":"Writing"}"#.to_string(),
    ];
    for text in &commands {
        let command = Command::from_json(text).unwrap_or_else(|e| panic!("{text}: {e}"));
        world.apply(command).unwrap_or_else(|e| panic!("{text}: {e}"));
        world.step();
    }
    let frame = world.snapshot();
    assert_eq!(frame.weather, Weather::Drought);
    assert!(frame.stats.technologies.contains(&Tech::Pottery));
    assert_eq!(frame.directives.len(), 1);
    assert!(world.apply(Command::Bless { citizen: 999_999 }).is_err());
    assert!(world.apply(Command::Blight { x: 10, y: 10, radius: 0 }).is_err());
    assert!(world.apply(Command::DropFood { x: 9999, y: 1, amount: 5 }).is_err());
    assert!(Command::from_json(r#"{"type":"Nope"}"#).is_err());
}

#[test]
fn directive_kinds_parse_and_cap_at_three() {
    let kinds = [
        r#"{"type":"BuildHouses","count":10}"#,
        r#"{"type":"StockpileFood","amount":500}"#,
        r#"{"type":"Research","tech":"Writing"}"#,
        r#"{"type":"Grow","population":80}"#,
        r#"{"type":"Settle","x":40,"y":30}"#,
        r#"{"type":"Explore"}"#,
        r#"{"type":"Peace"}"#,
        r#"{"type":"Festival"}"#,
    ];
    for text in kinds {
        let directive: Directive = serde_json::from_str(text).unwrap_or_else(|e| panic!("{text}: {e}"));
        assert_eq!(serde_json::to_string(&directive).unwrap(), text);
    }
    let mut world = World::new(Config::default().directive_mode());
    for directive in [Directive::Peace, Directive::Explore, Directive::Festival] {
        world.apply(Command::Directive { settlement: None, directive }).unwrap();
    }
    assert!(world.apply(Command::Directive { settlement: None, directive: Directive::Peace }).is_err());
    assert!(world.apply(Command::Directive { settlement: Some(999), directive: Directive::Peace }).is_err());
}

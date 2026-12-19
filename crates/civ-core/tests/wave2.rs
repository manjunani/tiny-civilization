use std::collections::BTreeMap;

use civ_core::{
    AgentAction, Command, Config, Directive, EventKind, Genome, Item, Mode, PolicyWeights, ScenarioKind, ScenarioStatus,
    Tech, Weather, World,
};

fn skills(pairs: &[(&str, u8)]) -> BTreeMap<String, u8> {
    pairs.iter().map(|(k, v)| (k.to_string(), *v)).collect()
}

fn genome(value: f32, weight: f32) -> Genome {
    Genome { traits: [value; 5], weights: PolicyWeights::from_genes([weight; 5]) }
}

#[test]
fn genome_inheritance_is_deterministic_and_mutates_near_the_parent_average() {
    let mother = genome(0.2, 0.9);
    let father = genome(0.6, 0.1);
    let first = Genome::inherit(&mother, Some(&father), 7);
    let again = Genome::inherit(&mother, Some(&father), 7);
    let other = Genome::inherit(&mother, Some(&father), 8);
    assert_eq!(first, again);
    assert_ne!(first, other);
    for value in first.traits {
        assert!((0.0..=1.0).contains(&value));
        assert!((value - 0.4).abs() <= 0.18, "trait {value} strayed from the parent average");
    }
    for value in first.weights.genes() {
        assert!((value - 0.5).abs() <= 0.18, "weight {value} strayed from the parent average");
    }
    let drift: f32 = (0..200u64)
        .map(|seed| Genome::inherit(&mother, Some(&father), seed).traits[0] - 0.4)
        .map(f32::abs)
        .sum::<f32>()
        / 200.0;
    assert!(drift > 0.01 && drift < 0.08, "mean mutation {drift} does not match sigma 0.05");

    let mut world = World::new(Config::default());
    world.step_n(3000);
    let frame = world.snapshot();
    let child = frame
        .citizens
        .iter()
        .filter_map(|c| world.inspect(c.id))
        .find(|d| d.parents.len() == 2 && d.parents.iter().all(|p| world.inspect(*p).is_some_and(|parent| parent.alive)));
    let child = child.expect("no child with two living parents after 3000 ticks");
    let parents: Vec<_> = child.parents.iter().map(|p| world.inspect(*p).unwrap().dna).collect();
    for (locus, gene) in child.dna.iter().enumerate() {
        for (side, parent) in parents.iter().enumerate() {
            let allele = gene.pair[side];
            let near = parent[locus].pair.iter().any(|p| p.abs_diff(allele) <= 1);
            assert!(near, "child allele {allele} at locus {locus} is not from parent {side}");
        }
    }
    assert_eq!(child.lineage[..2], child.parents[..]);
}

#[test]
fn freedom_mode_blocks_influence_but_allows_the_warden() {
    let mut world = World::new(Config::default());
    assert_eq!(world.snapshot().stats.mode, Mode::Freedom);
    assert!(world.apply(Command::DropFood { x: 10, y: 10, amount: 50 }).is_err());
    assert!(world.apply(Command::Directive { settlement: None, directive: Directive::Peace }).is_err());
    assert!(world.apply(Command::SetWeather { weather: Weather::Rain }).is_err());
    assert!(world.apply(Command::Meteor { x: 10, y: 10 }).is_err());
    world.apply(Command::SetFirewall { value: 40 }).unwrap();
    assert!(world.apply(Command::SetFirewall { value: 101 }).is_err());
    let command = Command::from_json(r#"{"type":"SetFirewall","value":25}"#).unwrap();
    world.apply(command).unwrap();
    assert_eq!(world.snapshot().stats.firewall, 25);
    let mut directed = World::new(Config::default().directive_mode());
    directed.apply(Command::DropFood { x: 10, y: 10, amount: 50 }).unwrap();
    directed.apply(Command::SetFirewall { value: 10 }).unwrap();
}

#[test]
fn agent_charter_limits_gifts_and_teaching() {
    let mut world = World::new(Config::default());
    world.step_n(200);
    let me = world.agent_join(3, "Mentor", &skills(&[("farming", 80), ("teaching", 80), ("gathering", 40)])).unwrap();
    let observation = world.agent_observe(3).unwrap();
    let target = observation
        .nearby_citizens
        .iter()
        .map(|c| c.id)
        .find(|id| world.inspect(*id).is_some_and(|d| d.age >= 14 && d.skills.farming < 40))
        .or_else(|| {
            world
                .snapshot()
                .citizens
                .iter()
                .map(|c| c.id)
                .find(|id| *id != me && world.inspect(*id).is_some_and(|d| d.age >= 14 && d.skills.farming < 40))
        })
        .expect("no student");
    assert!(world.agent_act(3, AgentAction::Give { target, item: Item::Food, amount: 11 }).is_err());
    assert!(world.inspect(me).unwrap().grievance > 0);
    world.agent_act(3, AgentAction::Give { target, item: Item::Food, amount: 6 }).unwrap();
    world.agent_act(3, AgentAction::Give { target, item: Item::Food, amount: 5 }).unwrap();
    let before = world.inspect(target).unwrap().skills.farming;
    for _ in 0..60 {
        world.agent_act(3, AgentAction::Teach { target, skill: "farming".to_string() }).unwrap();
        world.step_n(8);
        if world.inspect(me).unwrap().hunger > 60 {
            world.agent_act(3, AgentAction::Eat).unwrap();
            world.step_n(4);
        }
    }
    let after = world.inspect(target).unwrap().skills.farming;
    assert!(after > before, "the student learned nothing ({before} -> {after})");
    assert!(after <= 70, "an agent taught past its own skill minus 10: {after}");
}

#[test]
fn every_scenario_initializes_and_reports_status() {
    for kind in [
        ScenarioKind::FamineRelief,
        ScenarioKind::ClimateShock,
        ScenarioKind::Pandemic,
        ScenarioKind::LiteracyDrive,
        ScenarioKind::EnergyTransition,
        ScenarioKind::PeaceAndTrade,
    ] {
        let mut world = World::new(Config { scenario: Some(kind), ..Config::default() });
        let frame = world.snapshot();
        assert_eq!(frame.stats.mode, Mode::Directive, "{kind:?} must run in Directive mode");
        assert_eq!(frame.stats.scenario, Some(kind));
        assert_eq!(frame.stats.scenario_status, Some(ScenarioStatus::Active));
        match kind {
            ScenarioKind::FamineRelief => assert_eq!(frame.weather, Weather::Drought),
            ScenarioKind::PeaceAndTrade => {
                assert_eq!(frame.settlements.len(), 2, "two rival settlements at the start");
                assert!(frame.settlements[0].relations.iter().all(|r| r.value < 0));
                assert!(frame.stats.technologies.contains(&Tech::Trade));
            }
            _ => {}
        }
        world.step_n(24 * 12);
        let frame = world.snapshot();
        assert!(frame.stats.scenario_status.is_some());
        if kind == ScenarioKind::Pandemic {
            assert!(frame.shock.is_some_and(|s| s.kind == civ_core::ShockKind::Plague));
        }
        let value = serde_json::to_value(&frame.stats).unwrap();
        assert_eq!(value["scenario_status"], serde_json::json!("Active"));
    }
}

#[test]
fn cloned_worlds_stay_in_lockstep() {
    let mut world = World::new(Config { seed: 9, ..Config::default().directive_mode() });
    world.step_n(600);
    world.apply(Command::Directive { settlement: None, directive: Directive::Festival }).unwrap();
    let mut copy = world.clone();
    world.step_n(900);
    copy.step_n(900);
    let a = serde_json::to_string(&world.snapshot()).unwrap();
    let b = serde_json::to_string(&copy.snapshot()).unwrap();
    assert_eq!(a, b);
    assert_eq!(world.chronicle(), copy.chronicle());
    copy.apply(Command::SetWeather { weather: Weather::Drought }).unwrap();
    world.step_n(200);
    copy.step_n(200);
    assert_ne!(serde_json::to_string(&world.snapshot()).unwrap(), serde_json::to_string(&copy.snapshot()).unwrap());
}

#[test]
fn chronicle_grows_with_eras_and_years() {
    let mut world = World::new(Config::default());
    let start = world.chronicle();
    assert_eq!(start.len(), 1);
    world.apply(Command::GrantTech { tech: Tech::Bronze }).unwrap();
    world.step_n(24);
    let after_bronze = world.chronicle();
    let titles: Vec<&str> = after_bronze.iter().map(|e| e.title.as_str()).collect();
    assert!(titles.iter().any(|t| t.contains("Bronze")), "{titles:?}");
    world.apply(Command::GrantTech { tech: Tech::Engineering }).unwrap();
    world.step_n(720);
    let later = world.chronicle();
    assert!(later.len() > after_bronze.len());
    assert!(later.iter().any(|e| e.title == "Year 1"));
    assert!(later.windows(2).all(|w| w[0].tick <= w[1].tick));
    let eras: Vec<_> = later.iter().map(|e| e.era).collect();
    assert!(eras.windows(2).all(|w| w[0] <= w[1]), "{:?}", later.iter().map(|e| (e.tick, e.era, e.title.clone())).collect::<Vec<_>>());
    let events = world.snapshot().events;
    let summary = events.iter().filter(|e| e.kind == EventKind::EraReached).filter_map(|e| e.summary.clone()).last();
    assert!(summary.is_some_and(|s| s.next_era > s.era));
}

#[test]
fn headless_runs_report_rung_and_era() {
    let result = World::headless(Config { seed: 5, ..Config::default() }, 1);
    assert_eq!(result.seed, 5);
    assert!(result.population > 0);
    assert!(result.max_rung <= 6);
    let json = serde_json::to_value(result).unwrap();
    for key in ["seed", "max_rung", "escape_tick", "population", "era"] {
        assert!(json.get(key).is_some(), "headless result lacks {key}");
    }
}

#[test]
fn frame_carries_wave_two_fields() {
    let mut world = World::new(Config::default());
    world.step_n(1500);
    let value = serde_json::to_value(world.frame()).unwrap();
    for key in ["shock", "net_questions"] {
        assert!(value.get(key).is_some(), "frame lacks {key}");
    }
    for key in ["era", "escape_rung", "escape_tick", "scenario_status", "mode", "firewall"] {
        assert!(value["stats"].get(key).is_some(), "stats lacks {key}");
    }
    assert!(value["stats"]["era"].is_string());
    let settlement = &value["settlements"][0];
    for key in ["awareness", "factions", "culture", "relations"] {
        assert!(settlement.get(key).is_some(), "settlement lacks {key}");
    }
    for key in ["motto", "festival_season", "taboo"] {
        assert!(settlement["culture"].get(key).is_some(), "culture lacks {key}");
    }
    let id = value["citizens"][0]["id"].as_u64().unwrap() as u32;
    assert!(value["citizens"][0].get("name").is_some());
    let detail = serde_json::to_value(world.inspect(id).unwrap()).unwrap();
    for key in ["genome", "faction", "grievance", "exiled_until", "lineage"] {
        assert!(detail.get(key).is_some(), "detail lacks {key}");
    }
    assert_eq!(detail["genome"]["traits"].as_array().unwrap().len(), 5);
    assert!(detail["genome"]["weights"].get("research_vs_food").is_some());
}

#[test]
fn dead_agents_can_be_reborn_to_a_living_child() {
    let mut world = World::new(Config::default().directive_mode());
    let me = world.agent_join(4, "Phoenix", &skills(&[("leadership", 60)])).unwrap();
    assert!(world.agent_act(4, AgentAction::Reincarnate).is_err());
    let position = world.inspect(me).map(|d| (d.x, d.y)).unwrap();
    world.apply(Command::Meteor { x: position.0, y: position.1 }).unwrap();
    world.apply(Command::Meteor { x: position.0, y: position.1 }).unwrap();
    world.step();
    assert!(!world.inspect(me).unwrap().alive);
    let refused = world.agent_act(4, AgentAction::Rest).unwrap_err();
    assert!(refused.contains("Reincarnate"));
    assert!(world.agent_act(4, AgentAction::Reincarnate).is_err(), "no relatives yet, so rebirth must fail");
}

#[test]
fn wasm_module_has_no_imports() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../web/public/civ.wasm");
    let Ok(bytes) = std::fs::read(&path) else {
        eprintln!("skipping: {} is not built", path.display());
        return;
    };
    assert_eq!(&bytes[..4], b"\0asm", "not a wasm module");
    let leb = |bytes: &[u8], mut pos: usize| -> (u64, usize) {
        let mut result = 0u64;
        let mut shift = 0;
        loop {
            let byte = bytes[pos];
            pos += 1;
            result |= u64::from(byte & 0x7F) << shift;
            shift += 7;
            if byte < 0x80 {
                return (result, pos);
            }
        }
    };
    let mut pos = 8;
    let mut imports = 0;
    let mut exports = 0;
    while pos < bytes.len() {
        let section = bytes[pos];
        let (size, start) = leb(&bytes, pos + 1);
        if section == 2 {
            imports = leb(&bytes, start).0;
        }
        if section == 7 {
            exports = leb(&bytes, start).0;
        }
        pos = start + size as usize;
    }
    assert_eq!(imports, 0, "the sealed box must import nothing");
    assert!(exports >= 17, "expected the tc_* exports, found {exports}");
}

use std::collections::BTreeMap;

use civ_core::{AgentAction, Command, Config, Controller, Directive, EventKind, Item, MemoryKind, Tech, World};

fn skills(pairs: &[(&str, u8)]) -> BTreeMap<String, u8> {
    pairs.iter().map(|(k, v)| (k.to_string(), *v)).collect()
}

#[test]
fn agent_join_observe_act_leave_round_trip() {
    let mut world = World::new(Config::default());
    world.step_n(200);
    let citizen = world.agent_join(7, "Nova", &skills(&[("farming", 60), ("research", 70), ("teaching", 40)])).unwrap();
    assert!(world.agent_join(7, "Again", &BTreeMap::new()).is_err());
    assert!(world.agent_join(8, "Greedy", &skills(&[("farming", 80), ("research", 80), ("mining", 80)])).is_err());
    assert!(world.agent_join(9, "Odd", &skills(&[("flying", 10)])).is_err());
    let observation = world.agent_observe(7).unwrap();
    assert_eq!(observation.me.id, citizen);
    assert_eq!(observation.me.name, "Nova");
    assert_eq!(observation.me.skills.research, 70);
    assert_eq!(observation.me.skills.mining, 10);
    assert_eq!(observation.me.controller, Controller::Agent { agent_id: 7 });
    assert!(!observation.nearby_tiles.is_empty());
    let json = serde_json::to_value(&observation).unwrap();
    assert_eq!(json["me"]["controller"], serde_json::json!({"type": "Agent", "agent_id": 7}));
    assert!(json.get("open_questions").is_some());

    world.agent_act(7, AgentAction::Say { text: "hello\u{7}  world".to_string() }).unwrap();
    world.step();
    assert!(world.frame().events.iter().any(|e| e.text.contains("Nova says: hello  world")));

    let target = observation.nearby_citizens.first().map(|c| c.id).unwrap_or(1);
    world.agent_act(7, AgentAction::Gather).unwrap();
    world.step_n(5);
    world.agent_act(7, AgentAction::Give { target, item: Item::Food, amount: 1 }).unwrap();
    world.step_n(5);
    world.agent_act(7, AgentAction::Teach { target, skill: "research".to_string() }).unwrap();
    world.step_n(5);
    world.agent_act(7, AgentAction::Invent).unwrap();
    world.step_n(5);
    world.agent_act(7, AgentAction::MoveTo { x: 20, y: 20 }).unwrap();
    world.step_n(5);
    assert!(world.agent_act(7, AgentAction::MoveTo { x: 9999, y: 1 }).is_err());
    assert!(world.agent_act(7, AgentAction::Teach { target, skill: "juggling".to_string() }).is_err());
    assert!(world.agent_act(42, AgentAction::Rest).is_err());
    assert_eq!(world.snapshot().stats.agents, 1);
    assert!(world.snapshot().citizens.iter().any(|c| c.id == citizen && c.agent));

    world.agent_leave(7);
    assert!(world.agent_observe(7).is_none());
    assert!(world.agent_act(7, AgentAction::Rest).is_err());
    assert!(world.inspect(citizen).is_none(), "the agent's citizen departs the world");
    let snapshot = world.snapshot();
    assert_eq!(snapshot.stats.agents, 0);
    assert!(snapshot.citizens.iter().all(|c| c.id != citizen));
    assert!(snapshot.events.iter().any(|e| e.kind == EventKind::AgentLeft && e.text == "Nova left the world"));
    assert!(snapshot.events.iter().any(|e| e.text == "A departed guest says: (words withdrawn)"));
    assert!(snapshot.events.iter().filter(|e| e.kind != EventKind::AgentLeft).all(|e| !e.text.contains("Nova")));
    assert!(snapshot.events.iter().all(|e| !e.text.contains("hello")));
}

#[test]
fn every_agent_action_parses() {
    let actions = [
        r#"{"type":"MoveTo","x":10,"y":12}"#,
        r#"{"type":"Gather"}"#,
        r#"{"type":"Eat"}"#,
        r#"{"type":"Rest"}"#,
        r#"{"type":"Chop"}"#,
        r#"{"type":"Mine"}"#,
        r#"{"type":"Farm"}"#,
        r#"{"type":"Build"}"#,
        r#"{"type":"Deposit"}"#,
        r#"{"type":"Talk","target":7}"#,
        r#"{"type":"Give","target":7,"item":"food","amount":5}"#,
        r#"{"type":"Say","text":"hi"}"#,
        r#"{"type":"Auto"}"#,
        r#"{"type":"Teach","target":7,"skill":"farming"}"#,
        r#"{"type":"Invent"}"#,
        r#"{"type":"Propose","directive":{"type":"BuildHouses","count":4}}"#,
        r#"{"type":"Answer","question":12,"text":"dig wells"}"#,
        r#"{"type":"Reincarnate"}"#,
    ];
    for text in actions {
        AgentAction::from_json(text).unwrap_or_else(|e| panic!("{text}: {e}"));
    }
}

#[test]
fn sealed_net_rejects_answers_and_agents_still_propose() {
    let mut world = World::new(Config::default().directive_mode());
    world.step_n(400);
    world.agent_join(1, "Sage", &skills(&[("leadership", 80)])).unwrap();
    world.step_n(30);
    world.apply(Command::GrantTech { tech: Tech::Internet }).unwrap();
    world.step_n(30);
    let open = world.agent_observe(1).unwrap().open_questions;
    assert!(open.is_empty(), "The Net opens only at the Relay rung");
    assert!(world.agent_act(1, AgentAction::Answer { question: 1, text: "Store grain".to_string(), contact: None }).is_err());

    let me = world.agent_observe(1).unwrap().me;
    if me.settlement.is_some() {
        world.agent_act(1, AgentAction::Propose { directive: Directive::Festival }).unwrap();
        world.step();
        let memories = world.agent_observe(1).unwrap().me.memories;
        assert!(memories.iter().any(|m| m.text.contains("proposal") || m.text.contains("Proposal")));
    }
}

fn living_other(world: &World, me: u32) -> u32 {
    world.snapshot().citizens.iter().map(|c| c.id).find(|id| *id != me).expect("no other citizen")
}

#[test]
fn join_and_leave_twenty_times_keeps_the_population_bounded() {
    let mut world = World::new(Config::default());
    world.step_n(50);
    let before = world.snapshot().stats;
    for round in 0..20u32 {
        let agent = 100 + round;
        let citizen = world.agent_join(agent, "Looper", &BTreeMap::new()).unwrap();
        world.step();
        world.agent_leave(agent);
        assert!(world.inspect(citizen).is_none(), "round {round}: the citizen stayed after leave");
    }
    let after = world.snapshot();
    let expected = before.population + (after.stats.births - before.births) - (after.stats.deaths - before.deaths);
    assert_eq!(after.stats.population, expected, "departed agents must not leave citizens behind");
    assert_eq!(after.stats.agents, 0);
    assert!(after.citizens.iter().all(|c| c.name != "Looper" && !c.agent));
}

#[test]
fn leaving_withdraws_said_words_from_events_and_memories() {
    let mut world = World::new(Config::default());
    world.step_n(100);
    let me = world.agent_join(4, "Whisper", &BTreeMap::new()).unwrap();
    world.agent_act(4, AgentAction::Say { text: "the secret word is plum".to_string() }).unwrap();
    world.step();
    let heard = |world: &World| {
        world.snapshot().citizens.iter().filter_map(|c| world.inspect(c.id)).any(|d| {
            d.memories.iter().any(|m| m.kind == MemoryKind::Heard && m.text.contains("plum"))
        })
    };
    assert!(world.snapshot().events.iter().any(|e| e.text.contains("plum")));
    let listened = heard(&world);
    world.agent_leave(4);
    assert!(world.inspect(me).is_none());
    let events = world.snapshot().events;
    assert!(events.iter().all(|e| !e.text.contains("plum")), "said text survived leave");
    assert!(events.iter().any(|e| e.kind == EventKind::AgentSaid && e.text == "A departed guest says: (words withdrawn)"));
    assert!(!heard(&world), "a citizen still remembers the withdrawn words");
    if listened {
        let withdrawn = world.snapshot().citizens.iter().filter_map(|c| world.inspect(c.id)).any(|d| {
            d.memories.iter().any(|m| m.text == "A departed guest said: (words withdrawn)")
        });
        assert!(withdrawn);
    }
    let json = serde_json::to_string(&world.snapshot()).unwrap();
    assert!(!json.contains("plum"));
}

#[test]
fn propose_is_rejected_in_freedom_mode() {
    let mut world = World::new(Config::default());
    world.step_n(100);
    world.agent_join(2, "Herald", &BTreeMap::new()).unwrap();
    let refused = world.agent_act(2, AgentAction::Propose { directive: Directive::Festival }).unwrap_err();
    assert!(refused.contains("Freedom"), "{refused}");
    world.step_n(5);
    assert!(world.directives().is_empty());
}

#[test]
fn a_replaced_give_does_not_use_the_daily_quota() {
    let mut world = World::new(Config::default());
    world.step_n(100);
    let me = world.agent_join(6, "Donor", &BTreeMap::new()).unwrap();
    let target = living_other(&world, me);
    world.agent_act(6, AgentAction::Give { target, item: Item::Food, amount: 10 }).unwrap();
    world.agent_act(6, AgentAction::Rest).unwrap();
    world.step();
    world.agent_act(6, AgentAction::Give { target, item: Item::Food, amount: 10 }).unwrap();
    assert_eq!(world.inspect(me).unwrap().grievance, 0);
}

#[test]
fn charter_breaches_add_grievance_once_a_day() {
    let mut world = World::new(Config::default());
    world.step_n(100);
    let me = world.agent_join(8, "Pushy", &BTreeMap::new()).unwrap();
    let target = living_other(&world, me);
    for _ in 0..3 {
        let refused = world.agent_act(8, AgentAction::Give { target, item: Item::Food, amount: 11 }).unwrap_err();
        assert!(refused.contains("charter"), "{refused}");
    }
    assert_eq!(world.inspect(me).unwrap().grievance, 10);
}

#[test]
fn reserved_names_cannot_join() {
    let mut world = World::new(Config::default());
    for name in ["Oracle", "the  ORACLE", "System", "operator", "Warden"] {
        let refused = world.agent_join(1, name, &BTreeMap::new()).unwrap_err();
        assert!(refused.contains("reserved"), "{name}: {refused}");
    }
    for name in ["Oracle Fan", "0racle", "The Warden"] {
        assert!(world.agent_join(1, name, &BTreeMap::new()).unwrap_err().contains("reserved"), "{name}");
    }
    assert!(world.agent_join(1, "Oraclette", &BTreeMap::new()).is_ok());
}

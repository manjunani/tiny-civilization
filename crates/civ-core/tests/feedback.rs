use std::collections::{BTreeMap, BTreeSet};

use civ_core::{AgentAction, Config, EventKind, FRAME_EVENT_LIMIT, SNAPSHOT_EVENT_LIMIT, World};

fn eight_years() -> World {
    let mut world = World::new(Config { seed: 42, ..Config::default() });
    world.step_n(720 * 8);
    world
}

fn camel_case(word: &str) -> bool {
    let letters: Vec<char> = word.chars().filter(char::is_ascii_alphabetic).collect();
    letters.len() > 2 && letters[1..].iter().any(char::is_ascii_uppercase) && letters[1..].iter().any(char::is_ascii_lowercase)
}

#[test]
fn eight_years_of_text_read_as_plain_english() {
    let world = eight_years();
    for entry in world.chronicle() {
        for wrong in ["1 settlements", "1 births", "1 deaths", "1 technologies", "1 years", "1 households", "1 settlers"] {
            let text = format!(" {} {}", entry.title, entry.text);
            assert!(!text.contains(&format!(" {wrong}")), "{text}");
        }
        assert!(!entry.title.split_whitespace().any(camel_case), "raw enum name in a title: {}", entry.title);
    }
    let frame = world.snapshot();
    for event in &frame.events {
        assert!(!event.title.is_empty());
        assert!(!event.title.split_whitespace().any(camel_case), "{}", event.title);
    }
    for settlement in &frame.settlements {
        let motto = &settlement.culture.motto;
        for plural in ["Roots", "Hands", "Stars", "Rivers", "Words", "Seeds"] {
            for singular_verb in ["binds", "endures", "remembers", "sleeps", "walks", "lights", "feeds", "outlasts", "keeps", "carries"] {
                assert!(!motto.contains(&format!("{plural} {singular_verb}")), "{motto}");
                assert!(!motto.contains(&format!("{plural} never {singular_verb}")), "{motto}");
            }
        }
    }
}

#[test]
fn no_two_living_citizens_of_one_settlement_share_a_name() {
    let world = eight_years();
    let mut seen: BTreeSet<(Option<u32>, String)> = BTreeSet::new();
    for citizen in world.snapshot().citizens {
        assert!(seen.insert((citizen.settlement, citizen.name.clone())), "two living citizens named {} in {:?}", citizen.name, citizen.settlement);
    }
}

#[test]
fn frames_carry_a_bounded_number_of_events() {
    let mut world = World::new(Config::default());
    world.step_n(4000);
    assert!(world.snapshot().events.len() > SNAPSHOT_EVENT_LIMIT);
    let recent = world.snapshot_recent(SNAPSHOT_EVENT_LIMIT);
    assert_eq!(recent.events.len(), SNAPSHOT_EVENT_LIMIT);
    assert_eq!(recent.events.last().map(|e| e.id), Some(world.last_event_id()));
    let delta = world.frame();
    assert!(delta.events.len() <= FRAME_EVENT_LIMIT);
    assert_eq!(delta.events.last().map(|e| e.id), Some(world.last_event_id()), "the newest events are kept");
    world.step();
    assert!(world.frame().events.len() < 50);
}

#[test]
fn the_net_explains_why_it_is_quiet() {
    let world = eight_years();
    let frame = world.snapshot();
    assert!(frame.net_questions.is_empty());
    let status = &frame.net_status;
    assert!(!status.asking);
    assert!(status.next_question_tick.is_none());
    assert!(status.waiting_for.iter().any(|reason| reason.contains("Internet")), "{status:?}");
    assert!(status.waiting_for.iter().any(|reason| reason.contains("Relay")), "{status:?}");
}

#[test]
fn a_recap_is_three_short_lines() {
    let world = eight_years();
    let recap = world.recap();
    assert_eq!(recap.lines.len(), 3);
    assert!(recap.lines[0].starts_with(&format!("Year {}", recap.year)), "{:?}", recap.lines);
    assert!(recap.lines.iter().all(|line| line.len() < 160 && line.ends_with('.')), "{:?}", recap.lines);
    assert!(recap.lines[2].contains("Escape Ladder") || recap.lines[2].contains("escaped"), "{:?}", recap.lines);
}

#[test]
fn observe_lists_what_an_agent_can_do_and_why_not() {
    let mut world = World::new(Config::default());
    world.step_n(100);
    world.agent_join(3, "Wren", &BTreeMap::new()).unwrap();
    let observation = world.agent_observe(3).unwrap();
    let farm = observation.valid_actions.iter().find(|option| option.action == "Farm").unwrap();
    assert!(!farm.available);
    assert!(farm.reason.as_deref().unwrap_or_default().contains("Agriculture"), "{farm:?}");
    let reincarnate = observation.valid_actions.iter().find(|option| option.action == "Reincarnate").unwrap();
    assert!(!reincarnate.available);
    assert!(observation.valid_actions.iter().find(|option| option.action == "Say").unwrap().available);
    assert_eq!(observation.valid_actions.len(), civ_core::ACTION_KINDS.len());
    world.agent_act(3, AgentAction::Say { text: "Hello".to_string() }).unwrap();
    assert_eq!(world.agent_pending(3), Some(true));
    assert_eq!(world.agent_observe(3).unwrap().pending_action.as_deref(), Some("Say"));
    world.step();
    assert_eq!(world.agent_pending(3), Some(false));
    let outcome = world.agent_outcome(3).unwrap();
    assert_eq!(outcome.action, "Say");
    assert!(outcome.started);
    assert!(outcome.tick + 1 >= world.snapshot().tick && outcome.tick <= world.snapshot().tick);
}

#[test]
fn a_dormant_agent_keeps_its_citizen_and_wakes_on_return() {
    let mut world = World::new(Config::default());
    world.step_n(100);
    let citizen = world.agent_join(5, "Moss", &BTreeMap::new()).unwrap();
    assert!(world.agent_sleep(5));
    assert!(!world.agent_sleep(5), "sleeping twice does nothing");
    world.step_n(60);
    let frame = world.snapshot();
    let view = frame.citizens.iter().find(|c| c.id == citizen).unwrap();
    assert!(view.agent && view.dormant);
    assert_eq!(frame.stats.dormant_agents, 1);
    assert!(world.agent_observe(5).unwrap().dormant);
    assert!(frame.events.iter().any(|e| e.kind == EventKind::AgentDormant && e.citizens.contains(&citizen)));
    assert!(world.agent_wake(5));
    let frame = world.snapshot();
    assert_eq!(frame.stats.dormant_agents, 0);
    assert!(!frame.citizens.iter().find(|c| c.id == citizen).unwrap().dormant);
    assert!(frame.events.iter().any(|e| e.kind == EventKind::AgentReturned));
    let json = serde_json::to_value(&frame).unwrap();
    assert!(json["citizens"].as_array().unwrap().iter().all(|c| c.get("dormant").is_none()), "dormant is only sent when true");
}

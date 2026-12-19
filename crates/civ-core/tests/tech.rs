use civ_core::{Command, Config, EventKind, TECH_ORDER, Tech, World};

fn assert_prerequisites_hold(known: &[Tech]) {
    for (position, tech) in known.iter().enumerate() {
        for pre in tech.prerequisites() {
            let pre_position = known.iter().position(|t| t == pre);
            assert!(pre_position.is_some_and(|p| p < position), "{tech:?} came before its prerequisite {pre:?}");
        }
    }
}

#[test]
fn discovery_starts_with_tools_and_never_reaches_sailing_on_the_island() {
    let mut world = World::new(Config::default());
    world.step_n(4000);
    let known = world.snapshot().stats.technologies;
    assert!(known.len() >= 3, "{known:?}");
    assert_eq!(known[0], Tech::Tools);
    assert!(!known.contains(&Tech::Sailing));
    assert!(known.iter().all(|tech| TECH_ORDER.contains(tech)));
    let settlement_known: Vec<Tech> = world.snapshot().settlements.iter().flat_map(|s| s.known.clone()).collect();
    assert!(settlement_known.iter().all(|tech| known.contains(tech)), "the world view is the union of settlements");
}

#[test]
fn granting_internet_pulls_in_its_prerequisites_but_the_net_stays_sealed() {
    let mut world = World::new(Config::default());
    world.step_n(300);
    world.apply(Command::GrantTech { tech: Tech::Internet }).unwrap();
    let known = world.snapshot().stats.technologies;
    assert!(known.contains(&Tech::Internet));
    for tech in [Tech::Computing, Tech::Radio, Tech::Electricity, Tech::Engineering, Tech::Bronze, Tech::Mathematics, Tech::Writing] {
        assert!(known.contains(&tech), "missing prerequisite {tech:?}");
    }
    assert_prerequisites_hold(&known);
    assert_eq!(world.snapshot().stats.era, civ_core::Era::Information);
    world.step_n(48);
    let events = world.frame().events;
    assert!(!events.iter().any(|e| e.kind == EventKind::QuestionAsked), "questions need the Relay rung");
    assert!(world.open_questions().is_empty());
    let era_events: Vec<_> = events.iter().filter(|e| e.kind == EventKind::EraReached).collect();
    assert!(!era_events.is_empty());
    assert!(era_events.iter().all(|e| e.summary.is_some()), "era events carry a summary");
}

use std::collections::BTreeMap;

use civ_core::{Command, Config, EventKind, Frame, MapKind, Mode, World};

const REALM_KINDS: [EventKind; 36] = [
    EventKind::FaithBorn,
    EventKind::TempleBuilt,
    EventKind::HolyDay,
    EventKind::Pilgrimage,
    EventKind::FaithSpread,
    EventKind::FaithSchism,
    EventKind::Omen,
    EventKind::CurrencyAdopted,
    EventKind::MarketOpened,
    EventKind::RoadWorn,
    EventKind::RichAndPoor,
    EventKind::Alliance,
    EventKind::War,
    EventKind::Battle,
    EventKind::Peace,
    EventKind::Tribute,
    EventKind::League,
    EventKind::CraftInvented,
    EventKind::CraftLost,
    EventKind::EpicSung,
    EventKind::Flood,
    EventKind::Wildfire,
    EventKind::Earthquake,
    EventKind::DroughtBegan,
    EventKind::DroughtEnded,
    EventKind::ClimateShift,
    EventKind::Exodus,
    EventKind::DefenseBuilt,
    EventKind::HerdTamed,
    EventKind::Nomads,
    EventKind::DistantCradle,
    EventKind::FirstContact,
    EventKind::Outbreak,
    EventKind::OutbreakEnded,
    EventKind::Quarantine,
    EventKind::Blame,
];

fn run(config: Config, years: u64, samples: &mut Vec<String>, counts: &mut BTreeMap<String, u32>) -> Frame {
    let tpy = u64::from(config.ticks_per_year);
    let mut world = World::new(config);
    while world.tick() < years * tpy {
        world.step_n(240);
        for event in world.frame().events {
            assert!(event.drama <= 100 && !event.drama_tag.is_empty(), "{:?} lacks drama", event.kind);
            if REALM_KINDS.contains(&event.kind) {
                assert!(!event.title.is_empty() && !event.text.is_empty());
                let seen = counts.entry(format!("{:?}", event.kind)).or_insert(0);
                if *seen < 2 {
                    samples.push(format!("[{} {}] {}: {}", event.drama, event.drama_tag, event.title, event.text));
                }
                *seen += 1;
            }
        }
        if world.snapshot().stats.population == 0 {
            break;
        }
    }
    world.snapshot()
}

#[test]
#[ignore = "story sampler: cargo test -p civ-core --test realm -- --ignored --nocapture"]
fn sample_the_realm_stories() {
    let seeds: u64 = std::env::var("SEEDS").ok().and_then(|v| v.parse().ok()).unwrap_or(3);
    let years: u64 = std::env::var("YEARS").ok().and_then(|v| v.parse().ok()).unwrap_or(40);
    for map in [MapKind::Earth, MapKind::Island] {
        let mut counts = BTreeMap::new();
        for seed in 1..=seeds {
            let mut samples = Vec::new();
            let frame = run(Config { seed, map, ..Config::default() }, years, &mut samples, &mut counts);
            if seed == 1 {
                for line in samples {
                    println!("{map:?} {line}");
                }
                let size = |value: serde_json::Value| value.to_string().len();
                println!(
                    "{map:?} final lists: religions {} caravans {} roads {} ties {} leagues {} herds {} hazards {} outbreaks {} cradle {}",
                    size(serde_json::json!(frame.religions)),
                    size(serde_json::json!(frame.caravans)),
                    size(serde_json::json!(frame.roads)),
                    size(serde_json::json!(frame.ties)),
                    size(serde_json::json!(frame.leagues)),
                    size(serde_json::json!(frame.herds)),
                    size(serde_json::json!(frame.hazards)),
                    size(serde_json::json!(frame.outbreaks)),
                    size(serde_json::json!(frame.cradle)),
                );
                for settlement in &frame.settlements {
                    println!("{map:?} {}: {:?}", settlement.name, settlement.culture.lines);
                }
            }
        }
        println!("{map:?} totals over {seeds} seeds and {years} years: {counts:?}");
    }
}

#[test]
fn realm_lists_stay_bounded_and_the_far_people_wake() {
    let mut world = World::new(Config { seed: 3, map: MapKind::Earth, ..Config::default() });
    let tpy = u64::from(world.config().ticks_per_year);
    let mut cradle = false;
    while world.tick() < 22 * tpy {
        world.step_n(720);
        let frame = world.snapshot();
        assert!(frame.religions.len() <= 12);
        assert!(frame.caravans.len() <= 24);
        assert!(frame.roads.len() <= 800);
        assert!(frame.ties.len() <= 28);
        assert!(frame.herds.len() <= 8);
        assert!(frame.hazards.len() <= 16);
        assert!(frame.outbreaks.len() <= 8);
        cradle |= frame.cradle.is_some();
    }
    let frame = world.snapshot();
    assert!(cradle, "the distant cradle wakes around Year 20 on Earth");
    assert!(!frame.herds.is_empty(), "herds roam the Earth map");
    let value = serde_json::to_value(&frame).unwrap();
    assert!(value["settlements"][0]["culture"]["lines"].as_array().is_some_and(|lines| lines.len() >= 4));
}

#[test]
fn guide_powers_are_read_as_omens() {
    let mut world = World::new(Config { seed: 42, mode: Mode::Directive, ..Config::default() });
    while world.snapshot().settlements.is_empty() && world.tick() < 4 * 720 {
        world.step_n(24);
    }
    let frame = world.snapshot();
    let settlement = frame.settlements.first().expect("a settlement within four years");
    let _ = world.frame();
    world.apply(Command::Meteor { x: settlement.x.saturating_add(4), y: settlement.y }).unwrap();
    let events = world.frame().events;
    assert!(events.iter().any(|e| e.kind == EventKind::Omen && e.text.contains("meteor")), "{events:?}");
}

#[test]
fn realm_runs_are_deterministic() {
    let run_once = || {
        let mut world = World::new(Config { seed: 11, map: MapKind::Earth, ..Config::default() });
        world.step_n(6 * 720);
        serde_json::to_string(&world.snapshot()).unwrap()
    };
    assert_eq!(run_once(), run_once());
}

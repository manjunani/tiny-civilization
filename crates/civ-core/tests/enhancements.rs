use std::collections::BTreeMap;

use civ_core::{Config, EventKind, Frame, MapKind, World};

const STORY_KINDS: [EventKind; 25] = [
    EventKind::FamineDilemma,
    EventKind::TabooBroken,
    EventKind::CultureShift,
    EventKind::PlaceRenamed,
    EventKind::FirstTranslator,
    EventKind::WonderBegun,
    EventKind::WonderPhase,
    EventKind::WonderCompleted,
    EventKind::WonderRuined,
    EventKind::HouseFounded,
    EventKind::HouseHeir,
    EventKind::GuildFounded,
    EventKind::GuildMaster,
    EventKind::Surpassed,
    EventKind::NemesisSworn,
    EventKind::Duel,
    EventKind::RivalTheft,
    EventKind::Reconciled,
    EventKind::FeudInherited,
    EventKind::ProphecyMade,
    EventKind::ProphecyKept,
    EventKind::ProphecyBroken,
    EventKind::MemorialRaised,
    EventKind::Remembrance,
    EventKind::RuinsFound,
];

fn tally(config: Config, years: u64) -> (BTreeMap<String, u32>, Vec<String>, Frame) {
    let tpy = u64::from(config.ticks_per_year);
    let mut world = World::new(config);
    let mut counts: BTreeMap<String, u32> = BTreeMap::new();
    let mut samples: Vec<String> = Vec::new();
    while world.tick() < years * tpy {
        world.step_n(240);
        for event in world.frame().events {
            assert!(event.drama <= 100);
            assert!(!event.drama_tag.is_empty(), "{:?} has no drama tag", event.kind);
            if STORY_KINDS.contains(&event.kind) {
                let key = format!("{:?}", event.kind);
                let seen = counts.entry(key).or_insert(0);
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
    (counts, samples, world.snapshot())
}

fn world_frame_without_events(frame: &Frame) -> Frame {
    Frame { events: Vec::new(), ..frame.clone() }
}

#[test]
#[ignore = "story sampler: cargo test -p civ-core --test enhancements -- --ignored --nocapture"]
fn sample_the_new_stories() {
    let seeds: u64 = std::env::var("SEEDS").ok().and_then(|v| v.parse().ok()).unwrap_or(3);
    let years: u64 = std::env::var("YEARS").ok().and_then(|v| v.parse().ok()).unwrap_or(30);
    for map in [MapKind::Island, MapKind::Earth] {
        let mut total: BTreeMap<String, u32> = BTreeMap::new();
        for seed in 1..=seeds {
            let (counts, samples, frame) = tally(Config { seed, map, ..Config::default() }, years);
            for (kind, count) in counts {
                *total.entry(kind).or_insert(0) += count;
            }
            if seed == 1 {
                for line in samples {
                    println!("{map:?} {line}");
                }
                let size = |value: serde_json::Value| value.to_string().len();
                let sizes = [
                    ("wonders", size(serde_json::json!(frame.wonders))),
                    ("houses", size(serde_json::json!(frame.houses))),
                    ("rivalries", size(serde_json::json!(frame.rivalries))),
                    ("prophecies", size(serde_json::json!(frame.prophecies))),
                    ("graves", size(serde_json::json!(frame.graves))),
                    ("stones", size(serde_json::json!(frame.stones))),
                    ("ruins", size(serde_json::json!(frame.ruins))),
                    ("settlements", size(serde_json::json!(frame.settlements))),
                    ("whole frame", size(serde_json::json!(world_frame_without_events(&frame)))),
                ];
                println!("{map:?} bytes in the final frame: {sizes:?}");
                for settlement in &frame.settlements {
                    println!("{map:?} {}: {:?} exonyms {:?}", settlement.name, settlement.culture.lines, settlement.exonyms);
                }
            }
        }
        println!("{map:?} totals over {seeds} seeds and {years} years: {total:?}");
    }
}

#[test]
fn every_event_carries_a_drama_score_and_tag() {
    let (_, _, frame) = tally(Config { seed: 42, ..Config::default() }, 3);
    assert!(frame.events.iter().all(|event| event.drama >= 1 && !event.drama_tag.is_empty()));
    assert_eq!(EventKind::Escape.drama().0, 100);
    assert!(EventKind::Raid.drama().0 > EventKind::Trade.drama().0);
}

#[test]
fn story_lists_in_frames_stay_bounded() {
    let mut world = World::new(Config { seed: 3, map: MapKind::Earth, ..Config::default() });
    let tpy = u64::from(world.config().ticks_per_year);
    while world.tick() < 20 * tpy {
        world.step_n(720);
        let frame = world.snapshot();
        assert!(frame.wonders.len() <= 24);
        assert!(frame.graves.len() <= 40);
        assert!(frame.stones.len() <= 24);
        assert!(frame.ruins.len() <= 16);
        assert!(frame.rivalries.len() <= 16);
        assert!(frame.houses.len() <= 24);
        assert!(frame.prophecies.len() <= 20);
    }
    let frame = world.snapshot();
    assert!(!frame.graves.is_empty(), "twenty years should leave graves");
    assert!(!frame.houses.is_empty(), "twenty years should found a house");
    let value = serde_json::to_value(&frame).unwrap();
    let settlement = &value["settlements"][0];
    assert!(settlement["culture"]["lines"].as_array().is_some_and(|lines| lines.len() >= 4));
    assert!(settlement.get("faith").is_some() && settlement.get("founded_year").is_some());
}

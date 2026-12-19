use super::*;
use crate::earth::MapKind;
use crate::world::{Command, Config};

fn type_one_world(seed: u64, climber: Climber) -> World {
    let mut world = World::new(Config { seed, map: MapKind::Earth, ..Config::default() });
    world.step_n(24 * 30 * 2);
    world.cosmos.planet.singularity_seen = true;
    world.cosmos.climber = climber;
    world.cosmos.millidex = TYPE_ONE_MILLIDEX + 50;
    world.cosmos.reach_tier(1);
    enter_eons(&mut world).unwrap();
    world
}

fn climber_for(seed: u64) -> Climber {
    if seed % 3 == 0 { Climber::Machine } else { Climber::Concord }
}

#[test]
fn the_ledger_total_equals_bands_plus_settlements() {
    let mut world = World::new(Config { seed: 5, ..Config::default() });
    world.step_n(24 * 50);
    let cosmos = &world.cosmos;
    for source in energy::LEDGER_ORDER {
        let parts: u64 = cosmos.band_ledger.units(source) + cosmos.settlement_ledgers.iter().map(|(_, l)| l.units(source)).sum::<u64>();
        assert_eq!(cosmos.ledger.units(source), parts, "{source:?}");
    }
    assert!(cosmos.ledger.units(EnergySource::Food) > 0);
    let k = world.kardashev();
    assert!(k.milli > 100 && k.milli < 400, "a young band should sit low in Type 0, got {}", k.milli);
    assert!(k.sources.windows(2).all(|pair| pair[0].millidex >= pair[1].millidex));
}

#[test]
fn reading_the_ledger_never_changes_the_world() {
    let mut quiet = World::new(Config { seed: 9, ..Config::default() });
    let mut watched = quiet.clone();
    for _ in 0..40 {
        quiet.step_n(24);
        watched.step_n(24);
        let _ = watched.frame();
        let _ = watched.kardashev();
        let _ = watched.cosmos();
        let _ = watched.cosmos_frame();
        let _ = watched.universe_summary();
    }
    assert_eq!(quiet.state_hash(), watched.state_hash());
    assert_eq!(quiet.cosmos_hash(), watched.cosmos_hash());
}

#[test]
fn enter_eons_is_refused_below_type_one_and_freezes_earth_after() {
    let mut world = World::new(Config { seed: 3, ..Config::default() });
    world.step_n(24 * 3);
    let refused = world.apply(Command::EnterEons);
    assert!(refused.is_err());
    let mut world = type_one_world(4, Climber::Concord);
    let tick = world.tick();
    world.step_n(500);
    assert_eq!(world.tick(), tick, "Earth stops once the Eons begin");
    assert!(world.apply(Command::EnterEons).is_err());
    let view = world.cosmos();
    assert_eq!(view.phase, Phase::Eons);
    assert!(view.planet.as_ref().is_some_and(|p| p.detail == Detail::Summary));
    assert!(view.system.as_ref().is_some_and(|s| s.detail == Detail::Full));
}

#[test]
fn eons_are_deterministic_and_respect_their_caps() {
    let mut a = type_one_world(11, Climber::Machine);
    let mut b = a.clone();
    for _ in 0..20 {
        a.cosmos_step(100);
        b.cosmos_step(100);
        assert_eq!(a.cosmos_hash(), b.cosmos_hash());
    }
    let cosmos = &a.cosmos;
    assert!(cosmos.heroes.len() <= heroes::HERO_CAP);
    assert!(cosmos.colonies.iter().filter(|c| matches!(c.home, Home::Body(_))).count() <= system::SYSTEM_COLONY_CAP + 1);
    if let Some(galaxy) = &cosmos.galaxy {
        assert!(galaxy.ships.len() + galaxy.messages.len() <= galaxy::FLIGHT_CAP);
        assert!(galaxy.fronts.len() <= galaxy::FRONT_CAP);
    }
    for colony in &cosmos.colonies {
        for row in colony.alleles.iter() {
            assert_eq!(row.iter().map(|f| u32::from(*f)).sum::<u32>(), 1000, "{}", colony.name);
        }
    }
    let first: Vec<String> = cosmos.heroes.iter().map(|h| h.name.clone()).collect();
    let again: Vec<String> = b.cosmos.heroes.iter().map(|h| h.name.clone()).collect();
    assert_eq!(first, again);
}

#[test]
fn colony_alleles_stay_inside_the_earth_founder_set() {
    let mut world = type_one_world(21, Climber::Concord);
    let earth = world.cosmos.summary.as_ref().unwrap().alleles;
    world.cosmos_step(600);
    for colony in &world.cosmos.colonies {
        for (locus, row) in colony.alleles.iter().enumerate() {
            for (index, freq) in row.iter().enumerate() {
                if earth[locus][index] == 0 {
                    assert_eq!(*freq, 0, "{} gained allele {index} at locus {locus}", colony.name);
                }
            }
        }
    }
}

#[test]
fn a_fork_diverges_only_after_a_differing_command() {
    let mut world = World::new(Config { seed: 14, mode: crate::world::Mode::Directive, ..Config::default() });
    world.step_n(24 * 10);
    let mut fork = world.clone();
    world.step_n(24 * 5);
    fork.step_n(24 * 5);
    assert_eq!(world.cosmos_hash(), fork.cosmos_hash());
    fork.apply(Command::DropFood { x: 40, y: 30, amount: 4000 }).unwrap();
    world.step_n(24 * 40);
    fork.step_n(24 * 40);
    assert_ne!(world.state_hash(), fork.state_hash());
}

#[test]
fn heroes_name_an_earth_ancestor_when_one_carried_the_allele() {
    let mut world = type_one_world(8, Climber::Concord);
    world.cosmos_step(800);
    let with_ancestor = world.cosmos.heroes.iter().filter(|h| h.ancestor.is_some()).count();
    assert!(world.cosmos.heroes.is_empty() || with_ancestor > 0);
    for hero in &world.cosmos.heroes {
        if let Some((id, name)) = &hero.ancestor {
            assert!(hero.name.contains(name.as_str()), "{} should carry {name}", hero.name);
            assert!(*id > 0);
        }
    }
}

#[test]
fn the_cosmos_view_and_frame_follow_the_contract() {
    let mut world = type_one_world(2, Climber::Machine);
    let json = serde_json::to_value(world.cosmos()).unwrap();
    for key in ["phase", "tier", "turn", "turn_years", "year", "kardashev", "colonies", "heroes", "events"] {
        assert!(json.get(key).is_some(), "missing {key}");
    }
    assert_eq!(json["phase"], "Eons");
    assert!(world.cosmos_frame().is_empty());
    let bodies = serde_json::to_value(World::cosmos_bodies()).unwrap();
    assert_eq!(bodies["bodies"].as_array().unwrap().len(), 10);
    assert_eq!(bodies["bodies"][0]["parent"], serde_json::Value::Null);
    assert_eq!(world.cosmos_stars().len(), galaxy::STARS * 8);
    let summary = serde_json::to_value(world.universe_summary()).unwrap();
    assert!(summary["k_curve"].as_array().unwrap().len() <= multiverse::SUMMARY_POINTS);
    assert!(summary.get("parent").is_none());
}

#[test]
fn the_galaxy_frame_has_the_tccf_layout_and_messages_wait_for_arrival() {
    let mut world = type_one_world(17, Climber::Concord);
    let cosmos = &mut world.cosmos;
    cosmos.tier = 2;
    for colony in cosmos.colonies.iter_mut() {
        colony.known.insert(SpaceTech::SolarSwarm);
        colony.known.insert(SpaceTech::Cryosleep);
        colony.known.insert(SpaceTech::InterstellarSail);
    }
    cosmos.transitions();
    assert!(cosmos.galaxy.is_some());
    let bytes = world.cosmos_frame();
    assert_eq!(&bytes[0..4], b"TCCF");
    assert_eq!(u16::from_le_bytes([bytes[4], bytes[5]]), 1);
    let count = u32::from_le_bytes([bytes[14], bytes[15], bytes[16], bytes[17]]) as usize;
    assert_eq!(count, galaxy::STARS);
    let tail_at = 18 + 4 * count;
    let tail_len = u32::from_le_bytes([bytes[tail_at], bytes[tail_at + 1], bytes[tail_at + 2], bytes[tail_at + 3]]) as usize;
    let tail: serde_json::Value = serde_json::from_slice(&bytes[tail_at + 4..tail_at + 4 + tail_len]).unwrap();
    assert!(tail["signals"].is_array() && tail["pulses"].is_array() && tail["events"].is_array());
    assert_eq!(bytes[18], 1, "Sol is owned by the home front");
    let cosmos = &mut world.cosmos;
    let far = 1500u16;
    let galaxy = cosmos.galaxy.as_mut().unwrap();
    galaxy.owner[usize::from(far)] = 2;
    galaxy.fronts.push(999);
    galaxy.capitals.push(far);
    galaxy.dark.push(false);
    galaxy.heard.push(false);
    galaxy.counts.push(1);
    let mut probe = new_colony(999, "Probe".to_string(), Home::Star(u32::from(far)), cosmos.colony(0), cosmos.turn);
    probe.known = colony::SpaceSet::default();
    probe.known.insert(SpaceTech::InterstellarSail);
    cosmos.colonies.push(probe);
    let turn = cosmos.turn;
    let delay = 7;
    cosmos.galaxy.as_mut().unwrap().messages.push(galaxy::Message {
        from: 0,
        to: far,
        sent: turn,
        arrive: turn + delay,
        kind: PulseKind::Knowledge,
        owner: 1,
        tech: Some(SpaceTech::Antimatter),
    });
    for step in 1..=delay {
        cosmos.turn += 1;
        galaxy::step_messages_for_test(cosmos);
        let known = cosmos.colony(999).unwrap().known.has(SpaceTech::Antimatter);
        assert_eq!(known, step == delay, "turn {step} of {delay}");
    }
}

fn eons_report(seeds: u64, turns: u32) -> [u32; 6] {
    let rows: Vec<(u64, u8, Ending, Vec<(u8, u64)>, u64, String)> = (1..=seeds)
        .map(|seed| {
            let mut world = type_one_world(seed, climber_for(seed));
            world.cosmos_step(turns);
            let marks = world.cosmos.marks.iter().map(|m| (m.tier, m.turn)).collect();
            let c = &world.cosmos;
            let live = c.colonies.iter().filter(|x| x.alive() && x.id != 0).count();
            let notes = format!(
                "secured {} swarm {} per mille, {live} colonies alive, {} stars, {} galaxies",
                c.system.secured,
                c.system.share_milli(),
                c.galaxy.as_ref().map_or(0, |g| g.reached()),
                c.universe.as_ref().map_or(0, |u| u.reached_count()),
            );
            (seed, c.tier, c.ending, marks, c.turn, notes)
        })
        .collect();
    let mut reached = [0u32; 6];
    for (seed, tier, ending, marks, turns, notes) in &rows {
        for slot in reached.iter_mut().take(usize::from(*tier) + 1) {
            *slot += 1;
        }
        println!("seed {seed:>3}: tier {tier} ending {ending:?} after {turns} turns, marks {marks:?} {notes}");
    }
    println!("reached per tier {reached:?}");
    for t in 2..6 {
        if reached[t - 1] > 0 {
            println!("P({t}|{}) = {}/{} = {}%", t - 1, reached[t], reached[t - 1], reached[t] * 100 / reached[t - 1]);
        }
    }
    reached
}

#[test]
#[ignore]
fn eons_rate_report() {
    let reached = eons_report(30, 20_000);
    let rate = |tier: usize| reached[tier] * 100 / reached[tier - 1].max(1);
    assert!((60..=80).contains(&rate(2)), "II given I is {}%", rate(2));
    assert!((30..=50).contains(&rate(3)), "III given II is {}%", rate(3));
    assert!((15..=35).contains(&rate(4)), "IV given III is {}%", rate(4));
}

#[test]
fn auto_eons_can_be_switched_off() {
    let mut world = World::new(Config { seed: 6, ..Config::default() });
    world.cosmos.type_one_tick = Some(0);
    world.tick = u64::from(world.config.ticks_per_year) * EONS_DELAY_YEARS;
    assert!(eons_due(&world));
    let mut held = World::new(Config { seed: 6, auto_eons: false, ..Config::default() });
    held.cosmos.type_one_tick = Some(0);
    held.tick = world.tick;
    assert!(!eons_due(&held));
    assert!(!held.config().auto_eons);
    let parsed: Config = serde_json::from_str(r#"{"seed":6}"#).unwrap();
    assert!(parsed.auto_eons, "older configs keep the automatic Eons");
}

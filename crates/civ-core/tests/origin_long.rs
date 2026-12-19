use std::time::Instant;

use civ_core::origin::{OriginConfig, OriginWorld};

fn ticks_from_env(default: u64) -> u64 {
    std::env::var("ORIGIN_TICKS").ok().and_then(|value| value.parse().ok()).unwrap_or(default)
}

#[test]
#[ignore = "long run: cargo test --release -p civ-core --test origin_long -- --ignored --nocapture"]
fn seed_42_lives_for_200k_ticks() {
    let total = ticks_from_env(200_000);
    let seed = std::env::var("ORIGIN_SEED").ok().and_then(|value| value.parse().ok()).unwrap_or(42);
    let mut world = OriginWorld::new(OriginConfig { seed, ..OriginConfig::default() }).expect("origin world");
    let cap = world.max_organisms();
    println!("total matter {}", world.total_matter());
    let started = Instant::now();
    let mut chunk_started = Instant::now();
    let mut origin_events_before = world.origin_event_count();
    let report_every = (total / 20).max(1000);
    let mut samples: Vec<usize> = Vec::with_capacity(total as usize);
    let mut near_cap = 0u64;
    let mut done = 0;
    while done < total {
        let step = report_every.min(total - done);
        for _ in 0..step {
            world.step();
            assert!(world.organism_count() <= cap, "population above the cap at tick {}", world.tick());
            if world.tick() > 10_000 {
                samples.push(world.organism_count());
                if world.organism_count() * 100 >= cap * 98 {
                    near_cap += 1;
                }
            }
            if world.organism_count() == 0 {
                assert!(world.origin_event_count() > origin_events_before, "extinct without an origin event at tick {}", world.tick());
            }
        }
        origin_events_before = world.origin_event_count();
        done += step;
        let stats = world.stats();
        let rate = step as f64 / chunk_started.elapsed().as_secs_f64();
        chunk_started = Instant::now();
        println!(
            "tick {:>7} organisms {:>5} species {:>4} (total {:>5}) col {:>3} bio {:>6} det {:>5} built {:>4} gen {:>5} gen_ticks {:>4} births {:>7} mated {:>6} bites {:>6}/{:>6} rate {:>6.0} t/s",
            world.tick(),
            stats.organisms,
            stats.species_alive,
            stats.species_total,
            stats.colonies,
            stats.biomass,
            stats.detritus,
            stats.built,
            stats.max_generation,
            stats.generation_ticks,
            stats.births,
            stats.mating_births,
            stats.stranger_bites,
            stats.bites,
            rate
        );
    }
    println!("elapsed {:.1}s, {:.0} ticks/s overall", started.elapsed().as_secs_f64(), total as f64 / started.elapsed().as_secs_f64());
    if !samples.is_empty() {
        let mut sorted = samples.clone();
        sorted.sort_unstable();
        println!(
            "population after tick 10000: min {} median {} max {}; within 2% of the cap {:.1}% of ticks",
            sorted[0],
            sorted[sorted.len() / 2],
            sorted[sorted.len() - 1],
            near_cap as f64 * 100.0 / samples.len() as f64
        );
    }
    println!("species alive at the end {}", world.species_alive());
    for milestone in world.milestones() {
        println!("milestone {:?} at tick {}: {}", milestone.kind, milestone.tick, milestone.text);
    }
    let tree = world.tree();
    let mut living = tree.living.clone();
    living.sort_by_key(|species| std::cmp::Reverse(species.population));
    for species in living.iter().take(12) {
        let name = tree.nodes.iter().find(|node| node.id == species.id).map(|node| node.name.clone()).unwrap_or_default();
        println!("species {:>5} {:<28} population {:>5} body {:?}", species.id, name, species.population, &species.body[..12]);
    }
    if let Some(top) = living.first() {
        let sample = world.inspect_species(top.id);
        if let Some(detail) = sample {
            for rule in &detail.rules {
                println!("  rule fired {:>6}{}: {}", rule.fired_count, if rule.new_in_this_generation { " new" } else { "" }, rule.text);
            }
        }
    }
    assert!(world.species_alive() >= 5, "only {} species alive at the end", world.species_alive());
}

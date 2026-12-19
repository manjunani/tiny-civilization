use std::io::Write;

use civ_core::World;
use civ_server::Settings;
use civ_server::sim::{spectator_frame, spectator_terrain, world_config};

const YEARS: u64 = 2;

fn percentile(sorted: &[usize], percent: usize) -> usize {
    let index = (sorted.len() * percent).div_ceil(100).saturating_sub(1);
    sorted[index.min(sorted.len() - 1)]
}

fn frames_every(ticks_between: u32, dump: Option<&mut std::fs::File>) -> Vec<usize> {
    let settings = Settings::default();
    let config = world_config(&settings);
    let ticks_per_year = u64::from(config.ticks_per_year);
    let mut world = World::new(config);
    let _ = world.frame();
    let mut sizes = Vec::new();
    let mut dump = dump;
    while world.tick() < YEARS * ticks_per_year {
        world.step_n(ticks_between);
        let text = spectator_frame(&world.frame()).expect("a frame serialises");
        sizes.push(text.len());
        if let Some(file) = dump.as_deref_mut() {
            writeln!(file, "{}", text.as_str()).expect("the dump file is writable");
        }
    }
    sizes.sort_unstable();
    sizes
}

#[test]
#[ignore = "measurement: cargo test -p civ-server --test frame_sizes -- --ignored --nocapture"]
fn spectator_frame_sizes_over_two_years() {
    let settings = Settings::default();
    let world = World::new(world_config(&settings));
    let terrain = spectator_terrain(&serde_json::to_string(&world.terrain()).unwrap());
    let mut dump = std::env::var("FRAME_DUMP").ok().map(|path| std::fs::File::create(path).expect("FRAME_DUMP is writable"));
    if let Some(file) = dump.as_mut() {
        writeln!(file, "{}", terrain.as_str()).unwrap();
    }
    let ticks_per_frame = (settings.ticks_per_second / settings.spectator_fps).max(1);
    let normal = frames_every(ticks_per_frame, dump.as_mut());
    let slow = frames_every(ticks_per_frame * 2, None);
    println!("terrain message: {} bytes (sent once per spectator)", terrain.len());
    for (label, sizes) in [("default rate", &normal), ("1 frame a second", &slow)] {
        let total: usize = sizes.iter().sum();
        println!(
            "{label}: {} frames, median {} bytes, p95 {} bytes, max {} bytes, mean {} bytes",
            sizes.len(),
            percentile(sizes, 50),
            percentile(sizes, 95),
            sizes[sizes.len() - 1],
            total / sizes.len()
        );
    }
    let mut world = World::new(world_config(&settings));
    world.agent_join(1, "Wren", &std::collections::BTreeMap::new()).expect("an agent joins");
    let mut observations = Vec::new();
    for _ in 0..YEARS * 12 {
        world.step_n(60);
        if let Some(observation) = world.agent_observe(1) {
            observations.push(serde_json::to_string(&observation).unwrap().len());
        }
    }
    observations.sort_unstable();
    if !observations.is_empty() {
        println!(
            "agent observation: median {} bytes, p95 {} bytes, max {} bytes",
            percentile(&observations, 50),
            percentile(&observations, 95),
            observations[observations.len() - 1]
        );
    }
    assert!(!normal.is_empty());
}

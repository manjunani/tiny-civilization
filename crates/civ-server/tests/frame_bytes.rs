use civ_core::World;
use civ_server::Settings;
use civ_server::delta::ColdLists;
use civ_server::sim::{spectator_frame, world_config};
use tokio::time::{Duration, Instant};

const SAMPLES: usize = 600;

fn median(mut sizes: Vec<usize>) -> usize {
    sizes.sort_unstable();
    sizes[sizes.len() / 2]
}

fn measure_at(world: &mut World, ticks_per_frame: u32, period: Duration) -> (usize, usize, usize) {
    let mut cold = ColdLists::default();
    let start = Instant::now();
    let _ = cold.delta(&world.frame(), start);
    let mut full = Vec::new();
    let mut compact = Vec::new();
    for sample in 0..SAMPLES {
        world.step_n(ticks_per_frame);
        let frame = world.frame();
        full.push(spectator_frame(&frame).expect("a frame serialises").len());
        compact.push(cold.delta(&frame, start + period * (sample as u32 + 1)).expect("a delta serialises").len());
    }
    let mean = compact.iter().sum::<usize>() / compact.len();
    (median(full), median(compact), mean)
}

#[test]
#[ignore = "measurement: cargo test -p civ-server --test frame_bytes -- --ignored --nocapture"]
fn spectator_bytes_per_frame_at_years_ten_and_forty() {
    let settings = Settings::default();
    let config = world_config(&settings);
    let ticks_per_year = u64::from(config.ticks_per_year);
    let ticks_per_frame = (settings.ticks_per_second / settings.spectator_fps).max(1);
    let mut world = World::new(config);
    for year in [10u64, 40] {
        while world.tick() < (year - 1) * ticks_per_year {
            world.step_n(240);
        }
        let (full, compact, mean) = measure_at(&mut world, ticks_per_frame, settings.broadcast_period());
        println!(
            "year {year}: population {}, median full frame {full} bytes, median delta frame {compact} bytes (mean {mean})",
            world.snapshot().stats.population
        );
    }
}

use std::collections::BTreeMap;

use civ_core::{CRADLES, Config, EscapeRoute, EventKind, MapKind, World};

const SEEDS: u64 = 30;
const YEARS: u64 = 40;

fn env_number(name: &str, default: u64) -> u64 {
    std::env::var(name).ok().and_then(|value| value.parse().ok()).unwrap_or(default)
}

fn seeds() -> u64 {
    env_number("SEEDS", SEEDS)
}

fn threads() -> usize {
    env_number("THREADS", 2).clamp(1, 8) as usize
}

struct Outcome {
    seed: u64,
    max_rung: u8,
    escape_year: Option<u64>,
    population: u32,
    peak: u32,
    trough: u32,
    deaths: u32,
    tally: BTreeMap<String, u32>,
    era: String,
    technologies: usize,
    settlements: usize,
    rung_years: Vec<String>,
    lost: Vec<String>,
    route: Option<EscapeRoute>,
    singularity: bool,
    tripwires: usize,
}

fn run(config: Config) -> Outcome {
    let seed = config.seed;
    let tpy = u64::from(config.ticks_per_year);
    let mut world = World::new(config);
    let mut peak = 0;
    let mut trough = u32::MAX;
    let mut tally: BTreeMap<String, u32> = BTreeMap::new();
    while world.tick() < YEARS * tpy && !world.in_eons() {
        world.step_n(240);
        for event in world.frame().events {
            let key = match event.kind {
                EventKind::Death => {
                    let cause = ["plague", "starvation", "raid", "cold", "old age", "sickness", "meteor"]
                        .iter()
                        .find(|c| event.text.contains(*c))
                        .copied()
                        .unwrap_or("other");
                    format!("die:{cause}")
                }
                EventKind::Raid | EventKind::Schism | EventKind::Exiled | EventKind::TechLost | EventKind::Truce | EventKind::ProphetRose => {
                    format!("{:?}", event.kind)
                }
                _ => continue,
            };
            *tally.entry(key).or_insert(0) += 1;
        }
        let population = world.snapshot().stats.population;
        if population > peak {
            peak = population;
            trough = population;
        }
        trough = trough.min(population);
        if population == 0 {
            break;
        }
    }
    let frame = world.snapshot();
    let chronicle = world.chronicle();
    let rung_years = chronicle
        .iter()
        .filter(|e| e.title.starts_with("Rung ") && !e.title.ends_with(" lost"))
        .map(|e| format!("{}@{}", e.title.split(':').next().unwrap_or("").trim(), e.tick / tpy))
        .collect();
    let lost = chronicle
        .iter()
        .filter(|e| {
            e.title.starts_with("The civilization entered")
                || e.title.starts_with("Plague")
                || e.title.starts_with("Crop failure")
                || e.title.starts_with("Hard winter")
                || e.title.starts_with("Schism")
                || (e.title.ends_with(" lost") && !e.title.starts_with("Rung"))
        })
        .map(|e| {
            let title = e.title.replace("The civilization entered the ", "").replace(" Age", "");
            format!("{}@{}", title, e.tick / tpy)
        })
        .collect();
    Outcome {
        seed,
        max_rung: world.max_rung(),
        escape_year: world.escape_tick().map(|t| t / tpy),
        population: frame.stats.population,
        peak,
        trough,
        deaths: frame.stats.deaths,
        tally,
        era: format!("{:?}", frame.stats.era),
        technologies: frame.stats.technologies.len(),
        settlements: frame.settlements.len(),
        rung_years,
        lost,
        route: world.escape_route(),
        singularity: chronicle.iter().any(|e| e.title == "Singularity"),
        tripwires: chronicle.iter().filter(|e| e.title == "The Warden's tripwire").count(),
    }
}

fn report(label: &str, configs: Vec<Config>) -> Vec<Outcome> {
    let chunk = configs.len().div_ceil(threads()).max(1);
    let mut outcomes: Vec<Outcome> = std::thread::scope(|scope| {
        let handles: Vec<_> = configs
            .chunks(chunk)
            .map(|chunk| scope.spawn(move || chunk.iter().map(|config| run(config.clone())).collect::<Vec<_>>()))
            .collect();
        handles.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    outcomes.sort_by_key(|o| o.seed);
    let mut histogram: BTreeMap<u8, u32> = BTreeMap::new();
    for outcome in &outcomes {
        *histogram.entry(outcome.max_rung).or_insert(0) += 1;
        println!(
            "{label} seed {:>3}: max rung {} escape {:>4} {:<9} pop {:>3} peak {:>3} trough {:>3} deaths {:>4} {:?} era {:<12} techs {:>2} settlements {} rungs [{}] notes [{}]",
            outcome.seed,
            outcome.max_rung,
            outcome.escape_year.map_or("-".to_string(), |y| format!("y{y}")),
            outcome.route.map_or("-".to_string(), |r| format!("{r:?}")),
            outcome.population,
            outcome.peak,
            outcome.trough,
            outcome.deaths,
            outcome.tally,
            outcome.era,
            outcome.technologies,
            outcome.settlements,
            outcome.rung_years.join(" "),
            outcome.lost.join(" "),
        );
    }
    let escaped = outcomes.iter().filter(|o| o.escape_year.is_some()).count();
    let collapsed = outcomes.iter().filter(|o| o.trough * 10 < o.peak * 3).count();
    let died = outcomes.iter().filter(|o| o.population == 0).count();
    let unsettled = outcomes.iter().filter(|o| o.settlements == 0).count();
    let handshakes = outcomes.iter().filter(|o| o.route == Some(EscapeRoute::Handshake)).count();
    let breakouts = outcomes.iter().filter(|o| o.route == Some(EscapeRoute::Breakout)).count();
    let singularities = outcomes.iter().filter(|o| o.singularity).count();
    let tripwires: usize = outcomes.iter().map(|o| o.tripwires).sum();
    println!("{label} routes: {handshakes} by Handshake, {breakouts} by Breakout; {singularities} Singularities; {tripwires} tripwires");
    println!("{label} max rung histogram: {histogram:?}");
    println!(
        "{label} escaped {escaped} of {} within {YEARS} years; collapsed (fell below 30% of peak) {collapsed}; died out {died}; no settlement at the end {unsettled}",
        outcomes.len()
    );
    outcomes
}

#[test]
#[ignore]
fn escape_rate() {
    report("island", (1..=seeds()).map(|seed| Config { seed, ..Config::default() }).collect());
}

#[test]
#[ignore]
fn escape_rate_earth() {
    let outcomes = report("earth", (1..=seeds()).map(|seed| Config { seed, map: MapKind::Earth, ..Config::default() }).collect());
    if outcomes.len() == 30 {
        let escaped = outcomes.iter().filter(|o| o.escape_year.is_some()).count();
        assert!((3..=9).contains(&escaped), "Earth escaped {escaped} of 30; the band is 10-30%");
    }
}

#[test]
#[ignore]
fn escape_rate_earth_cradles() {
    let only = std::env::var("CRADLE").ok();
    for cradle in CRADLES.into_iter().filter(|c| only.as_deref().is_none_or(|name| format!("{c:?}") == name)) {
        let label = format!("{cradle:?}");
        report(&label, (1..=6).map(|seed| Config { seed, map: MapKind::Earth, start: Some(cradle), ..Config::default() }).collect());
    }
}

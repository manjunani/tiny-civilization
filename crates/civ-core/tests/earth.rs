use std::collections::{BTreeMap, VecDeque};

use civ_core::{AgentAction, Command, Config, LocalSeason, MapKind, TerrainView, Tech, World};

const ASSET: &[u8] = include_bytes!("../assets/earth_256x96.bin");
const ASSET_SHA256: &str = "2a914e6a6369091fb2c1d50fed1a0e411af13edfe188c6c081881f148e14d7a4";
const WATER: u8 = 0;
const SAND: u8 = 1;
const MOUNTAIN: u8 = 5;
const TUNDRA: u8 = 7;
const JUNGLE: u8 = 8;
const SHALLOWS: u8 = 9;
const RIVER: u8 = 1;

fn sha256(data: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
        0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
        0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
        0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
        0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
        0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    let mut state: [u32; 8] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    let mut message = data.to_vec();
    let bit_len = (data.len() as u64) * 8;
    message.push(0x80);
    while message.len() % 64 != 56 {
        message.push(0);
    }
    message.extend_from_slice(&bit_len.to_be_bytes());
    for block in message.chunks(64) {
        let mut w = [0u32; 64];
        for (i, word) in block.chunks(4).enumerate() {
            w[i] = u32::from_be_bytes([word[0], word[1], word[2], word[3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let choice = (e & f) ^ (!e & g);
            let t1 = h.wrapping_add(s1).wrapping_add(choice).wrapping_add(K[i]).wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let majority = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(majority);
            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(t1);
            d = c;
            c = b;
            b = a;
            a = t1.wrapping_add(t2);
        }
        for (slot, value) in state.iter_mut().zip([a, b, c, d, e, f, g, h]) {
            *slot = slot.wrapping_add(value);
        }
    }
    state.iter().map(|word| format!("{word:08x}")).collect()
}

fn earth(seed: u64) -> World {
    World::new(Config { seed, map: MapKind::Earth, ..Config::default() })
}

fn tile_of(terrain: &TerrainView, lat: f32, lon: f32) -> (u16, u16) {
    let x = ((lon - terrain.lon0).rem_euclid(360.0) / terrain.deg_per_tile) as u16;
    let y = ((terrain.lat_top - lat) / terrain.deg_per_tile) as u16;
    (x, y)
}

fn at(terrain: &TerrainView, position: (u16, u16)) -> (u8, u8) {
    let idx = usize::from(position.1) * usize::from(terrain.width) + usize::from(position.0);
    (terrain.tiles[idx], terrain.flags[idx])
}

fn walkable(kind: u8, can_sail: bool) -> bool {
    match kind {
        WATER | MOUNTAIN => false,
        SHALLOWS => can_sail,
        _ => true,
    }
}

fn landmasses(terrain: &TerrainView, can_sail: bool) -> Vec<u32> {
    let width = i32::from(terrain.width);
    let height = i32::from(terrain.height);
    let mut label = vec![0u32; terrain.tiles.len()];
    let mut next = 0;
    for start in 0..terrain.tiles.len() {
        if label[start] != 0 || !walkable(terrain.tiles[start], can_sail) {
            continue;
        }
        next += 1;
        label[start] = next;
        let mut queue = VecDeque::from([start]);
        while let Some(current) = queue.pop_front() {
            let (cx, cy) = ((current as i32) % width, (current as i32) / width);
            for dy in -1..=1 {
                for dx in -1..=1 {
                    let (nx, ny) = (cx + dx, cy + dy);
                    if nx < 0 || ny < 0 || nx >= width || ny >= height {
                        continue;
                    }
                    let neighbour = (ny * width + nx) as usize;
                    if label[neighbour] == 0 && walkable(terrain.tiles[neighbour], can_sail) {
                        label[neighbour] = next;
                        queue.push_back(neighbour);
                    }
                }
            }
        }
    }
    label
}

fn mass_near(terrain: &TerrainView, masses: &[u32], lat: f32, lon: f32) -> u32 {
    let (x0, y0) = tile_of(terrain, lat, lon);
    for radius in 0i32..4 {
        for dy in -radius..=radius {
            for dx in -radius..=radius {
                let x = i32::from(x0) + dx;
                let y = i32::from(y0) + dy;
                if x >= 0 && y >= 0 && x < i32::from(terrain.width) && y < i32::from(terrain.height) {
                    let mass = masses[(y * i32::from(terrain.width) + x) as usize];
                    if mass != 0 {
                        return mass;
                    }
                }
            }
        }
    }
    panic!("no land near {lat}, {lon}");
}

#[test]
fn the_earth_asset_is_pinned() {
    assert_eq!(sha256(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert_eq!(sha256(ASSET), ASSET_SHA256);
    assert!(ASSET.len() < 64 * 1024);
    assert_eq!(&ASSET[..4], b"TCEA");
}

#[test]
fn earth_terrain_has_the_c1_shape_and_land_fraction() {
    let terrain = earth(42).terrain();
    assert_eq!(terrain.map, MapKind::Earth);
    assert_eq!((terrain.width, terrain.height), (256, 96));
    assert_eq!(terrain.flags.len(), terrain.tiles.len());
    assert_eq!((terrain.lat_top, terrain.lon0, terrain.deg_per_tile), (78.0, -30.0, 1.40625));
    let land = terrain.tiles.iter().filter(|k| !matches!(**k, WATER | SHALLOWS)).count();
    assert_eq!(land, 7589);
    let fraction = land as f32 / terrain.tiles.len() as f32;
    assert!((0.29..0.33).contains(&fraction), "land fraction {fraction}");
    assert!((40..=60).contains(&terrain.labels.len()), "{} labels", terrain.labels.len());
    assert!(terrain.labels.iter().any(|l| l.name == "Sahara"));
    assert!(terrain.tiles.iter().any(|k| *k == TUNDRA) && terrain.tiles.iter().any(|k| *k == JUNGLE));
}

#[test]
fn earth_sanity_tiles() {
    let terrain = earth(1).terrain();
    let (kind, flags) = at(&terrain, tile_of(&terrain, 30.8, 31.2));
    assert!(walkable(kind, false) && flags & RIVER != 0, "Nile delta is {kind} with flags {flags}");
    assert_eq!(at(&terrain, tile_of(&terrain, 0.0, -160.0)).0, WATER, "mid-Pacific");
    assert_eq!(at(&terrain, tile_of(&terrain, 23.0, 10.0)).0, SAND, "Sahara");
    assert_eq!(at(&terrain, tile_of(&terrain, -3.0, -62.0)).0, JUNGLE, "Amazon");
    let greenland = at(&terrain, tile_of(&terrain, 72.0, -40.0)).0;
    assert!(matches!(greenland, TUNDRA | MOUNTAIN), "Greenland is {greenland}");
}

#[test]
fn earth_connectivity_on_foot_and_by_sail() {
    let terrain = earth(1).terrain();
    let walkers = landmasses(&terrain, false);
    let africa = mass_near(&terrain, &walkers, -1.0, 37.0);
    assert_eq!(africa, mass_near(&terrain, &walkers, 48.8, 2.4), "Africa and Europe are joined");
    assert_eq!(africa, mass_near(&terrain, &walkers, 39.0, 116.0), "Africa and East Asia are joined");
    let americas = mass_near(&terrain, &walkers, 19.5, -99.0);
    assert_eq!(americas, mass_near(&terrain, &walkers, -23.0, -47.0), "the Americas are joined");
    assert_ne!(africa, americas);
    let britain = mass_near(&terrain, &walkers, 52.5, -1.5);
    assert_ne!(britain, africa, "Britain is an island on foot");
    for (lat, lon) in [(36.3, 138.5), (-19.0, 46.8), (-25.0, 134.0)] {
        assert_ne!(mass_near(&terrain, &walkers, lat, lon), africa, "{lat},{lon} is apart on foot");
    }
    let sailors = landmasses(&terrain, true);
    assert_eq!(mass_near(&terrain, &sailors, 52.5, -1.5), mass_near(&terrain, &sailors, 48.8, 2.4));
    assert_eq!(mass_near(&terrain, &sailors, 62.0, 170.0), mass_near(&terrain, &sailors, 64.0, -150.0));
}

#[test]
fn earth_runs_are_deterministic() {
    let run = |seed: u64| {
        let mut world = earth(seed);
        let mut frames = Vec::new();
        for _ in 0..6 {
            world.step_n(300);
            frames.push(serde_json::to_string(&world.frame()).unwrap());
        }
        frames
    };
    assert_eq!(run(42), run(42));
    assert_ne!(run(42), run(43));
}

#[test]
fn people_start_in_east_africa_and_the_first_settlement_forms() {
    let mut world = earth(42);
    let terrain = world.terrain();
    let frame = world.snapshot();
    assert_eq!(frame.stats.population, 40);
    for citizen in &frame.citizens {
        let lat = terrain.lat_top - (f32::from(citizen.y) + 0.5) * terrain.deg_per_tile;
        let lon = terrain.lon0 + (f32::from(citizen.x) + 0.5) * terrain.deg_per_tile;
        assert!((-12.0..8.0).contains(&lat) && (28.0..44.0).contains(&lon), "{} starts at {lat},{lon}", citizen.name);
    }
    world.step_n(720 * 2);
    assert!(!world.snapshot().settlements.is_empty(), "a settlement forms within two years");
}

#[test]
fn seasons_differ_by_hemisphere() {
    let mut world = earth(5);
    let terrain = world.terrain();
    let north = tile_of(&terrain, 50.0, 10.0).1;
    let south = tile_of(&terrain, -35.0, 20.0).1;
    let equator = tile_of(&terrain, 2.0, 20.0).1;
    let arctic = tile_of(&terrain, 70.0, 20.0).1;
    assert_eq!(world.local_season_at_row(north), LocalSeason::Spring);
    assert_eq!(world.local_season_at_row(south), LocalSeason::Autumn);
    assert_eq!(world.local_season_at_row(equator), LocalSeason::Dry);
    assert_eq!(world.local_season_at_row(arctic), LocalSeason::Winter);
    world.step_n(180);
    assert_eq!(world.local_season_at_row(north), LocalSeason::Summer);
    assert_eq!(world.local_season_at_row(south), LocalSeason::Winter);
    assert_eq!(world.local_season_at_row(equator), LocalSeason::Wet);
    let frame = world.frame();
    assert_eq!(frame.weather_cells.len(), 24);
    assert!(matches!(frame.local_season, LocalSeason::Wet | LocalSeason::Dry), "the Rift Valley is tropical");
    let mut seen = std::collections::BTreeSet::new();
    for _ in 0..12 {
        world.step_n(240);
        for weather in world.frame().weather_cells {
            seen.insert(format!("{weather:?}"));
        }
    }
    assert!(seen.len() >= 3, "regional weather varies: {seen:?}");
}

fn nearest_shallows(terrain: &TerrainView, from: (u16, u16)) -> (u16, u16) {
    let mut best: Option<(i32, (u16, u16))> = None;
    for (idx, kind) in terrain.tiles.iter().enumerate() {
        if *kind != SHALLOWS {
            continue;
        }
        let x = (idx % usize::from(terrain.width)) as u16;
        let y = (idx / usize::from(terrain.width)) as u16;
        let distance = (i32::from(x) - i32::from(from.0)).abs().max((i32::from(y) - i32::from(from.1)).abs());
        if best.is_none_or(|(d, _)| distance < d) {
            best = Some((distance, (x, y)));
        }
    }
    best.unwrap().1
}

fn walk_toward_shallows(sailing: bool) -> u8 {
    let mut world = earth(42);
    if sailing {
        world.apply(Command::GrantTech { tech: Tech::Sailing }).unwrap();
    }
    let citizen = world.agent_join(1, "Wren", &BTreeMap::new()).unwrap();
    let start = world.inspect(citizen).map(|c| (c.x, c.y)).unwrap();
    let terrain = world.terrain();
    let target = nearest_shallows(&terrain, start);
    world.agent_act(1, AgentAction::MoveTo { x: target.0, y: target.1 }).unwrap();
    world.step_n(30);
    let me = world.inspect(citizen).unwrap();
    at(&terrain, (me.x, me.y)).0
}

#[test]
fn sailing_makes_shallows_walkable() {
    assert_ne!(walk_toward_shallows(false), SHALLOWS);
    assert_eq!(walk_toward_shallows(true), SHALLOWS);
}

#[test]
fn migration_stays_on_reachable_land() {
    for seed in [3u64, 11] {
        let mut world = earth(seed);
        let terrain = world.terrain();
        let walkers = landmasses(&terrain, false);
        let sailors = landmasses(&terrain, true);
        let origin = mass_near(&terrain, &walkers, -1.0, 37.0);
        let origin_by_sea = mass_near(&terrain, &sailors, -1.0, 37.0);
        for _ in 0..8 {
            world.step_n(720);
            let frame = world.snapshot();
            let sailing = frame.stats.technologies.contains(&Tech::Sailing);
            for citizen in &frame.citizens {
                let idx = usize::from(citizen.y) * usize::from(terrain.width) + usize::from(citizen.x);
                if sailing {
                    assert_eq!(sailors[idx], origin_by_sea, "seed {seed}: {} left the reachable world", citizen.name);
                } else {
                    assert_eq!(walkers[idx], origin, "seed {seed}: {} crossed water without boats", citizen.name);
                }
            }
            for settlement in &frame.settlements {
                let idx = usize::from(settlement.y) * usize::from(terrain.width) + usize::from(settlement.x);
                assert_ne!(sailors[idx], 0, "{} sits on reachable land", settlement.name);
            }
        }
    }
}

#[test]
fn island_stays_the_default_and_has_no_earth_data() {
    let world = World::new(Config::default());
    let terrain = world.terrain();
    assert_eq!(terrain.map, MapKind::Island);
    assert!(terrain.flags.iter().all(|f| *f == 0));
    assert!(terrain.labels.is_empty());
    assert_eq!((terrain.width, terrain.height), (96, 64));
    let frame = World::new(Config::default()).snapshot();
    assert!(frame.weather_cells.iter().all(|w| *w == frame.weather));
}

#[test]
fn earth_config_round_trips_and_forces_the_grid() {
    let config: Config = serde_json::from_str(r#"{"seed":3,"map":"Earth","start":"Andes","width":40,"height":40}"#).unwrap();
    let mut world = World::new(config);
    assert_eq!(world.config().width, 256);
    assert_eq!(world.config().height, 96);
    let frame = world.frame();
    let terrain = world.terrain();
    for citizen in &frame.citizens {
        let lat = terrain.lat_top - (f32::from(citizen.y) + 0.5) * terrain.deg_per_tile;
        assert!((-25.0..-5.0).contains(&lat), "Andes start at {lat}");
    }
    let defaults: Config = serde_json::from_str("{}").unwrap();
    assert_eq!(defaults.map, MapKind::Island);
    assert_eq!(defaults.start, None);
}

#[test]
fn scenarios_on_earth_pick_their_own_starts() {
    use civ_core::ScenarioKind;
    let cases = [
        (ScenarioKind::FamineRelief, 18.0, 34.0),
        (ScenarioKind::ClimateShock, 45.0, 57.0),
        (ScenarioKind::Pandemic, 26.0, 40.0),
        (ScenarioKind::LiteracyDrive, 30.0, 45.0),
        (ScenarioKind::EnergyTransition, 31.0, 46.0),
        (ScenarioKind::PeaceAndTrade, -24.0, 0.0),
    ];
    for (kind, south, north) in cases {
        let mut world = World::new(Config { seed: 8, map: MapKind::Earth, scenario: Some(kind), ..Config::default() });
        let terrain = world.terrain();
        let frame = world.snapshot();
        for citizen in &frame.citizens {
            let lat = terrain.lat_top - (f32::from(citizen.y) + 0.5) * terrain.deg_per_tile;
            assert!((south..north).contains(&lat), "{kind:?} citizen at {lat}");
        }
        match kind {
            ScenarioKind::PeaceAndTrade => {
                assert_eq!(frame.settlements.len(), 2, "two rival towns");
                assert!(frame.settlements[0].relations.iter().any(|r| r.value < 0));
            }
            ScenarioKind::Pandemic => {
                assert_eq!(frame.settlements.len(), 2, "two linked towns");
                assert!(frame.settlements[0].relations.iter().any(|r| r.value > 0));
            }
            _ => {}
        }
        world.step_n(720);
        assert!(world.snapshot().stats.population > 0, "{kind:?} survives a year");
    }
}

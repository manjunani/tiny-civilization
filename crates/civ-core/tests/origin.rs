use civ_core::origin::{
    Condition, FRAME_MAGIC, FRAME_RECORD_BYTES, FRAME_VERSION, FieldKind, LATTICE_HEIGHT, LATTICE_WIDTH, OriginConfig, OriginRule,
    OriginSensor, OriginWorld,
};

fn world(seed: u64) -> OriginWorld {
    OriginWorld::new(OriginConfig { seed, ..OriginConfig::default() }).expect("origin world builds")
}

struct Mix(u64);

impl Mix {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
}

#[test]
fn same_seed_gives_the_same_state_after_20000_ticks() {
    let mut a = world(42);
    let mut b = world(42);
    a.step_n(20_000);
    b.step_n(20_000);
    assert_eq!(a.tick(), 20_000);
    assert_eq!(a.state_hash(), b.state_hash());
    assert_eq!(a.frame_bytes(), b.frame_bytes());
    assert!(a.organism_count() > 0);
    let mut c = world(43);
    c.step_n(500);
    let mut d = world(42);
    d.step_n(500);
    assert_ne!(c.state_hash(), d.state_hash());
}

#[test]
fn matter_is_conserved() {
    let mut origin = world(7);
    let start = origin.total_matter();
    assert!(start > 0);
    for _ in 0..60 {
        origin.step_n(50);
        assert_eq!(origin.total_matter(), start, "matter changed by tick {}", origin.tick());
    }
    assert!(origin.biomass() > 0);
}

#[test]
fn the_cap_is_never_exceeded() {
    let mut origin = OriginWorld::new(OriginConfig { seed: 5, max_organisms: Some(300), ..OriginConfig::default() }).unwrap();
    assert_eq!(origin.max_organisms(), 300);
    for _ in 0..3000 {
        origin.step();
        assert!(origin.organism_count() <= 300);
    }
    let frame = origin.frame_bytes();
    let count = u32::from_le_bytes(frame[14..18].try_into().unwrap());
    assert!(count <= 300);
    assert!(count > 0);
}

#[test]
fn rules_round_trip_and_read_as_sentences() {
    let mut mix = Mix(99);
    for _ in 0..20_000 {
        let raw = mix.next().to_le_bytes();
        let bytes = [raw[0], raw[1], raw[2], raw[3]];
        let rule = OriginRule::decode(bytes);
        assert_eq!(OriginRule::decode(rule.encode()), rule);
        let text = rule.text();
        assert!(text.starts_with("If ") || text.starts_with("Always "), "odd text: {text}");
        assert!(!text.contains("  ") && !text.ends_with(' ') && text.len() < 160, "odd text: {text}");
        assert!(text.is_ascii());
    }
    let example = OriginRule {
        first: Condition { sensor: OriginSensor::Light, above: false, value: 60 },
        second: Some(Condition { sensor: OriginSensor::Detritus, above: true, value: 80 }),
        action: civ_core::origin::OriginAction::Toward,
        arg: 2,
    };
    assert_eq!(OriginRule::decode(example.encode()), example);
    assert_eq!(example.text(), "If light is dim and detritus is fairly plentiful, swim toward detritus");
    let always = OriginRule {
        first: Condition { sensor: OriginSensor::Energy, above: true, value: 0 },
        second: None,
        action: civ_core::origin::OriginAction::Absorb,
        arg: 0,
    };
    assert_eq!(always.text(), "Always absorb nutrients");
}

#[test]
fn inspect_returns_rules_in_words() {
    let mut origin = world(11);
    origin.step_n(400);
    let detail = origin.inspect(512, 192).expect("someone is alive");
    assert!(!detail.rules.is_empty());
    assert!(detail.rules.iter().all(|rule| !rule.text.is_empty()));
    let probes = [(512, 192), (100, 100), (900, 300), (300, 250), (700, 120), (50, 330)];
    let any_fired = probes
        .iter()
        .filter_map(|(x, y)| origin.inspect(*x, *y))
        .any(|organism| organism.rules.iter().any(|rule| rule.fired_count > 0));
    assert!(any_fired, "no inspected organism has fired a rule");
    assert!(!detail.species_name.is_empty());
    let value = serde_json::to_value(&detail).unwrap();
    for key in ["id", "species", "generation", "energy", "age", "body", "rules", "parent_species", "colony_members"] {
        assert!(value.get(key).is_some(), "inspect lacks {key}");
    }
    for key in ["size", "pigment", "chemistry_uptake", "mouth", "flagellum", "adhesion", "armour", "spike", "eye_range", "membrane", "signal_colour"] {
        assert!(value["body"].get(key).is_some(), "body lacks {key}");
    }
    for key in ["text", "fired_count", "new_in_this_generation"] {
        assert!(value["rules"][0].get(key).is_some(), "rule lacks {key}");
    }
}

#[test]
fn frame_has_the_binary_layout() {
    let mut origin = world(3);
    origin.step_n(300);
    let frame = origin.frame_bytes();
    assert_eq!(&frame[0..4], FRAME_MAGIC);
    assert_eq!(&frame[0..4], b"TCOF");
    assert_eq!(u16::from_le_bytes([frame[4], frame[5]]), FRAME_VERSION);
    assert_eq!(u64::from_le_bytes(frame[6..14].try_into().unwrap()), 300);
    let count = u32::from_le_bytes(frame[14..18].try_into().unwrap()) as usize;
    let species = u32::from_le_bytes(frame[18..22].try_into().unwrap());
    assert_eq!(count, origin.organism_count());
    assert_eq!(species, origin.species_alive());
    assert_eq!(FRAME_RECORD_BYTES, 12);
    let records = &frame[22..22 + count * FRAME_RECORD_BYTES];
    for record in records.chunks_exact(FRAME_RECORD_BYTES) {
        let x = u16::from_le_bytes([record[0], record[1]]) as usize;
        let y = u16::from_le_bytes([record[2], record[3]]) as usize;
        let species_index = u16::from_le_bytes([record[4], record[5]]);
        assert!(x < LATTICE_WIDTH && y < LATTICE_HEIGHT);
        assert!(species_index > 0);
        assert!(record[10] & 0b1100_0000 == 0);
    }
    let tail_at = 22 + count * FRAME_RECORD_BYTES;
    let len = u32::from_le_bytes(frame[tail_at..tail_at + 4].try_into().unwrap()) as usize;
    assert_eq!(frame.len(), tail_at + 4 + len);
    let tail: serde_json::Value = serde_json::from_slice(&frame[tail_at + 4..]).unwrap();
    for key in ["stats", "events", "milestones", "fields_dirty"] {
        assert!(tail.get(key).is_some(), "tail lacks {key}");
    }
    for key in ["organisms", "species_alive", "species_total", "colonies", "biomass", "detritus", "max_generation"] {
        assert!(tail["stats"].get(key).is_some(), "stats lacks {key}");
    }
    assert!(!tail["events"].as_array().unwrap().is_empty());
    assert_eq!(tail["fields_dirty"], serde_json::json!(true));
    let again = origin.frame_bytes();
    let count = u32::from_le_bytes(again[14..18].try_into().unwrap()) as usize;
    let tail_at = 22 + count * FRAME_RECORD_BYTES;
    let tail: serde_json::Value = serde_json::from_slice(&again[tail_at + 4..]).unwrap();
    assert!(tail["events"].as_array().unwrap().is_empty());
    assert_eq!(tail["fields_dirty"], serde_json::json!(false));
}

#[test]
fn tree_is_pruned_and_capped() {
    let mut origin = world(42);
    origin.step_n(12_000);
    let tree = origin.tree();
    assert!(tree.nodes.len() <= 4096);
    assert!(!tree.living.is_empty());
    assert_eq!(tree.living.len() as u32, origin.species_alive());
    for node in &tree.nodes {
        assert!(node.extinct.is_none() || node.peak >= 20, "unpruned node {} peak {}", node.id, node.peak);
        assert!(node.parent == 0 || tree.nodes.iter().any(|other| other.id == node.parent), "dangling parent {}", node.parent);
        assert!(!node.name.is_empty());
        assert_eq!(node.type_genome.body.len(), 16);
        assert_eq!(node.rules.len(), node.type_genome.rules.len());
        assert!(node.rules.iter().all(|text| text.starts_with("If ") || text.starts_with("Always ")));
    }
    for species in &tree.living {
        assert_eq!(species.body.len(), 16);
        assert!(species.population > 0);
    }
    assert!(origin.species_created() as usize >= tree.nodes.len());
}

#[test]
fn fields_and_terrain_cover_the_earth_grid() {
    let origin = world(1);
    for kind in [FieldKind::Light, FieldKind::Chemistry, FieldKind::Detritus] {
        assert_eq!(origin.field(kind).len(), 256 * 96);
    }
    assert!(origin.field(FieldKind::Light).iter().any(|v| *v > 150));
    assert!(origin.field(FieldKind::Chemistry).iter().any(|v| *v > 200));
    assert_eq!(FieldKind::parse("light"), Some(FieldKind::Light));
    assert_eq!(FieldKind::from_code(2), Some(FieldKind::Detritus));
    let terrain = origin.terrain();
    assert_eq!((terrain.width, terrain.height, terrain.tiles.len()), (256, 96, 256 * 96));
    assert_eq!(terrain.map, civ_core::MapKind::Earth);
}

#[test]
fn origin_events_refill_an_empty_ocean() {
    let mut origin = OriginWorld::new(OriginConfig { seed: 9, max_organisms: Some(100), ..OriginConfig::default() }).unwrap();
    let before = origin.origin_event_count();
    origin.step_n(200);
    assert!(origin.organism_count() > 0);
    assert!(origin.origin_event_count() > before);
}

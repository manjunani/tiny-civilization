use civ_core::{Bucket, Config, MapKind, Reason, TraceQuery, TraceStatsQuery, World};

fn paired_run(config: Config, ticks: u32) -> (World, World) {
    let mut traced = World::new(config.clone());
    let mut silent = World::new(config);
    silent.set_tracing(false);
    assert!(traced.tracing());
    traced.step_n(48);
    silent.step_n(48);
    let pins: Vec<u32> = traced.snapshot().citizens.iter().take(3).map(|c| c.id).collect();
    for id in &pins {
        traced.trace_pin(*id).unwrap();
    }
    let mut elapsed = 48;
    while elapsed < ticks {
        traced.step_n(120);
        silent.step_n(120);
        elapsed += 120;
        assert_eq!(traced.state_hash(), silent.state_hash(), "tracing changed the world at tick {}", traced.tick());
        let _ = traced.trace_query(&TraceQuery { limit: Some(50), ..TraceQuery::default() });
        let _ = traced.trace_stats(&TraceStatsQuery::default());
    }
    (traced, silent)
}

#[test]
fn tracing_never_changes_the_world() {
    let (traced, silent) = paired_run(Config { seed: 42, ..Config::default() }, 1440);
    assert_eq!(serde_json::to_string(&traced.snapshot()).unwrap(), serde_json::to_string(&silent.snapshot()).unwrap());
    let (traced, silent) = paired_run(Config { seed: 7, map: MapKind::Earth, ..Config::default() }, 1440);
    assert_eq!(traced.state_hash(), silent.state_hash());
    let pinned = traced.trace_pinned();
    assert_eq!(pinned.len(), 3);
    let mine = traced.trace_query(&TraceQuery { citizen: Some(pinned[0]), ..TraceQuery::default() });
    assert!(mine.total > 10, "a pinned citizen should have many decisions, got {}", mine.total);
    assert!(mine.records.windows(2).all(|pair| pair[0].tick >= pair[1].tick), "newest first");
    assert!(mine.records.iter().all(|record| record.citizen == pinned[0]));
    let empty = silent.trace_query(&TraceQuery::default());
    assert_eq!(empty.total, 0);
}

#[test]
fn queries_filter_and_stats_add_up() {
    let mut world = World::new(Config { seed: 11, ..Config::default() });
    world.step_n(24 * 20);
    let all = world.trace_query(&TraceQuery { limit: Some(500), ..TraceQuery::default() });
    assert!(all.total > 0);
    assert!(all.records.len() <= 500);
    let interrupts = world.trace_query(&TraceQuery { reason: Some(Reason::NeedInterrupt), limit: Some(500), ..TraceQuery::default() });
    assert!(interrupts.records.iter().all(|record| record.reason == Reason::NeedInterrupt));
    let work = world.trace_query(&TraceQuery { choice: Some("Work".to_string()), limit: Some(500), ..TraceQuery::default() });
    assert!(work.records.iter().all(|record| record.choice == "Work"));
    let scored = all.records.iter().find(|record| record.reason == Reason::Rescore).expect("some rescored decision");
    assert!(!scored.options.is_empty());
    assert!(scored.options.windows(2).all(|pair| pair[0].score >= pair[1].score));
    let window = world.trace_query(&TraceQuery { from: Some(240), to: Some(300), limit: Some(500), ..TraceQuery::default() });
    assert!(window.records.iter().all(|record| (240..=300).contains(&record.tick)));
    let switches = world.trace_query(&TraceQuery { switches_only: true, limit: Some(500), ..TraceQuery::default() });
    assert!(switches.records.iter().all(|record| record.flags.switch));
    let paged = world.trace_query(&TraceQuery { offset: 5, limit: Some(5), ..TraceQuery::default() });
    assert_eq!(paged.records.len(), 5);
    assert_eq!(paged.records[0].tick, all.records[5].tick);
    let stats = world.trace_stats(&TraceStatsQuery { bucket: Some(Bucket::Day), ..TraceStatsQuery::default() });
    assert!(stats.windows.len() >= 19);
    let decisions: u32 = stats.windows.iter().map(|w| w.decisions).sum();
    assert_eq!(decisions, stats.total.decisions);
    assert_eq!(u64::from(decisions), world.movement_stats().decisions);
    let share: f32 = stats.total.choice_share.values().sum();
    assert!((share - 1.0).abs() < 0.01);
    let plan = stats.total.plan_length_hours.expect("plan length");
    assert!(plan > 1.0 && plan < 24.0, "plan length {plan}");
    assert!(stats.total.flip_flop_rate <= stats.total.switch_rate);
}

#[test]
fn old_counters_fold_into_seasons() {
    let mut world = World::new(Config { seed: 3, ticks_per_year: 192, ..Config::default() });
    world.step_n(192 * 3);
    let daily = world.trace_stats(&TraceStatsQuery { bucket: Some(Bucket::Day), ..TraceStatsQuery::default() });
    assert!(daily.windows.len() < 22, "the first year should be folded into seasons, got {} day windows", daily.windows.len());
    let seasons = world.trace_stats(&TraceStatsQuery::default());
    assert_eq!(seasons.total.decisions, daily.total.decisions);
}

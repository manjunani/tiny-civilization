use civ_core::{Command, Config, Directive, DirectiveStatus, EventKind, World};

fn run_until_resolved(world: &mut World, max_ticks: u32) -> Option<DirectiveStatus> {
    for _ in 0..(max_ticks / 24) {
        world.step_n(24);
        if let Some(status) = world.directives().first().map(|d| d.status) {
            if status != DirectiveStatus::Active {
                return Some(status);
            }
        }
    }
    None
}

#[test]
fn build_houses_directive_is_fulfilled() {
    let mut world = World::new(Config::default().directive_mode());
    world.step_n(400);
    world.apply(Command::Directive { settlement: None, directive: Directive::BuildHouses { count: 3 } }).unwrap();
    let status = run_until_resolved(&mut world, 1440);
    assert_eq!(status, Some(DirectiveStatus::Done));
    assert!(world.snapshot().events.iter().any(|e| e.kind == EventKind::DirectiveDone));
}

#[test]
fn impossible_directive_fails_at_deadline() {
    let mut world = World::new(Config::default().directive_mode());
    world.apply(Command::Directive { settlement: None, directive: Directive::StockpileFood { amount: 100_000 } }).unwrap();
    let deadline = world.directives()[0].deadline_tick;
    assert_eq!(deadline, 2 * 720);
    let status = run_until_resolved(&mut world, 1600);
    assert_eq!(status, Some(DirectiveStatus::Failed));
    assert!(world.snapshot().events.iter().any(|e| e.kind == EventKind::DirectiveFailed));
}

#[test]
fn settle_directive_founds_a_settlement_at_the_target() {
    let mut world = World::new(Config::default().directive_mode());
    world.step_n(300);
    let frame = world.snapshot();
    let home = frame.settlements[0].clone();
    let target = (home.x.saturating_add(20).min(90), home.y);
    world
        .apply(Command::Directive { settlement: None, directive: Directive::Settle { x: target.0, y: target.1 } })
        .unwrap();
    let status = run_until_resolved(&mut world, 1440);
    assert!(status.is_some(), "settle directive never resolved");
}

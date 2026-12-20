use serde::{Deserialize, Serialize};

use crate::citizen::{Controller, Goal, MemoryKind, Occupation, Personality, chebyshev};
use crate::decide::{self, Choice, Plan, SEARCH_LONG};
use crate::events::EventKind;
use crate::rng::hash_unit;
use crate::settlement::BuildingKind;
use crate::society;
use crate::tech::{TECH_ORDER, Tech};
use crate::trace::Reason;
use crate::world::{Mode, World};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum Directive {
    BuildHouses { count: u32 },
    StockpileFood { amount: u32 },
    Research { tech: Tech },
    Grow { population: u32 },
    Settle { x: u16, y: u16 },
    Explore,
    Peace,
    Festival,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum DirectiveStatus {
    Active,
    Done,
    Failed,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ActiveDirective {
    pub id: u32,
    pub directive: Directive,
    pub settlement: Option<u32>,
    pub issued_tick: u64,
    pub deadline_tick: u64,
    pub progress: f32,
    pub status: DirectiveStatus,
}

#[derive(Clone, Debug)]
pub(crate) struct DirectiveState {
    pub public: ActiveDirective,
    pub baseline: u32,
    pub counter: f32,
    pub resolved_tick: Option<u64>,
}

pub(crate) const MAX_ACTIVE_DIRECTIVES: usize = 3;
pub(crate) const PARTY_TARGET_TICKS: u64 = 30 * 24;

impl Directive {
    pub(crate) fn describe(&self) -> String {
        match self {
            Directive::BuildHouses { count } => format!("build {}", crate::text::count(*count, "house", "houses")),
            Directive::StockpileFood { amount } => format!("stockpile {amount} food"),
            Directive::Research { tech } => format!("research {}", crate::text::humanize_debug(tech)),
            Directive::Grow { population } => format!("grow to {population} people"),
            Directive::Settle { x, y } => format!("settle the land near ({x}, {y})"),
            Directive::Explore => "explore the world".to_string(),
            Directive::Peace => "keep the peace".to_string(),
            Directive::Festival => "hold a festival".to_string(),
        }
    }

    pub(crate) fn fit(&self, personality: &Personality) -> f32 {
        match self {
            Directive::BuildHouses { .. } => personality.ambition,
            Directive::StockpileFood { .. } => personality.generosity,
            Directive::Research { .. } => personality.curiosity,
            Directive::Grow { .. } => personality.sociability,
            Directive::Settle { .. } => (personality.ambition + personality.curiosity) / 2.0,
            Directive::Explore => personality.curiosity,
            Directive::Peace => 1.0 - personality.aggression,
            Directive::Festival => personality.sociability,
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct CitizenBias {
    pub build: bool,
    pub stockpile: bool,
    pub research: bool,
    pub grow: bool,
    pub explore: bool,
    pub peace: bool,
    pub festival: bool,
}

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct OccupationBias {
    pub builders: usize,
    pub scholars: usize,
    pub farmers: usize,
}

fn in_scope(state: &DirectiveState, settlement: Option<u32>) -> bool {
    match state.public.settlement {
        None => true,
        Some(id) => settlement == Some(id),
    }
}

pub(crate) fn complies(world: &World, index: usize, state: &DirectiveState) -> bool {
    let citizen = &world.citizens[index];
    if citizen.is_agent() || !in_scope(state, citizen.settlement) {
        return false;
    }
    let fit = state.public.directive.fit(&citizen.personality);
    if citizen.personality.aggression > 0.8 && fit < 0.4 {
        return false;
    }
    let noise = hash_unit(u64::from(state.public.id), u64::from(citizen.id), 17);
    let leader_bonus = citizen
        .settlement
        .and_then(|sid| world.settlement(sid))
        .and_then(|s| s.leader)
        .map_or(0.0, |leader| f32::from(citizen.affinity(leader)) / 400.0);
    fit * 0.75 + noise * 0.35 + leader_bonus >= 0.45
}

pub(crate) fn citizen_bias(world: &World, index: usize) -> CitizenBias {
    let mut bias = CitizenBias::default();
    for state in &world.directives {
        if state.public.status != DirectiveStatus::Active || !complies(world, index, state) {
            continue;
        }
        match state.public.directive {
            Directive::BuildHouses { .. } => bias.build = true,
            Directive::StockpileFood { .. } => bias.stockpile = true,
            Directive::Research { .. } => bias.research = true,
            Directive::Grow { .. } => bias.grow = true,
            Directive::Settle { .. } => {}
            Directive::Explore => bias.explore = true,
            Directive::Peace => bias.peace = true,
            Directive::Festival => bias.festival = true,
        }
    }
    bias
}

pub(crate) fn occupation_bias(world: &World, settlement: u32) -> OccupationBias {
    let mut bias = OccupationBias::default();
    for state in &world.directives {
        if state.public.status != DirectiveStatus::Active || !in_scope(state, Some(settlement)) {
            continue;
        }
        match state.public.directive {
            Directive::BuildHouses { .. } => bias.builders += 2,
            Directive::Research { .. } => bias.scholars += 2,
            Directive::StockpileFood { .. } => bias.farmers += 2,
            _ => {}
        }
    }
    bias
}

fn population_in_scope(world: &World, settlement: Option<u32>) -> u32 {
    world
        .citizens
        .iter()
        .filter(|c| c.alive && settlement.is_none_or(|sid| c.settlement == Some(sid)))
        .count() as u32
}

fn validate(world: &World, settlement: Option<u32>, directive: &Directive) -> Result<(), String> {
    if let Some(id) = settlement {
        if world.settlement(id).is_none() {
            return Err(format!("unknown settlement {id}"));
        }
    }
    let active = world.directives.iter().filter(|d| d.public.status == DirectiveStatus::Active).count();
    if active >= MAX_ACTIVE_DIRECTIVES {
        return Err("at most 3 directives can be active at once".to_string());
    }
    match directive {
        Directive::BuildHouses { count } if *count == 0 || *count > 200 => Err("count must be 1..=200".to_string()),
        Directive::StockpileFood { amount } if *amount == 0 || *amount > 100_000 => {
            Err("amount must be 1..=100000".to_string())
        }
        Directive::Grow { population } if *population == 0 || *population > 1000 => {
            Err("population must be 1..=1000".to_string())
        }
        Directive::Settle { x, y } if !world.grid.contains(i32::from(*x), i32::from(*y)) => {
            Err("settle target is outside the map".to_string())
        }
        _ => Ok(()),
    }
}

pub(crate) fn issue(
    world: &mut World,
    settlement: Option<u32>,
    directive: Directive,
    proposer: Option<u32>,
) -> Result<u32, String> {
    if world.config.mode == Mode::Freedom {
        return Err("Freedom mode: directives are off".to_string());
    }
    validate(world, settlement, &directive)?;
    let id = world.next_directive_id;
    world.next_directive_id += 1;
    let baseline = match directive {
        Directive::Grow { .. } => population_in_scope(world, settlement),
        Directive::Explore => world.explored_count as u32,
        _ => 0,
    };
    let issued_tick = world.tick;
    let deadline_tick = issued_tick + 2 * u64::from(world.config.ticks_per_year);
    let scope_name = settlement.and_then(|sid| world.settlement(sid)).map(|s| s.name.clone());
    let description = directive.describe();
    let announced = directive.clone();
    world.directives.push(DirectiveState {
        public: ActiveDirective {
            id,
            directive,
            settlement,
            issued_tick,
            deadline_tick,
            progress: 0.0,
            status: DirectiveStatus::Active,
        },
        baseline,
        counter: 0.0,
        resolved_tick: None,
    });
    let (text, citizens, position) = match proposer.and_then(|p| world.citizen_index(p)) {
        Some(index) => {
            let c = &world.citizens[index];
            let place = scope_name.clone().unwrap_or_else(|| "The land".to_string());
            (format!("{} adopted {}'s proposal: {}", place, c.name, description), vec![c.id], c.position())
        }
        None => {
            let place = scope_name.map(|n| format!(" for {n}")).unwrap_or_default();
            (format!("A directive came from the heavens{}: {}", place, description), Vec::new(), world.map_center())
        }
    };
    world.log(EventKind::DirectiveIssued, text, citizens, position);
    let tick = world.tick;
    for index in 0..world.citizens.len() {
        let citizen = &world.citizens[index];
        if citizen.alive && settlement.is_none_or(|sid| citizen.settlement == Some(sid)) {
            world.citizens[index].remember(tick, MemoryKind::Directive, format!("Heard the call to {description}"));
        }
    }
    society::on_directive(world, settlement, &announced);
    recruit_settlers(world);
    Ok(id)
}

pub(crate) fn on_house_built(world: &mut World, settlement: Option<u32>) {
    for state in world.directives.iter_mut() {
        if state.public.status == DirectiveStatus::Active
            && matches!(state.public.directive, Directive::BuildHouses { .. })
            && in_scope(state, settlement)
        {
            state.counter += 1.0;
        }
    }
}

pub(crate) fn on_talk(world: &mut World, settlement: Option<u32>) {
    for state in world.directives.iter_mut() {
        if state.public.status == DirectiveStatus::Active
            && state.public.directive == Directive::Festival
            && in_scope(state, settlement)
        {
            state.counter += 1.0;
        }
    }
}

pub(crate) fn mark_explored(world: &mut World) {
    let positions: Vec<(u16, u16)> = world.citizens.iter().filter(|c| c.alive).map(|c| c.position()).collect();
    for (x, y) in positions {
        for dy in -3i32..=3 {
            for dx in -3i32..=3 {
                let nx = i32::from(x) + dx;
                let ny = i32::from(y) + dy;
                if world.grid.contains(nx, ny) {
                    let idx = world.grid.idx(nx as u16, ny as u16);
                    if !world.explored[idx] {
                        world.explored[idx] = true;
                        world.explored_count += 1;
                    }
                }
            }
        }
    }
}

fn recruit_settlers(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let targets: Vec<(usize, (u16, u16))> = world
        .directives
        .iter()
        .enumerate()
        .filter(|(_, s)| s.public.status == DirectiveStatus::Active)
        .filter_map(|(i, s)| match s.public.directive {
            Directive::Settle { x, y } => Some((i, (x, y))),
            _ => None,
        })
        .collect();
    for (state_index, raw_target) in targets {
        let Some(target) = world.nearest_walkable_from(world.focus(), raw_target, false) else {
            continue;
        };
        let settlers = world.citizens.iter().filter(|c| c.alive && c.settler_target == Some(target)).count();
        if settlers >= 6 {
            continue;
        }
        let leaders: Vec<u32> = world.settlements.iter().filter_map(|s| s.leader).collect();
        let mut recruited = 0;
        let mut pathfinder = std::mem::take(&mut world.pathfinder);
        for index in 0..world.citizens.len() {
            if recruited >= 2 || settlers + recruited >= 6 {
                break;
            }
            let eligible = {
                let c = &world.citizens[index];
                c.alive
                    && c.is_adult(tpy)
                    && c.settler_target.is_none()
                    && !leaders.contains(&c.id)
                    && matches!(c.controller, Controller::Rule)
                    && chebyshev(c.position(), target) > 6
                    && complies(world, index, &world.directives[state_index])
            };
            if !eligible {
                continue;
            }
            let start = world.citizens[index].position();
            pathfinder.can_sail = world.can_sail(index);
            let Some(path) = pathfinder.path_to(&world.grid, start, target, SEARCH_LONG) else {
                continue;
            };
            let tick = world.tick;
            let citizen = &mut world.citizens[index];
            citizen.settler_target = Some(target);
            citizen.settler_since = None;
            citizen.home = None;
            citizen.settlement = None;
            citizen.occupation = Occupation::Builder;
            citizen.goal = Goal::Migrate;
            citizen.target = Some(target);
            citizen.path = path;
            citizen.remember(tick, MemoryKind::Migrated, format!("Set out to settle near ({}, {})", target.0, target.1));
            let plan = Plan::walk(Goal::Migrate, target, Vec::new());
            decide::trace_plan(world, index, Choice::Migrate, Reason::Directive, &plan, &[]);
            recruited += 1;
        }
        world.pathfinder = pathfinder;
    }
}

fn scope_food(world: &World, settlement: Option<u32>) -> u32 {
    let stored: u32 = world
        .settlements
        .iter()
        .filter(|s| settlement.is_none_or(|sid| s.id == sid))
        .map(|s| s.food)
        .sum();
    let carried: u32 = world
        .citizens
        .iter()
        .filter(|c| c.alive && settlement.is_none_or(|sid| c.settlement == Some(sid)))
        .map(|c| u32::from(c.inventory.food))
        .sum();
    stored + carried
}

fn research_progress(world: &World, tech: Tech) -> f32 {
    if world.tech.has(tech) {
        return 1.0;
    }
    let Some(target_index) = TECH_ORDER.iter().position(|t| *t == tech) else {
        return 0.0;
    };
    let known = TECH_ORDER[..target_index].iter().filter(|t| world.tech.has(**t)).count() as f32;
    let partial = crate::tech::best_fraction(world, tech).min(0.99);
    ((known + partial) / (target_index + 1) as f32).min(0.99)
}

fn compute_progress(world: &World, state: &DirectiveState) -> f32 {
    let scope = state.public.settlement;
    let progress = match state.public.directive {
        Directive::BuildHouses { count } => state.counter / count.max(1) as f32,
        Directive::StockpileFood { amount } => scope_food(world, scope) as f32 / amount.max(1) as f32,
        Directive::Research { tech } => research_progress(world, tech),
        Directive::Grow { population } => {
            let now = population_in_scope(world, scope);
            if population <= state.baseline {
                1.0
            } else {
                (now as f32 - state.baseline as f32) / (population - state.baseline) as f32
            }
        }
        Directive::Settle { x, y } => {
            let target = (x, y);
            if world.settlements.iter().any(|s| chebyshev(s.center, target) <= 10) {
                1.0
            } else {
                let houses = world
                    .buildings
                    .iter()
                    .filter(|b| b.kind == BuildingKind::House && chebyshev((b.x, b.y), target) <= 8)
                    .count();
                (houses as f32 / 3.0 * 0.9).min(0.95)
            }
        }
        Directive::Explore => {
            let walkable = world.walkable_total.max(1) as f32;
            let remaining = (world.walkable_total as u32).saturating_sub(state.baseline) as f32;
            let goal = (walkable / 3.0).min(remaining).max(1.0);
            (world.explored_count as f32 - state.baseline as f32) / goal
        }
        Directive::Peace => state.counter,
        Directive::Festival => {
            let members = population_in_scope(world, scope).max(1) as f32;
            state.counter / (members * 48.0)
        }
    };
    progress.clamp(0.0, 1.0)
}

pub(crate) fn update(world: &mut World) {
    if world.tick % 24 != 3 {
        return;
    }
    mark_explored(world);
    let days_per_season = world.days_per_season().max(1) as f32;
    let peaceful = world.rivalries_today <= 2;
    world.rivalries_today = 0;
    for index in 0..world.directives.len() {
        if world.directives[index].public.status != DirectiveStatus::Active {
            continue;
        }
        if world.directives[index].public.directive == Directive::Peace {
            let state = &mut world.directives[index];
            state.counter = if peaceful {
                state.counter + 1.0 / days_per_season
            } else {
                (state.counter - 0.5 / days_per_season).max(0.0)
            };
        }
        let progress = compute_progress(world, &world.directives[index]);
        world.directives[index].public.progress = (progress * 100.0).round() / 100.0;
        if progress >= 1.0 {
            resolve(world, index, DirectiveStatus::Done);
        } else if world.tick >= world.directives[index].public.deadline_tick {
            resolve(world, index, DirectiveStatus::Failed);
        }
    }
    recruit_settlers(world);
    release_settled(world);
    let keep_for = world.season_len();
    let tick = world.tick;
    world.directives.retain(|state| state.resolved_tick.is_none_or(|resolved| tick < resolved + keep_for));
}

fn release_settled(world: &mut World) {
    let active_targets: Vec<(u16, u16)> = world
        .directives
        .iter()
        .filter(|s| s.public.status == DirectiveStatus::Active)
        .filter_map(|s| match s.public.directive {
            Directive::Settle { x, y } => Some((x, y)),
            _ => None,
        })
        .collect();
    let tick = world.tick;
    for citizen in world.citizens.iter_mut() {
        let Some(target) = citizen.settler_target else {
            continue;
        };
        let expired = match citizen.settler_since {
            Some(since) => tick >= since + PARTY_TARGET_TICKS,
            None => !active_targets.iter().any(|t| chebyshev(*t, target) <= 4),
        };
        if citizen.home.is_some() || expired {
            citizen.settler_target = None;
            citizen.settler_since = None;
        }
    }
}

fn resolve(world: &mut World, index: usize, status: DirectiveStatus) {
    let tick = world.tick;
    let state = &mut world.directives[index];
    state.public.status = status;
    state.resolved_tick = Some(tick);
    if status == DirectiveStatus::Done {
        state.public.progress = 1.0;
    }
    let description = state.public.directive.describe();
    let directive = state.public.directive.clone();
    let scope = state.public.settlement;
    let (kind, text) = match status {
        DirectiveStatus::Done => (EventKind::DirectiveDone, format!("The people fulfilled the directive: {description}")),
        _ => (EventKind::DirectiveFailed, format!("The directive failed: {description}")),
    };
    world.log(kind, text, Vec::new(), world.map_center());
    if status == DirectiveStatus::Done {
        society::raise_settlement_awareness(world, scope, 5.0);
    }
    if status == DirectiveStatus::Done && matches!(directive, Directive::Festival | Directive::Peace) {
        let bonus = if directive == Directive::Festival { 5 } else { 3 };
        let members: Vec<(usize, u32, Option<u32>)> = (0..world.citizens.len())
            .filter(|&i| world.citizens[i].alive && scope.is_none_or(|sid| world.citizens[i].settlement == Some(sid)))
            .map(|i| (i, world.citizens[i].id, world.citizens[i].settlement))
            .collect();
        for &(i, _, settlement) in &members {
            for &(_, other_id, other_settlement) in &members {
                if settlement.is_some() && settlement == other_settlement {
                    world.citizens[i].adjust_affinity(other_id, bonus);
                }
            }
        }
    }
}

pub(crate) fn views(world: &World) -> Vec<ActiveDirective> {
    world.directives.iter().map(|state| state.public.clone()).collect()
}

#[cfg(test)]
mod tests {
    use super::{PARTY_TARGET_TICKS, release_settled};
    use crate::world::{Config, World};

    #[test]
    fn party_targets_last_until_a_home_or_thirty_days() {
        let mut world = World::new(Config::default());
        let tick = world.tick;
        for index in 0..2 {
            world.citizens[index].home = None;
            world.citizens[index].settler_target = Some((10, 10));
        }
        world.citizens[0].settler_since = Some(tick);
        world.citizens[1].settler_since = None;
        release_settled(&mut world);
        assert_eq!(world.citizens[0].settler_target, Some((10, 10)), "a party target outlives the directive check");
        assert_eq!(world.citizens[1].settler_target, None, "a directive target needs an active Settle directive");
        world.tick = tick + PARTY_TARGET_TICKS - 1;
        release_settled(&mut world);
        assert_eq!(world.citizens[0].settler_target, Some((10, 10)));
        world.tick = tick + PARTY_TARGET_TICKS;
        release_settled(&mut world);
        assert_eq!(world.citizens[0].settler_target, None, "a party target lapses after 30 days");
    }
}

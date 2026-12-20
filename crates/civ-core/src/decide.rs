use crate::agent::{self, Item};
use crate::citizen::{Goal, Occupation, SkillKind, chebyshev};
use crate::directive::{self, CitizenBias};
use crate::environment::LocalSeason;
use crate::pathfind::Pathfinder;
use crate::rng::{hash3, hash_unit};
use crate::settlement::{BuildingKind, Rule};
use crate::tech::Tech;
use crate::terrain::{FALLOW_YIELD, RIPE, TileKind};
use crate::trace::{self, Decision, Reason};
use crate::world::World;

pub(crate) const SEARCH_WIDE: usize = 1800;
pub(crate) const SEARCH_NEAR: usize = 600;
pub(crate) const SEARCH_LONG: usize = 8000;
pub(crate) const AGENT_IDLE_FALLBACK: u64 = 48;
pub(crate) const MEETING_WAIT: u16 = 24;

const HOLD_BONUS: f32 = 12.0;
const FESTIVAL_SOCIAL: f32 = 20.0;
const NIGHT_REST_BONUS: f32 = 30.0;
const NIGHT_REST_BELOW: f32 = 95.0;
const DAWN_HOUR: u64 = 5;
const DUSK_HOUR: u64 = 21;
const HUNGER_ALARM: f32 = 75.0;
const HUNGER_CALM: f32 = 40.0;
const COLD_ALARM: f32 = 25.0;
const COLD_CALM: f32 = 70.0;
const TIRED_ALARM: f32 = 8.0;
const TIRED_CALM: f32 = 30.0;
const GUARDIAN_RANGE: i32 = 20;
const WANDER_SAMPLES: u64 = 6;
const EXPLORE_SAMPLES: u64 = 6;
const MOOD_WORK: u64 = 0x4D4F_4F44_574F_524B;
const MOOD_SOCIAL: u64 = 0x4D4F_4F44_534F_4349;
const ROLE_ROLL: u64 = 0x524F_4C45_524F_4C4C;
const PARTNER_PICK: u64 = 0x5041_5254_4E45_5250;
const WANDER_PICK: u64 = 0x5741_4E44_4552_5350;
const EXPLORE_PICK: u64 = 0x4558_504C_4F52_4550;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Choice {
    Eat,
    WithdrawFood,
    Forage,
    Rest,
    Shelter,
    Work,
    Deposit,
    Socialise,
    Research,
    Explore,
    Wander,
    Migrate,
}

pub(crate) const CHOICES: [Choice; 12] = [
    Choice::Eat,
    Choice::WithdrawFood,
    Choice::Forage,
    Choice::Rest,
    Choice::Shelter,
    Choice::Work,
    Choice::Deposit,
    Choice::Socialise,
    Choice::Research,
    Choice::Explore,
    Choice::Wander,
    Choice::Migrate,
];

impl Choice {
    pub(crate) fn name(self) -> &'static str {
        match self {
            Choice::Eat => "Eat",
            Choice::WithdrawFood => "WithdrawFood",
            Choice::Forage => "Forage",
            Choice::Rest => "Rest",
            Choice::Shelter => "Shelter",
            Choice::Work => "Work",
            Choice::Deposit => "Deposit",
            Choice::Socialise => "Socialise",
            Choice::Research => "Research",
            Choice::Explore => "Explore",
            Choice::Wander => "Wander",
            Choice::Migrate => "Migrate",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Trigger {
    Idle,
    Interrupt,
}

struct Chosen {
    plan: Plan,
    choice: Choice,
    reason: Reason,
    options: Vec<(f32, Choice)>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Intent {
    pub choice: Choice,
    pub until_tick: u64,
}

pub(crate) fn daily_hash(world: &World, salt: u64, key: u64) -> f32 {
    hash_unit(world.config.seed ^ salt, key, world.tick / 24)
}

fn mood(world: &World, id: u32, salt: u64) -> f32 {
    daily_hash(world, salt, u64::from(id))
}

pub(crate) fn warm_enough(warmth: f32) -> bool {
    warmth >= COLD_CALM
}

pub(crate) fn resting_through_night(world: &World, index: usize) -> bool {
    world.citizens[index].intent.is_some_and(|intent| intent.choice == Choice::Rest && intent.until_tick > world.tick)
}

#[derive(Clone, Debug)]
pub(crate) struct SettlementInfo {
    pub id: u32,
    pub members: u32,
    pub homeless: u32,
    pub capacity: u32,
    pub store: (u16, u16),
    pub center: (u16, u16),
    pub food: u32,
    pub wood: u32,
    pub stone: u32,
    pub rule: Option<Rule>,
    pub food_capacity: u32,
    pub festive: bool,
}

pub(crate) fn settlement_infos(world: &World) -> Vec<SettlementInfo> {
    world
        .settlements
        .iter()
        .map(|s| {
            let mut members = 0;
            let mut homeless = 0;
            for c in &world.citizens {
                if c.alive && c.settlement == Some(s.id) {
                    members += 1;
                    if c.home.is_none() {
                        homeless += 1;
                    }
                }
            }
            let capacity = world
                .buildings
                .iter()
                .filter(|b| b.kind == BuildingKind::House && b.settlement == Some(s.id))
                .count() as u32
                * 4;
            let store = world.building(s.storehouse).map_or(s.center, |b| (b.x, b.y));
            SettlementInfo {
                id: s.id,
                members,
                homeless,
                capacity,
                store,
                center: s.center,
                food: s.food,
                wood: s.wood,
                stone: s.stone,
                rule: s.rule,
                food_capacity: crate::settlement::food_capacity(world, s.id, members),
                festive: crate::culture::festive(world, s),
            }
        })
        .collect()
}

#[derive(Clone, Debug)]
pub(crate) struct Plan {
    pub goal: Goal,
    pub target: Option<(u16, u16)>,
    pub path: Vec<(u16, u16)>,
    pub target_citizen: Option<u32>,
    pub work_ticks: u16,
    pub want: u16,
    pub cargo: [u16; 3],
    pub give: Option<(Item, u16)>,
    pub teach_skill: Option<SkillKind>,
}

impl Plan {
    pub fn here(goal: Goal, position: (u16, u16)) -> Plan {
        Plan {
            goal,
            target: Some(position),
            path: Vec::new(),
            target_citizen: None,
            work_ticks: 0,
            want: 0,
            cargo: [0; 3],
            give: None,
            teach_skill: None,
        }
    }

    pub fn walk(goal: Goal, target: (u16, u16), path: Vec<(u16, u16)>) -> Plan {
        Plan { path, ..Plan::here(goal, target) }
    }

    pub fn want(mut self, want: u16) -> Plan {
        self.want = want;
        self
    }

    pub fn ticks(mut self, ticks: u16) -> Plan {
        self.work_ticks = ticks;
        self
    }

    pub fn with_citizen(mut self, id: u32) -> Plan {
        self.target_citizen = Some(id);
        self
    }

    pub fn cargo(mut self, cargo: [u16; 3]) -> Plan {
        self.cargo = cargo;
        self
    }
}

pub(crate) fn apply(world: &mut World, index: usize, plan: Plan) {
    let claim = matches!(plan.goal, Goal::Till | Goal::Plant | Goal::Harvest | Goal::Build);
    if claim {
        if let Some((x, y)) = plan.target {
            let idx = world.grid.idx(x, y);
            world.claims[idx] = world.tick;
        }
    }
    let citizen = &mut world.citizens[index];
    citizen.goal = plan.goal;
    citizen.target = plan.target;
    citizen.path = plan.path;
    citizen.target_citizen = plan.target_citizen;
    citizen.work = 0.0;
    citizen.work_ticks = plan.work_ticks;
    citizen.want = plan.want;
    citizen.cargo = plan.cargo;
    citizen.give = plan.give;
    citizen.teach_skill = plan.teach_skill;
    citizen.hailed_by = None;
}

pub(crate) fn run(world: &mut World) {
    let tick = world.tick;
    for index in 0..world.citizens.len() {
        let citizen = &world.citizens[index];
        if citizen.alive && matches!(citizen.goal, Goal::Till | Goal::Plant | Goal::Harvest | Goal::Build) {
            if let Some((x, y)) = citizen.target {
                let idx = world.grid.idx(x, y);
                world.claims[idx] = tick;
            }
        }
    }
    let infos = settlement_infos(world);
    let mut pathfinder = std::mem::take(&mut world.pathfinder);
    for index in 0..world.citizens.len() {
        if !world.citizens[index].alive {
            continue;
        }
        pathfinder.can_sail = world.can_sail(index);
        if world.citizens[index].is_agent() {
            if let Some(action) = world.citizens[index].pending.take() {
                world.citizens[index].last_agent_tick = tick;
                agent::begin_action(world, &mut pathfinder, &infos, index, action);
                continue;
            }
            let citizen = &world.citizens[index];
            if !citizen.agent_auto && tick.saturating_sub(citizen.last_agent_tick) < AGENT_IDLE_FALLBACK {
                continue;
            }
        }
        if let Some(trigger) = needs_decision(world, index) {
            world.movement.decisions += 1;
            let chosen = choose(world, &mut pathfinder, &infos, index, trigger);
            if world.tracer.enabled {
                trace_decision(world, index, &chosen);
            }
            apply(world, index, chosen.plan);
        }
    }
    world.pathfinder = pathfinder;
}

pub(crate) fn trace_flags(world: &World, index: usize) -> u8 {
    let c = &world.citizens[index];
    let mut flags = 0;
    for (on, bit) in [
        (c.hunger_alarm, trace::FLAG_HUNGER_ALARM),
        (c.tired_alarm, trace::FLAG_TIRED_ALARM),
        (c.cold_alarm, trace::FLAG_COLD_ALARM),
        (world.is_night(), trace::FLAG_NIGHT),
        (c.is_adult(world.config.ticks_per_year), trace::FLAG_ADULT),
        (c.inventory.food > 0, trace::FLAG_CARRYING_FOOD),
    ] {
        if on {
            flags |= bit;
        }
    }
    flags
}

pub(crate) fn trace_plan(world: &mut World, index: usize, choice: Choice, reason: Reason, plan: &Plan, options: &[(f32, Choice)]) {
    if !world.tracer.enabled {
        return;
    }
    let c = &world.citizens[index];
    let decision = Decision {
        tick: world.tick,
        citizen: c.id,
        settlement: c.settlement,
        chosen: choice,
        reason,
        goal: plan.goal,
        target: plan.target,
        options,
        hunger: c.hunger,
        energy: c.energy,
        warmth: c.warmth,
        flags: trace_flags(world, index),
    };
    world.tracer.record(&decision, 24);
}

fn trace_decision(world: &mut World, index: usize, chosen: &Chosen) {
    trace_plan(world, index, chosen.choice, chosen.reason, &chosen.plan, &chosen.options);
}

fn needs_decision(world: &mut World, index: usize) -> Option<Trigger> {
    let cold = world.is_cold_at(world.citizens[index].position());
    let tick = world.tick;
    let c = &mut world.citizens[index];
    let mut interrupted = false;
    if c.hunger_alarm {
        c.hunger_alarm = c.hunger > HUNGER_CALM;
    } else if c.hunger >= HUNGER_ALARM {
        c.hunger_alarm = true;
        interrupted |= !matches!(c.goal, Goal::Eat | Goal::Withdraw | Goal::Gather);
    }
    if c.tired_alarm {
        c.tired_alarm = c.energy < TIRED_CALM;
    } else if c.energy <= TIRED_ALARM {
        c.tired_alarm = true;
        interrupted |= !matches!(c.goal, Goal::Rest | Goal::Eat | Goal::GoHome);
    }
    if c.cold_alarm {
        c.cold_alarm = !warm_enough(c.warmth);
    } else if cold && c.home.is_some() && c.warmth < COLD_ALARM {
        c.cold_alarm = true;
        interrupted |= !matches!(c.goal, Goal::Rest | Goal::GoHome | Goal::Eat);
    }
    if interrupted {
        if let Some(intent) = c.intent.as_mut() {
            intent.until_tick = intent.until_tick.min(tick);
        }
    }
    if c.goal == Goal::Idle {
        return Some(if interrupted { Trigger::Interrupt } else { Trigger::Idle });
    }
    if c.goal == Goal::Migrate && !c.path.is_empty() {
        return (c.hunger >= 90.0 && c.inventory.food > 0).then_some(Trigger::Interrupt);
    }
    interrupted.then_some(Trigger::Interrupt)
}

pub(crate) fn info_for<'a>(infos: &'a [SettlementInfo], settlement: Option<u32>) -> Option<&'a SettlementInfo> {
    settlement.and_then(|id| infos.iter().find(|s| s.id == id))
}

pub(crate) fn keep_food(rule: Option<Rule>, stockpile: bool, share: f32) -> u16 {
    let base: u16 = if stockpile {
        2
    } else if rule == Some(Rule::ShareFood) {
        4
    } else {
        8
    };
    if share > 0.7 {
        base.saturating_sub(2).max(2)
    } else if share < 0.3 {
        base + 4
    } else {
        base
    }
}

fn hold_until(world: &World, choice: Choice) -> u64 {
    let tick = world.tick;
    let hour = tick % 24;
    let midnight = tick - hour;
    let daytime = (DAWN_HOUR..DUSK_HOUR).contains(&hour);
    match choice {
        Choice::Work | Choice::Research | Choice::Explore if daytime => midnight + DUSK_HOUR,
        Choice::Rest if !daytime && hour >= DUSK_HOUR => midnight + 24 + DAWN_HOUR,
        Choice::Rest if !daytime => midnight + DAWN_HOUR,
        _ => tick,
    }
}

fn score_options(world: &World, info: Option<&SettlementInfo>, index: usize, bias: &CitizenBias, alarmed: bool) -> Vec<(f32, Choice)> {
    let night = world.is_night();
    let tpy = world.config.ticks_per_year;
    let c = &world.citizens[index];
    let cold = world.is_cold_at(c.position());
    let ration = info.is_some_and(|s| s.rule == Some(Rule::Ration));
    let eat_at = if ration { 55.0 } else { 40.0 };
    let hunger = c.hunger;
    let energy = c.energy;
    let food = c.inventory.food;
    let adult = c.is_adult(tpy);
    let mut options: Vec<(f32, Choice)> = Vec::with_capacity(12);
    if hunger > eat_at {
        if food > 0 {
            options.push((60.0 + hunger, Choice::Eat));
        } else {
            if info.is_some_and(|s| s.food > 0) {
                options.push((58.0 + hunger, Choice::WithdrawFood));
            }
            options.push((52.0 + hunger, Choice::Forage));
        }
    } else if food < 3 && hunger > 20.0 {
        options.push((34.0, Choice::Forage));
    }
    if energy < 30.0 {
        options.push((40.0 + (100.0 - energy), Choice::Rest));
    }
    if night && energy < NIGHT_REST_BELOW {
        options.push((56.0 + if alarmed { 0.0 } else { NIGHT_REST_BONUS }, Choice::Rest));
    }
    if cold && c.home.is_some() && (c.warmth < 55.0 || c.cold_alarm) {
        options.push((62.0 + (55.0 - c.warmth).max(0.0), Choice::Shelter));
    }
    let mut work_score = 45.0 + c.personality.ambition * 15.0 + mood(world, c.id, MOOD_WORK) * 10.0;
    if bias.build && matches!(c.occupation, Occupation::Builder | Occupation::Woodcutter | Occupation::Miner) {
        work_score += 15.0;
    }
    options.push((if adult { work_score } else { 30.0 }, Choice::Work));
    let keep = keep_food(info.and_then(|s| s.rule), bias.stockpile, c.weights.share_vs_hoard);
    let store_has_room = info.is_some_and(|s| s.food < s.food_capacity);
    let depositable = info.is_some()
        && c.occupation != Occupation::Builder
        && ((food >= keep + 6 && store_has_room) || c.inventory.wood >= 10 || c.inventory.stone >= 8);
    if depositable {
        options.push((50.0, Choice::Deposit));
    }
    if hunger < 60.0 && energy > 30.0 {
        let mut social = 20.0 + c.personality.sociability * 35.0 + mood(world, c.id, MOOD_SOCIAL) * 10.0;
        if bias.festival {
            social += 35.0;
        }
        if bias.grow || bias.peace {
            social += 12.0;
        }
        if info.is_some_and(|s| s.festive) {
            social += FESTIVAL_SOCIAL;
        }
        options.push((social, Choice::Socialise));
    }
    if bias.research && adult && hunger < 60.0 {
        options.push((50.0 + c.personality.curiosity * 20.0, Choice::Research));
    } else if adult && hunger < 50.0 && c.weights.research_vs_food > 0.65 && c.occupation != Occupation::Scholar {
        options.push((30.0 + (c.weights.research_vs_food - 0.65) * 60.0, Choice::Research));
    }
    if bias.explore && adult && hunger < 55.0 && energy > 35.0 {
        options.push((42.0 + c.personality.curiosity * 20.0, Choice::Explore));
    }
    options.push((5.0, Choice::Wander));
    if let Some(intent) = c.intent {
        for option in options.iter_mut().filter(|option| option.1 == intent.choice) {
            option.0 += HOLD_BONUS;
        }
    }
    options.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
    options
}

fn plan_choice(
    world: &mut World,
    pathfinder: &mut Pathfinder,
    info: Option<&SettlementInfo>,
    index: usize,
    choice: Choice,
    bias: &CitizenBias,
) -> Option<Plan> {
    match choice {
        Choice::Eat => plan_eat(world, index),
        Choice::WithdrawFood => plan_withdraw(world, pathfinder, info, index, [8, 0, 0]),
        Choice::Forage => plan_forage(world, pathfinder, index, 8),
        Choice::Rest => plan_rest(world, pathfinder, index),
        Choice::Shelter => plan_go_home(world, pathfinder, index),
        Choice::Work => plan_work(world, pathfinder, info, index, bias),
        Choice::Deposit => plan_deposit(world, pathfinder, info, index),
        Choice::Socialise => plan_socialise(world, pathfinder, index, None),
        Choice::Research => plan_research(world, index),
        Choice::Explore => plan_explore(world, pathfinder, index),
        Choice::Wander => plan_wander(world, pathfinder, index),
        Choice::Migrate => None,
    }
}

fn directed(bias: &CitizenBias, choice: Choice) -> bool {
    match choice {
        Choice::Research => bias.research,
        Choice::Explore => bias.explore,
        Choice::Socialise => bias.festival,
        _ => false,
    }
}

fn choose(world: &mut World, pathfinder: &mut Pathfinder, infos: &[SettlementInfo], index: usize, trigger: Trigger) -> Chosen {
    let tick = world.tick;
    let bias = directive::citizen_bias(world, index);
    let c = &world.citizens[index];
    let position = c.position();
    let alarmed = c.hunger_alarm || c.cold_alarm || c.tired_alarm;
    let held = c.intent.filter(|intent| intent.until_tick > tick && !alarmed);
    let info = info_for(infos, c.settlement);
    if let Some(intent) = held {
        if let Some(plan) = plan_choice(world, pathfinder, info, index, intent.choice, &bias) {
            return Chosen { plan, choice: intent.choice, reason: Reason::Committed, options: Vec::new() };
        }
    }
    let options = score_options(world, info, index, &bias, alarmed);
    for &(_, option) in &options {
        if let Some(plan) = plan_choice(world, pathfinder, info, index, option, &bias) {
            let until_tick = hold_until(world, option);
            world.citizens[index].intent = Some(Intent { choice: option, until_tick });
            let reason = if trigger == Trigger::Interrupt {
                Reason::NeedInterrupt
            } else if directed(&bias, option) {
                Reason::Directive
            } else {
                Reason::Rescore
            };
            return Chosen { plan, choice: option, reason, options };
        }
    }
    world.citizens[index].intent = None;
    Chosen { plan: Plan::here(Goal::Rest, position).ticks(6), choice: Choice::Rest, reason: Reason::Fallback, options }
}

pub(crate) fn home_position(world: &World, index: usize) -> Option<(u16, u16)> {
    world.citizens[index].home.and_then(|id| world.building(id)).map(|b| (b.x, b.y))
}

pub(crate) fn plan_eat(world: &World, index: usize) -> Option<Plan> {
    let c = &world.citizens[index];
    if c.inventory.food == 0 {
        return None;
    }
    Some(Plan::here(Goal::Eat, c.position()))
}

pub(crate) fn plan_withdraw(
    world: &World,
    pathfinder: &mut Pathfinder,
    info: Option<&SettlementInfo>,
    index: usize,
    cargo: [u16; 3],
) -> Option<Plan> {
    let info = info?;
    let available = [info.food, info.wood, info.stone];
    let enough = (0..3).all(|k| cargo[k] == 0 || available[k] >= u32::from(cargo[k]).min(4));
    if !enough || cargo.iter().all(|amount| *amount == 0) {
        return None;
    }
    let start = world.citizens[index].position();
    let path = pathfinder.path_to(&world.grid, start, info.store, SEARCH_LONG)?;
    Some(Plan::walk(Goal::Withdraw, info.store, path).cargo(cargo))
}

pub(crate) fn plan_forage(world: &World, pathfinder: &mut Pathfinder, index: usize, want: u16) -> Option<Plan> {
    let c = &world.citizens[index];
    let limit = if c.occupation == Occupation::Child { 250 } else { SEARCH_WIDE };
    let grid = &world.grid;
    let taboo = crate::culture::taboo_for(world, index);
    let (idx, path) = pathfinder.search(grid, c.position(), limit, |idx| {
        grid.tiles[idx].food >= 2 && taboo.is_none_or(|taboo| crate::culture::source_of(grid, idx) != Some(taboo))
    })?;
    Some(Plan::walk(Goal::Gather, grid.xy(idx), path).want(want))
}

pub(crate) fn plan_rest(world: &World, pathfinder: &mut Pathfinder, index: usize) -> Option<Plan> {
    let c = &world.citizens[index];
    if let Some(home) = home_position(world, index) {
        if home != c.position() && chebyshev(home, c.position()) <= 25 {
            if let Some(path) = pathfinder.path_to(&world.grid, c.position(), home, SEARCH_NEAR * 3) {
                return Some(Plan::walk(Goal::GoHome, home, path));
            }
        }
    }
    Some(Plan::here(Goal::Rest, c.position()))
}

pub(crate) fn plan_go_home(world: &World, pathfinder: &mut Pathfinder, index: usize) -> Option<Plan> {
    let home = home_position(world, index)?;
    let c = &world.citizens[index];
    if home == c.position() {
        return Some(Plan::here(Goal::Rest, home));
    }
    let path = pathfinder.path_to(&world.grid, c.position(), home, SEARCH_LONG)?;
    Some(Plan::walk(Goal::GoHome, home, path))
}

pub(crate) fn plan_chop(world: &World, pathfinder: &mut Pathfinder, index: usize, want: u16) -> Option<Plan> {
    let grid = &world.grid;
    let start = world.citizens[index].position();
    let (idx, path) = pathfinder.search(grid, start, SEARCH_WIDE, |idx| {
        grid.tiles[idx].kind.has_wood() && grid.tiles[idx].wood > 0
    })?;
    Some(Plan::walk(Goal::Chop, grid.xy(idx), path).want(want))
}

pub(crate) fn mineable(world: &World, idx: usize) -> bool {
    let grid = &world.grid;
    let tile = &grid.tiles[idx];
    if tile.kind == TileKind::Hills && tile.stone > 0 {
        return true;
    }
    let (x, y) = grid.xy(idx);
    [(0i32, -1i32), (1, 0), (0, 1), (-1, 0)].iter().any(|(dx, dy)| {
        let nx = i32::from(x) + dx;
        let ny = i32::from(y) + dy;
        grid.contains(nx, ny) && {
            let other = grid.tile(nx as u16, ny as u16);
            other.kind == TileKind::Mountain && other.stone > 0
        }
    })
}

pub(crate) fn plan_mine(world: &World, pathfinder: &mut Pathfinder, index: usize, want: u16) -> Option<Plan> {
    let start = world.citizens[index].position();
    let (idx, path) = pathfinder.search(&world.grid, start, SEARCH_WIDE * 2, |idx| mineable(world, idx))?;
    Some(Plan::walk(Goal::Mine, world.grid.xy(idx), path).want(want))
}

fn farm_anchor(world: &World, info: Option<&SettlementInfo>, index: usize) -> Option<(u16, u16)> {
    info.map(|s| s.center).or_else(|| home_position(world, index))
}

fn farms_near(world: &World, anchor: (u16, u16), radius: i32) -> u32 {
    let mut count = 0;
    for dy in -radius..=radius {
        for dx in -radius..=radius {
            let x = i32::from(anchor.0) + dx;
            let y = i32::from(anchor.1) + dy;
            if world.grid.contains(x, y) {
                let tile = world.grid.tile(x as u16, y as u16);
                if tile.kind == TileKind::Farm && tile.max_yield >= FALLOW_YIELD {
                    count += 1;
                }
            }
        }
    }
    count
}

pub(crate) fn plan_till(world: &World, pathfinder: &mut Pathfinder, info: Option<&SettlementInfo>, index: usize) -> Option<Plan> {
    if !world.citizens[index].known.has(Tech::Agriculture) {
        return None;
    }
    let anchor = farm_anchor(world, info, index)?;
    let cap = info.map_or(3, |s| s.members * 6 / 10 + 2);
    if farms_near(world, anchor, 9) >= cap {
        return None;
    }
    let grid = &world.grid;
    let tick = world.tick;
    let start = if grid.walkable(i32::from(anchor.0), i32::from(anchor.1)) { anchor } else { world.nearest_walkable(anchor)? };
    let (idx, _) = pathfinder.search(grid, start, 500, |idx| {
        let tile = &grid.tiles[idx];
        let distance = chebyshev(grid.xy(idx), anchor);
        matches!(tile.kind, TileKind::Grass | TileKind::Sand)
            && world.building_at[idx] == 0
            && world.claims[idx] != tick
            && (2..=8).contains(&distance)
    })?;
    let site = grid.xy(idx);
    let path = pathfinder.path_to(grid, world.citizens[index].position(), site, SEARCH_LONG)?;
    Some(Plan::walk(Goal::Till, site, path))
}

pub(crate) fn plan_plant(world: &World, pathfinder: &mut Pathfinder, index: usize) -> Option<Plan> {
    let here = world.citizens[index].position();
    if !world.citizens[index].known.has(Tech::Agriculture) || world.local_season_at(here.1) == LocalSeason::Winter {
        return None;
    }
    let grid = &world.grid;
    let tick = world.tick;
    let start = world.citizens[index].position();
    let (idx, path) = pathfinder.search(grid, start, 900, |idx| {
        let tile = &grid.tiles[idx];
        tile.kind == TileKind::Farm && tile.growth == 0 && tile.max_yield >= FALLOW_YIELD && world.claims[idx] != tick
    })?;
    Some(Plan::walk(Goal::Plant, grid.xy(idx), path))
}

pub(crate) fn plan_harvest(world: &World, pathfinder: &mut Pathfinder, index: usize) -> Option<Plan> {
    let grid = &world.grid;
    let tick = world.tick;
    let start = world.citizens[index].position();
    let (idx, path) = pathfinder.search(grid, start, 1200, |idx| {
        let tile = &grid.tiles[idx];
        tile.kind == TileKind::Farm && tile.growth >= RIPE && world.claims[idx] != tick
    })?;
    Some(Plan::walk(Goal::Harvest, grid.xy(idx), path))
}

fn build_anchor(world: &World, info: Option<&SettlementInfo>, index: usize) -> ((u16, u16), i32) {
    let c = &world.citizens[index];
    if let Some(target) = c.settler_target {
        return (target, 1);
    }
    if let Some(info) = info {
        return (info.center, 2);
    }
    let position = c.position();
    let nearest = world
        .buildings
        .iter()
        .filter(|b| b.kind == BuildingKind::House)
        .map(|b| (chebyshev((b.x, b.y), position), (b.x, b.y)))
        .filter(|(d, _)| *d <= 14)
        .min_by_key(|(d, p)| (*d, p.1, p.0));
    match nearest {
        Some((_, house)) => (house, 1),
        None => (position, 0),
    }
}

pub(crate) fn plan_build_site(world: &World, pathfinder: &mut Pathfinder, info: Option<&SettlementInfo>, index: usize) -> Option<Plan> {
    let (anchor, min_distance) = build_anchor(world, info, index);
    let grid = &world.grid;
    let tick = world.tick;
    let start = if grid.walkable(i32::from(anchor.0), i32::from(anchor.1)) { anchor } else { world.nearest_walkable(anchor)? };
    let (idx, _) = pathfinder.search(grid, start, 700, |idx| {
        let tile = &grid.tiles[idx];
        let position = grid.xy(idx);
        let distance = chebyshev(position, anchor);
        tile.kind.buildable()
            && world.building_at[idx] == 0
            && world.claims[idx] != tick
            && distance >= min_distance
            && distance <= 9
            && !world.building_adjacent(position)
    })?;
    let site = grid.xy(idx);
    let path = pathfinder.path_to(grid, world.citizens[index].position(), site, SEARCH_LONG)?;
    Some(Plan::walk(Goal::Build, site, path))
}

pub(crate) fn plan_deposit(world: &World, pathfinder: &mut Pathfinder, info: Option<&SettlementInfo>, index: usize) -> Option<Plan> {
    let info = info?;
    let start = world.citizens[index].position();
    if start == info.store {
        return Some(Plan::here(Goal::Deposit, start));
    }
    let path = pathfinder.path_to(&world.grid, start, info.store, SEARCH_LONG)?;
    Some(Plan::walk(Goal::Deposit, info.store, path))
}

fn interruptible(world: &World, target: usize, me: u32) -> bool {
    let t = &world.citizens[target];
    if t.is_agent() || !t.alive {
        return false;
    }
    let free = matches!(t.goal, Goal::Idle | Goal::Wander);
    let coming = matches!(t.goal, Goal::Socialise | Goal::Teach) && t.target_citizen == Some(me);
    free || coming
}

fn approachable(world: &World, pathfinder: &Pathfinder, index: usize, target: usize) -> bool {
    let me = &world.citizens[index];
    let t = &world.citizens[target];
    target != index
        && t.alive
        && chebyshev(t.position(), me.position()) <= 10
        && world.grid.same_landmass_for(me.position(), t.position(), pathfinder.can_sail)
        && (t.path.is_empty() || interruptible(world, target, me.id))
}

fn meeting_point(world: &World, pathfinder: &Pathfinder, from: (u16, u16), there: (u16, u16), target_can_sail: bool) -> (u16, u16) {
    let mid = (
        ((u32::from(from.0) + u32::from(there.0)) / 2) as u16,
        ((u32::from(from.1) + u32::from(there.1)) / 2) as u16,
    );
    let usable = world.grid.walkable(i32::from(mid.0), i32::from(mid.1))
        && world.grid.same_landmass_for(from, mid, pathfinder.can_sail)
        && world.grid.same_landmass_for(there, mid, target_can_sail);
    if usable { mid } else { there }
}

fn meet(world: &mut World, pathfinder: &mut Pathfinder, index: usize, target_index: usize, goal: Goal) -> Option<Plan> {
    let me = world.citizens[index].id;
    let position = world.citizens[index].position();
    let target_id = world.citizens[target_index].id;
    let there = world.citizens[target_index].position();
    if target_id == me {
        return None;
    }
    if chebyshev(there, position) <= 1 {
        return Some(Plan::here(goal, position).with_citizen(target_id).want(1));
    }
    if !interruptible(world, target_index, me) {
        let path = pathfinder.path_to(&world.grid, position, there, SEARCH_NEAR * 4)?;
        return Some(Plan::walk(goal, there, path).with_citizen(target_id).want(1));
    }
    let target_can_sail = world.can_sail(target_index);
    let meeting = meeting_point(world, pathfinder, position, there, target_can_sail);
    let path = pathfinder.path_to(&world.grid, position, meeting, SEARCH_NEAR * 4)?;
    let own_sailing = pathfinder.can_sail;
    pathfinder.can_sail = target_can_sail;
    let target_path = if meeting == there { Some(Vec::new()) } else { pathfinder.path_to(&world.grid, there, meeting, SEARCH_NEAR * 4) };
    pathfinder.can_sail = own_sailing;
    let (meeting, target_path) = match target_path {
        Some(target_path) => (meeting, target_path),
        None => (there, Vec::new()),
    };
    let path = if meeting == there { pathfinder.path_to(&world.grid, position, there, SEARCH_NEAR * 4)? } else { path };
    let t = &mut world.citizens[target_index];
    t.goal = Goal::Socialise;
    t.target = Some(meeting);
    t.path = target_path;
    t.target_citizen = Some(me);
    t.hailed_by = Some(me);
    t.want = 0;
    t.work = 0.0;
    t.work_ticks = 0;
    t.give = None;
    t.teach_skill = None;
    Some(Plan::walk(goal, meeting, path).with_citizen(target_id).want(1))
}

pub(crate) fn plan_socialise(world: &mut World, pathfinder: &mut Pathfinder, index: usize, target: Option<u32>) -> Option<Plan> {
    let me = world.citizens[index].id;
    let target_index = match target {
        Some(id) => world.citizen_index(id).filter(|&t| world.citizens[t].alive && t != index)?,
        None => {
            let mut best: Option<(f32, usize)> = None;
            for other in 0..world.citizens.len() {
                if !approachable(world, pathfinder, index, other) {
                    continue;
                }
                let other_id = world.citizens[other].id;
                let affinity = f32::from(world.citizens[index].affinity(other_id));
                let pair = (u64::from(me) << 32) | u64::from(other_id);
                let score = affinity + daily_hash(world, PARTNER_PICK, pair) * 30.0;
                if best.is_none_or(|(s, _)| score > s) {
                    best = Some((score, other));
                }
            }
            best?.1
        }
    };
    meet(world, pathfinder, index, target_index, Goal::Socialise)
}

pub(crate) fn plan_teach(
    world: &mut World,
    pathfinder: &mut Pathfinder,
    index: usize,
    target: Option<u32>,
    skill: Option<SkillKind>,
) -> Option<Plan> {
    let c = &world.citizens[index];
    let skill = skill.unwrap_or_else(|| c.skills.best());
    let mine = c.skills.get(skill);
    let tpy = world.config.ticks_per_year;
    let target_index = match target {
        Some(id) => world.citizen_index(id).filter(|&t| world.citizens[t].alive && t != index)?,
        None => {
            let mut best: Option<(f32, usize)> = None;
            for other in 0..world.citizens.len() {
                if !approachable(world, pathfinder, index, other) {
                    continue;
                }
                let o = &world.citizens[other];
                let gap = mine - o.skills.get(skill);
                if gap < 15.0 {
                    continue;
                }
                let youth = if o.age_years(tpy) < 25 { 15.0 } else { 0.0 };
                let score = gap + youth + f32::from(c.affinity(o.id)) * 0.2;
                if best.is_none_or(|(s, _)| score > s) {
                    best = Some((score, other));
                }
            }
            best?.1
        }
    };
    let mut plan = meet(world, pathfinder, index, target_index, Goal::Teach)?;
    plan.teach_skill = Some(skill);
    Some(plan)
}

pub(crate) fn plan_research(world: &World, index: usize) -> Option<Plan> {
    let c = &world.citizens[index];
    Some(Plan::here(Goal::Research, c.position()).ticks(12))
}

fn guardian_anchor(world: &World, pathfinder: &Pathfinder, index: usize) -> (u16, u16) {
    let c = &world.citizens[index];
    let position = c.position();
    let tpy = world.config.ticks_per_year;
    let guardian = c.parents.iter().filter_map(|&parent| world.citizen_index(parent)).find(|&parent| {
        let p = &world.citizens[parent];
        p.alive
            && p.is_adult(tpy)
            && chebyshev(p.position(), position) <= GUARDIAN_RANGE
            && world.grid.same_landmass_for(position, p.position(), pathfinder.can_sail)
    });
    match guardian {
        Some(parent) => world.citizens[parent].position(),
        None => home_position(world, index)
            .filter(|home| world.grid.same_landmass_for(position, *home, pathfinder.can_sail))
            .unwrap_or(position),
    }
}

fn hashed_offset(bits: u64, reach: i32) -> (i32, i32) {
    let span = (2 * reach + 1) as u64;
    ((bits % span) as i32 - reach, ((bits >> 16) % span) as i32 - reach)
}

pub(crate) fn plan_wander(world: &mut World, pathfinder: &mut Pathfinder, index: usize) -> Option<Plan> {
    let start = world.citizens[index].position();
    let id = u64::from(world.citizens[index].id);
    let child = world.citizens[index].occupation == Occupation::Child;
    let anchor = if child { guardian_anchor(world, pathfinder, index) } else { start };
    let reach = if child { 5 } else { 3 + (world.citizens[index].gene_weights.explore_vs_stay * 4.0).round() as i32 };
    let seed = world.config.seed ^ WANDER_PICK;
    for sample in 0..WANDER_SAMPLES {
        let (dx, dy) = hashed_offset(hash3(seed, id, world.tick * WANDER_SAMPLES + sample), reach);
        let x = i32::from(anchor.0) + dx;
        let y = i32::from(anchor.1) + dy;
        if !world.grid.walkable(x, y) {
            continue;
        }
        let target = (x as u16, y as u16);
        if target == start || !world.grid.same_landmass_for(start, target, pathfinder.can_sail) {
            continue;
        }
        if let Some(path) = pathfinder.path_to(&world.grid, start, target, 400) {
            return Some(Plan::walk(Goal::Wander, target, path));
        }
    }
    if anchor != start {
        let path = pathfinder.path_to(&world.grid, start, anchor, 400)?;
        return Some(Plan::walk(Goal::Wander, anchor, path));
    }
    None
}

pub(crate) fn plan_explore(world: &mut World, pathfinder: &mut Pathfinder, index: usize) -> Option<Plan> {
    let start = world.citizens[index].position();
    let id = u64::from(world.citizens[index].id);
    let seed = world.config.seed ^ EXPLORE_PICK;
    for sample in 0..EXPLORE_SAMPLES {
        let (dx, dy) = hashed_offset(hash3(seed, id, world.tick * EXPLORE_SAMPLES + sample), 24);
        let x = i32::from(start.0) + dx;
        let y = i32::from(start.1) + dy;
        if !world.grid.walkable(x, y) {
            continue;
        }
        let idx = world.grid.idx(x as u16, y as u16);
        if world.explored[idx] || !world.reachable(start, (x as u16, y as u16)) {
            continue;
        }
        let target = (x as u16, y as u16);
        if let Some(path) = pathfinder.path_to(&world.grid, start, target, SEARCH_LONG) {
            return Some(Plan::walk(Goal::Explore, target, path));
        }
    }
    None
}

fn deposit_or<F>(world: &mut World, pathfinder: &mut Pathfinder, info: Option<&SettlementInfo>, index: usize, full: bool, otherwise: F) -> Option<Plan>
where
    F: FnOnce(&mut World, &mut Pathfinder) -> Option<Plan>,
{
    if full {
        if let Some(plan) = plan_deposit(world, pathfinder, info, index) {
            return Some(plan);
        }
    }
    otherwise(world, pathfinder)
}

fn gatherer_flow(world: &mut World, pathfinder: &mut Pathfinder, info: Option<&SettlementInfo>, index: usize, bias: &CitizenBias) -> Option<Plan> {
    let food = world.citizens[index].inventory.food;
    let threshold = if bias.stockpile { 8 } else { 14 };
    let room = info.is_some_and(|s| s.food < s.food_capacity || bias.stockpile);
    deposit_or(world, pathfinder, info, index, food >= threshold && room, |world, pathfinder| {
        plan_forage(world, pathfinder, index, 16)
    })
}

fn herd_flow(world: &mut World, pathfinder: &mut Pathfinder, info: Option<&SettlementInfo>, index: usize, bias: &CitizenBias) -> Option<Plan> {
    let start = world.citizens[index].position();
    let far = crate::herds::herd_for(world, index).filter(|herd| crate::citizen::chebyshev(*herd, start) > 4);
    let full = world.citizens[index].inventory.food >= 14;
    match far {
        Some(herd) if !full => {
            let target = world.nearest_walkable_from(start, herd, pathfinder.can_sail).filter(|t| *t != start);
            target
                .and_then(|target| pathfinder.path_to(&world.grid, start, target, SEARCH_LONG).map(|path| Plan::walk(Goal::Wander, target, path)))
                .or_else(|| gatherer_flow(world, pathfinder, info, index, bias))
        }
        _ => gatherer_flow(world, pathfinder, info, index, bias),
    }
}

fn woodcutter_flow(world: &mut World, pathfinder: &mut Pathfinder, info: Option<&SettlementInfo>, index: usize) -> Option<Plan> {
    let wood = world.citizens[index].inventory.wood;
    deposit_or(world, pathfinder, info, index, wood >= 20, |world, pathfinder| plan_chop(world, pathfinder, index, 20))
}

fn miner_flow(world: &mut World, pathfinder: &mut Pathfinder, info: Option<&SettlementInfo>, index: usize) -> Option<Plan> {
    let stone = world.citizens[index].inventory.stone;
    deposit_or(world, pathfinder, info, index, stone >= 15, |world, pathfinder| plan_mine(world, pathfinder, index, 15))
}

pub(crate) fn builder_flow(
    world: &mut World,
    pathfinder: &mut Pathfinder,
    info: Option<&SettlementInfo>,
    index: usize,
    bias: &CitizenBias,
    forced: bool,
) -> Option<Plan> {
    let c = &world.citizens[index];
    let needs_house = forced
        || bias.build
        || c.home.is_none()
        || c.settler_target.is_some()
        || info.is_some_and(|s| s.homeless > 0 || (s.rule == Some(Rule::Expand) && s.capacity < s.members + 4));
    if !needs_house {
        let (cost_wood, cost_stone) = world.house_cost(index);
        let (wood, stone) = (c.inventory.wood, c.inventory.stone);
        let kit = if wood < cost_wood {
            plan_chop(world, pathfinder, index, cost_wood)
        } else if stone < cost_stone {
            plan_mine(world, pathfinder, index, cost_stone)
        } else {
            None
        };
        return kit.or_else(|| gatherer_flow(world, pathfinder, info, index, bias));
    }
    let (cost_wood, cost_stone) = world.house_cost(index);
    let wood = c.inventory.wood;
    let stone = c.inventory.stone;
    if wood >= cost_wood && stone >= cost_stone {
        return plan_build_site(world, pathfinder, info, index);
    }
    let missing = [0, cost_wood.saturating_sub(wood), cost_stone.saturating_sub(stone)];
    if c.settler_target.is_none() {
        if let Some(info) = info {
            if info.wood >= u32::from(missing[1]) && info.stone >= u32::from(missing[2]) {
                if let Some(plan) = plan_withdraw(world, pathfinder, Some(info), index, missing) {
                    return Some(plan);
                }
            }
        }
    }
    if wood < cost_wood {
        plan_chop(world, pathfinder, index, cost_wood).or_else(|| plan_mine(world, pathfinder, index, cost_stone))
    } else {
        plan_mine(world, pathfinder, index, cost_stone).or_else(|| plan_chop(world, pathfinder, index, cost_wood))
    }
}

pub(crate) fn farm_flow(world: &mut World, pathfinder: &mut Pathfinder, info: Option<&SettlementInfo>, index: usize) -> Option<Plan> {
    plan_harvest(world, pathfinder, index)
        .or_else(|| plan_plant(world, pathfinder, index))
        .or_else(|| plan_till(world, pathfinder, info, index))
}

fn plan_work(world: &mut World, pathfinder: &mut Pathfinder, info: Option<&SettlementInfo>, index: usize, bias: &CitizenBias) -> Option<Plan> {
    let occupation = world.citizens[index].occupation;
    let roll = daily_hash(world, ROLE_ROLL, u64::from(world.citizens[index].id));
    match occupation {
        Occupation::Child => {
            if world.citizens[index].inventory.food < 3 {
                plan_forage(world, pathfinder, index, 4)
            } else if roll < 0.5 {
                plan_socialise(world, pathfinder, index, None)
            } else {
                plan_wander(world, pathfinder, index)
            }
        }
        Occupation::Elder => {
            if roll < 0.3 + 0.4 * world.citizens[index].weights.teach_vs_work {
                plan_teach(world, pathfinder, index, None, None).or_else(|| plan_forage(world, pathfinder, index, 8))
            } else {
                plan_forage(world, pathfinder, index, 8)
            }
        }
        Occupation::Scholar => {
            if roll < 0.9 - 0.3 * world.citizens[index].weights.teach_vs_work {
                plan_research(world, index)
            } else {
                plan_teach(world, pathfinder, index, None, Some(SkillKind::Research)).or_else(|| plan_research(world, index))
            }
        }
        Occupation::Leader => {
            if roll < 0.35 {
                plan_socialise(world, pathfinder, index, None)
            } else if roll < 0.6 {
                plan_research(world, index)
            } else {
                gatherer_flow(world, pathfinder, info, index, bias)
            }
        }
        Occupation::Farmer => {
            farm_flow(world, pathfinder, info, index).or_else(|| gatherer_flow(world, pathfinder, info, index, bias))
        }
        Occupation::Woodcutter => {
            if bias.build && world.citizens[index].home.is_none() {
                builder_flow(world, pathfinder, info, index, bias, true)
            } else {
                woodcutter_flow(world, pathfinder, info, index)
            }
        }
        Occupation::Miner => miner_flow(world, pathfinder, info, index),
        Occupation::Translator => {
            if roll < 0.4 {
                plan_socialise(world, pathfinder, index, None).or_else(|| gatherer_flow(world, pathfinder, info, index, bias))
            } else {
                gatherer_flow(world, pathfinder, info, index, bias)
            }
        }
        Occupation::Priest | Occupation::Bard => {
            if roll < 0.45 {
                plan_socialise(world, pathfinder, index, None).or_else(|| gatherer_flow(world, pathfinder, info, index, bias))
            } else if roll < 0.6 {
                plan_teach(world, pathfinder, index, None, None).or_else(|| gatherer_flow(world, pathfinder, info, index, bias))
            } else {
                gatherer_flow(world, pathfinder, info, index, bias)
            }
        }
        Occupation::Merchant => {
            if roll < 0.3 {
                plan_socialise(world, pathfinder, index, None).or_else(|| gatherer_flow(world, pathfinder, info, index, bias))
            } else {
                gatherer_flow(world, pathfinder, info, index, bias)
            }
        }
        Occupation::Herder => herd_flow(world, pathfinder, info, index, bias),
        Occupation::Builder => builder_flow(world, pathfinder, info, index, bias, false),
        Occupation::Gatherer => {
            if world.citizens[index].home.is_none() && info.is_none() {
                builder_flow(world, pathfinder, info, index, bias, true)
            } else {
                gatherer_flow(world, pathfinder, info, index, bias)
            }
        }
    }
}

use crate::cosmos::EnergySource;
use std::collections::BTreeMap;

use crate::agent::{Item, gift_allowance};
use crate::citizen::{FOOD_CAP, Goal, MemoryKind, Occupation, STONE_CAP, SkillKind, WOOD_CAP, chebyshev};
use crate::decide::{MEETING_WAIT, SEARCH_NEAR, keep_food, mineable, resting_through_night, warm_enough};
use crate::directive;
use crate::events::EventKind;
use crate::settlement::{BuildingKind, Rule};
use crate::shocks;
use crate::tech::{self, Activity, Tech};
use crate::terrain::{RIPE, TileKind};
use crate::world::World;

pub(crate) fn run(world: &mut World) {
    let mut working: BTreeMap<usize, usize> = BTreeMap::new();
    for index in 0..world.citizens.len() {
        if !world.citizens[index].alive {
            continue;
        }
        if let Some(step) = world.citizens[index].path.pop() {
            move_step(world, index, step);
            continue;
        }
        match world.citizens[index].goal {
            Goal::Idle => {}
            Goal::Wander | Goal::MoveTo | Goal::Explore => finish(world, index),
            Goal::Migrate => arrive(world, index),
            Goal::GoHome => arrive_home(world, index),
            Goal::Gather => gather(world, index, &mut working),
            Goal::Eat => eat(world, index),
            Goal::Rest => rest(world, index),
            Goal::Chop => chop(world, index, &mut working),
            Goal::Mine => mine(world, index, &mut working),
            Goal::Till => till(world, index),
            Goal::Plant => plant(world, index),
            Goal::Harvest => harvest(world, index),
            Goal::Build => build(world, index),
            Goal::Deposit => deposit(world, index),
            Goal::Withdraw => withdraw(world, index),
            Goal::Socialise | Goal::Teach | Goal::Give => interact(world, index),
            Goal::Research => research(world, index),
        }
    }
}

fn finish(world: &mut World, index: usize) {
    let citizen = &mut world.citizens[index];
    citizen.goal = Goal::Idle;
    citizen.target = None;
    citizen.target_citizen = None;
    citizen.path.clear();
    citizen.work = 0.0;
    citizen.work_ticks = 0;
    citizen.hailed_by = None;
}

fn move_step(world: &mut World, index: usize, step: (u16, u16)) {
    let position = world.citizens[index].position();
    let walkable = world.grid.walkable_for(i32::from(step.0), i32::from(step.1), world.can_sail(index));
    if walkable && world.grid.tile(step.0, step.1).kind == TileKind::Jungle && (world.tick + u64::from(world.citizens[index].id)).is_multiple_of(2) {
        world.citizens[index].path.push(step);
        tire(world, index);
        return;
    }
    if walkable && chebyshev(position, step) <= 1 {
        let direction = ((i32::from(step.0) - i32::from(position.0)) as i8, (i32::from(step.1) - i32::from(position.1)) as i8);
        world.movement.steps += 1;
        let last = world.citizens[index].last_step;
        if i32::from(last.0) * i32::from(direction.0) + i32::from(last.1) * i32::from(direction.1) < 0 {
            world.movement.reversals += 1;
        }
        let citizen = &mut world.citizens[index];
        citizen.last_step = direction;
        citizen.x = step.0;
        citizen.y = step.1;
        citizen.energy = (citizen.energy - 0.15).max(0.0);
    } else {
        finish(world, index);
    }
}

fn tire(world: &mut World, index: usize) {
    let citizen = &mut world.citizens[index];
    citizen.energy = (citizen.energy - 0.25).max(0.0);
}

fn work_points(world: &mut World, index: usize, activity: Activity) {
    tech::contribute(world, index, activity, tech::TUNING.work_amount);
}

fn work_multiplier(world: &World, index: usize) -> f32 {
    tech::work_multiplier(world.citizens[index].known)
}

fn note_worker(world: &mut World, index: usize, tile: usize, working: &mut BTreeMap<usize, usize>) {
    match working.get(&tile) {
        Some(&other) if other != index => rivalry(world, index, other),
        Some(_) => {}
        None => {
            working.insert(tile, index);
        }
    }
}

fn rivalry(world: &mut World, a: usize, b: usize) {
    let bias = directive::citizen_bias(world, a);
    if bias.peace || bias.festival {
        return;
    }
    let aggression = world.citizens[a].personality.aggression;
    let delta = -(1 + (aggression * 3.0) as i32);
    let id_a = world.citizens[a].id;
    let id_b = world.citizens[b].id;
    world.citizens[a].adjust_affinity(id_b, delta);
    world.citizens[b].adjust_affinity(id_a, delta);
    world.rivalries_today += 1;
    crate::rivalry::quarrel(world, id_a, id_b, if aggression > 0.6 { 2 } else { 1 });
    let (home_a, home_b) = (world.citizens[a].settlement, world.citizens[b].settlement);
    crate::diplomacy::patch_quarrel(world, home_a, home_b);
    if world.rng.chance(0.05) {
        let tick = world.tick;
        let other_name = world.citizens[b].name.clone();
        world.citizens[a].remember(tick, MemoryKind::Rivalry, format!("Quarrelled with {other_name} over the same patch"));
    }
}

fn arrive(world: &mut World, index: usize) {
    let tick = world.tick;
    let citizen = &mut world.citizens[index];
    citizen.remember(tick, MemoryKind::Arrived, format!("Arrived at ({}, {})", citizen.x, citizen.y));
    finish(world, index);
}

fn arrive_home(world: &mut World, index: usize) {
    let citizen = &world.citizens[index];
    if citizen.energy < 90.0 || world.is_cold_at(citizen.position()) || world.is_night() {
        let position = citizen.position();
        let citizen = &mut world.citizens[index];
        citizen.goal = Goal::Rest;
        citizen.target = Some(position);
        citizen.work_ticks = 0;
    } else {
        finish(world, index);
    }
}

fn current_tile(world: &World, index: usize) -> usize {
    let c = &world.citizens[index];
    world.grid.idx(c.x, c.y)
}

fn gather(world: &mut World, index: usize, working: &mut BTreeMap<usize, usize>) {
    let tile = current_tile(world, index);
    note_worker(world, index, tile, working);
    let multiplier = work_multiplier(world, index);
    let activity = if tech::coastal(world, index) { Activity::Coast } else { Activity::Gather };
    let citizen = &mut world.citizens[index];
    let child = if citizen.occupation == Occupation::Child { 0.5 } else { 1.0 };
    citizen.work += 0.8 * (1.0 + citizen.skills.get(SkillKind::Gathering) / 100.0) * multiplier * child;
    let mut taken = 0;
    while citizen.work >= 1.0 && world.grid.tiles[tile].food > 0 && citizen.inventory.food < FOOD_CAP {
        world.grid.tiles[tile].food -= 1;
        citizen.inventory.food += 1;
        citizen.work -= 1.0;
        taken += 1;
    }
    citizen.skills.grow(SkillKind::Gathering, 0.03);
    citizen.work_ticks += 1;
    let want = if citizen.want == 0 { 8 } else { citizen.want };
    let done = world.grid.tiles[tile].food == 0 || citizen.inventory.food >= want.min(FOOD_CAP) || citizen.work_ticks > 24;
    if taken > 0 {
        world.grid.tiles[tile].wear_out(taken);
    }
    tire(world, index);
    work_points(world, index, activity);
    if done {
        finish(world, index);
    }
}

fn eat(world: &mut World, index: usize) {
    let ration = world.citizens[index]
        .settlement
        .and_then(|sid| world.settlement(sid))
        .is_some_and(|s| s.rule == Some(Rule::Ration));
    let stop = if ration { 35.0 } else { 10.0 };
    let tick = world.tick;
    if world.citizens[index].inventory.food == 0 {
        finish(world, index);
        return;
    }
    let settlement = world.citizens[index].settlement;
    crate::cosmos::note(world, settlement, EnergySource::Food, 1);
    let citizen = &mut world.citizens[index];
    citizen.inventory.food -= 1;
    citizen.hunger = (citizen.hunger - 14.0).max(0.0);
    citizen.starving_noted = false;
    if citizen.hunger <= stop || citizen.inventory.food == 0 {
        citizen.remember(tick, MemoryKind::Ate, "Ate a meal".to_string());
        finish(world, index);
    }
}

fn rest(world: &mut World, index: usize) {
    let at_home = world.at_home(index);
    let night = world.is_night();
    let sleeping = resting_through_night(world, index);
    let citizen = &mut world.citizens[index];
    citizen.energy = (citizen.energy + if at_home { 5.0 } else { 3.0 }).min(100.0);
    if at_home {
        citizen.warmth = (citizen.warmth + 3.0).min(100.0);
    }
    citizen.work_ticks += 1;
    let rested = citizen.energy >= 98.0 || (citizen.energy >= 90.0 && !night);
    let warming = at_home && citizen.cold_alarm && !warm_enough(citizen.warmth);
    let done = rested && !sleeping && !warming;
    if done || citizen.hunger > 80.0 || citizen.work_ticks > 40 {
        finish(world, index);
    }
}

fn chop(world: &mut World, index: usize, working: &mut BTreeMap<usize, usize>) {
    let tile = current_tile(world, index);
    if !world.grid.tiles[tile].kind.has_wood() || world.grid.tiles[tile].wood == 0 {
        finish(world, index);
        return;
    }
    note_worker(world, index, tile, working);
    let multiplier = work_multiplier(world, index);
    let citizen = &mut world.citizens[index];
    citizen.work += 0.7 * (1.0 + citizen.skills.get(SkillKind::Woodcutting) / 100.0) * multiplier;
    let mut cut = 0u16;
    while citizen.work >= 1.0 && world.grid.tiles[tile].wood > 0 && citizen.inventory.wood < WOOD_CAP {
        world.grid.tiles[tile].wood -= 1;
        citizen.inventory.wood += 1;
        citizen.work -= 1.0;
        cut += 1;
    }
    if cut > 0 {
        world.grid.tiles[tile].wear_out(cut.div_ceil(2));
    }
    citizen.skills.grow(SkillKind::Woodcutting, 0.03);
    citizen.work_ticks += 1;
    let want = if citizen.want == 0 { 20 } else { citizen.want };
    let done = citizen.inventory.wood >= want.min(WOOD_CAP) || citizen.work_ticks > 40;
    if world.grid.tiles[tile].wood == 0 {
        world.grid.set_kind(tile, TileKind::Grass);
        let t = &mut world.grid.tiles[tile];
        t.food = t.food.min(3);
    }
    tire(world, index);
    work_points(world, index, Activity::Chop);
    if done || !world.grid.tiles[tile].kind.has_wood() {
        finish(world, index);
    }
}

fn mine(world: &mut World, index: usize, working: &mut BTreeMap<usize, usize>) {
    let tile = current_tile(world, index);
    if !mineable(world, tile) {
        finish(world, index);
        return;
    }
    note_worker(world, index, tile, working);
    let source = if world.grid.tiles[tile].kind == TileKind::Hills && world.grid.tiles[tile].stone > 0 {
        tile
    } else {
        let (x, y) = world.grid.xy(tile);
        let mut found = tile;
        for (dx, dy) in [(0i32, -1i32), (1, 0), (0, 1), (-1, 0)] {
            let nx = i32::from(x) + dx;
            let ny = i32::from(y) + dy;
            if world.grid.contains(nx, ny) {
                let idx = world.grid.idx(nx as u16, ny as u16);
                if world.grid.tiles[idx].kind == TileKind::Mountain && world.grid.tiles[idx].stone > 0 {
                    found = idx;
                    break;
                }
            }
        }
        found
    };
    let multiplier = work_multiplier(world, index);
    let citizen = &mut world.citizens[index];
    citizen.work += 0.5 * (1.0 + citizen.skills.get(SkillKind::Mining) / 100.0) * multiplier;
    while citizen.work >= 1.0 && world.grid.tiles[source].stone > 0 && citizen.inventory.stone < STONE_CAP {
        world.grid.tiles[source].stone -= 1;
        citizen.inventory.stone += 1;
        citizen.work -= 1.0;
    }
    citizen.skills.grow(SkillKind::Mining, 0.03);
    citizen.work_ticks += 1;
    let want = if citizen.want == 0 { 15 } else { citizen.want };
    let done = citizen.inventory.stone >= want.min(STONE_CAP) || citizen.work_ticks > 50;
    tire(world, index);
    work_points(world, index, Activity::Mine);
    if done || !mineable(world, tile) {
        finish(world, index);
    }
}

fn till(world: &mut World, index: usize) {
    let tile = current_tile(world, index);
    let kind = world.grid.tiles[tile].kind;
    if !matches!(kind, TileKind::Grass | TileKind::Sand) || world.building_at[tile] != 0 || !world.citizens[index].known.has(Tech::Agriculture) {
        finish(world, index);
        return;
    }
    let citizen = &mut world.citizens[index];
    citizen.work_ticks += 1;
    citizen.skills.grow(SkillKind::Farming, 0.05);
    let required = (8.0 - citizen.skills.get(SkillKind::Farming) / 25.0).max(3.0) as u16;
    tire(world, index);
    work_points(world, index, Activity::Farm);
    if world.citizens[index].work_ticks >= required {
        world.grid.set_kind(tile, TileKind::Farm);
        let t = &mut world.grid.tiles[tile];
        t.growth = 0;
        t.food = 0;
        let tick = world.tick;
        world.citizens[index].remember(tick, MemoryKind::Worked, "Tilled a new field".to_string());
        finish(world, index);
    }
}

fn plant(world: &mut World, index: usize) {
    let tile = current_tile(world, index);
    let t = world.grid.tiles[tile];
    let position = world.citizens[index].position();
    if t.kind != TileKind::Farm || t.growth != 0 || world.local_season_at(position.1) == crate::environment::LocalSeason::Winter {
        finish(world, index);
        return;
    }
    world.citizens[index].work_ticks += 1;
    world.citizens[index].skills.grow(SkillKind::Farming, 0.05);
    tire(world, index);
    work_points(world, index, Activity::Farm);
    if world.citizens[index].work_ticks >= 4 {
        world.grid.tiles[tile].growth = 1;
        finish(world, index);
    }
}

fn harvest(world: &mut World, index: usize) {
    let tile = current_tile(world, index);
    let t = world.grid.tiles[tile];
    if t.kind != TileKind::Farm || t.growth < RIPE {
        finish(world, index);
        return;
    }
    world.citizens[index].work_ticks += 1;
    tire(world, index);
    work_points(world, index, Activity::Farm);
    if world.citizens[index].work_ticks < 4 {
        return;
    }
    let scale = world.grid.tiles[tile].yield_scale();
    world.grid.tiles[tile].wear_out(4);
    let river = if world.grid.river(tile) { 1.4 } else { 1.0 };
    let climate = crate::cosmos::planet::crop_factor(world, world.grid.xy(tile).1);
    let citizen = &mut world.citizens[index];
    let crop = ((18.0 + citizen.skills.get(SkillKind::Farming) / 5.0) * scale * river * climate).round().max(2.0) as u16;
    let room = FOOD_CAP - citizen.inventory.food;
    let kept = crop.min(room);
    citizen.inventory.food += kept;
    citizen.skills.grow(SkillKind::Farming, 1.0);
    let tick = world.tick;
    citizen.remember(tick, MemoryKind::Gathered, format!("Harvested {crop} food"));
    let t = &mut world.grid.tiles[tile];
    t.growth = 0;
    t.food = t.food.saturating_add(crop - kept);
    let settlement = world.citizens[index].settlement;
    crate::cosmos::note(world, settlement, EnergySource::Farm, u64::from(crop));
    finish(world, index);
}

fn build(world: &mut World, index: usize) {
    let tile = current_tile(world, index);
    let position = world.grid.xy(tile);
    let (cost_wood, cost_stone) = world.house_cost(index);
    let citizen = &world.citizens[index];
    let valid = world.building_at[tile] == 0
        && world.grid.tiles[tile].kind.buildable()
        && citizen.inventory.wood >= cost_wood
        && citizen.inventory.stone >= cost_stone;
    if !valid {
        finish(world, index);
        return;
    }
    let mut speed = 1.0 + citizen.skills.get(SkillKind::Building) / 40.0;
    if citizen.known.has(Tech::Masonry) {
        speed *= 1.5;
    }
    if citizen.known.has(Tech::Engineering) {
        speed *= 1.5;
    }
    let citizen = &mut world.citizens[index];
    citizen.work += speed;
    citizen.skills.grow(SkillKind::Building, 0.05);
    tire(world, index);
    work_points(world, index, Activity::Build);
    if world.citizens[index].work < 24.0 {
        return;
    }
    let settlement = world.citizens[index].settlement.filter(|sid| {
        world.settlement(*sid).is_some_and(|s| chebyshev(s.center, position) <= 9)
    });
    let house = world.place_building(BuildingKind::House, position, settlement);
    let tick = world.tick;
    let citizen = &mut world.citizens[index];
    citizen.inventory.wood -= cost_wood;
    citizen.inventory.stone -= cost_stone;
    citizen.skills.grow(SkillKind::Building, 2.0);
    citizen.remember(tick, MemoryKind::Built, "Built a house".to_string());
    let builder_id = citizen.id;
    let name = citizen.name.clone();
    let mut residents = vec![builder_id];
    if citizen.home.is_none() {
        citizen.home = Some(house);
        if let Some(partner) = citizen.partner.and_then(|p| world.citizen_index(p)) {
            if world.citizens[partner].home.is_none() && world.citizens[partner].alive {
                world.citizens[partner].home = Some(house);
                residents.push(world.citizens[partner].id);
            }
        }
    }
    let text = match settlement.and_then(|sid| world.settlement(sid)) {
        Some(s) => format!("{} built a house in {}", name, s.name),
        None => format!("{} built a house", name),
    };
    world.log(EventKind::Built, text, residents, position);
    directive::on_house_built(world, world.citizens[index].settlement);
    finish(world, index);
}

fn store_of(world: &World, index: usize) -> Option<(usize, (u16, u16))> {
    let sid = world.citizens[index].settlement?;
    let settlement_index = world.settlement_index(sid)?;
    let store = world.building(world.settlements[settlement_index].storehouse)?;
    Some((settlement_index, (store.x, store.y)))
}

fn deposit(world: &mut World, index: usize) {
    let Some((settlement_index, store)) = store_of(world, index) else {
        finish(world, index);
        return;
    };
    if chebyshev(store, world.citizens[index].position()) > 1 {
        finish(world, index);
        return;
    }
    let bias = directive::citizen_bias(world, index);
    let rule = world.settlements[settlement_index].rule;
    let keep = keep_food(rule, bias.stockpile, world.citizens[index].weights.share_vs_hoard);
    let citizen = &mut world.citizens[index];
    let food = citizen.inventory.food.saturating_sub(keep);
    citizen.inventory.food -= food;
    let (wood, stone) = if citizen.occupation == Occupation::Builder {
        (0, 0)
    } else {
        (citizen.inventory.wood, citizen.inventory.stone)
    };
    citizen.inventory.wood -= wood;
    citizen.inventory.stone -= stone;
    let settlement = &mut world.settlements[settlement_index];
    settlement.food += u32::from(food);
    settlement.wood += u32::from(wood);
    settlement.stone += u32::from(stone);
    if food + wood + stone > 0 {
        tech::contribute(world, index, Activity::Store, tech::TUNING.work_amount * tech::TUNING.store_amount);
    }
    finish(world, index);
}

fn withdraw(world: &mut World, index: usize) {
    let Some((settlement_index, store)) = store_of(world, index) else {
        finish(world, index);
        return;
    };
    if chebyshev(store, world.citizens[index].position()) > 1 {
        finish(world, index);
        return;
    }
    let cargo = world.citizens[index].cargo;
    let settlement = &mut world.settlements[settlement_index];
    let food = u32::from(cargo[0]).min(settlement.food) as u16;
    let wood = u32::from(cargo[1]).min(settlement.wood) as u16;
    let stone = u32::from(cargo[2]).min(settlement.stone) as u16;
    settlement.food -= u32::from(food);
    settlement.wood -= u32::from(wood);
    settlement.stone -= u32::from(stone);
    let citizen = &mut world.citizens[index];
    let food_room = FOOD_CAP - citizen.inventory.food;
    let wood_room = WOOD_CAP - citizen.inventory.wood;
    let stone_room = STONE_CAP - citizen.inventory.stone;
    citizen.inventory.food += food.min(food_room);
    citizen.inventory.wood += wood.min(wood_room);
    citizen.inventory.stone += stone.min(stone_room);
    let settlement = &mut world.settlements[settlement_index];
    settlement.food += u32::from(food - food.min(food_room));
    settlement.wood += u32::from(wood - wood.min(wood_room));
    settlement.stone += u32::from(stone - stone.min(stone_room));
    if food + wood + stone > 0 {
        tech::contribute(world, index, Activity::Store, tech::TUNING.work_amount * tech::TUNING.store_amount);
    }
    let citizen = &mut world.citizens[index];
    if food > 0 && citizen.hunger > 30.0 {
        let position = citizen.position();
        citizen.goal = Goal::Eat;
        citizen.target = Some(position);
        citizen.work_ticks = 0;
    } else {
        finish(world, index);
    }
}

fn interact(world: &mut World, index: usize) {
    let Some(target_index) = world.citizens[index]
        .target_citizen
        .and_then(|id| world.citizen_index(id))
        .filter(|&t| t != index && world.citizens[t].alive)
    else {
        finish(world, index);
        return;
    };
    let my_id = world.citizens[index].id;
    if let Some(hailer) = world.citizens[index].hailed_by {
        let still_coming = world.citizen_index(hailer).is_some_and(|h| {
            let h = &world.citizens[h];
            h.alive && matches!(h.goal, Goal::Socialise | Goal::Teach) && h.target_citizen == Some(my_id)
        });
        world.citizens[index].work_ticks += 1;
        if !still_coming || world.citizens[index].work_ticks > MEETING_WAIT {
            finish(world, index);
        }
        return;
    }
    let me = world.citizens[index].position();
    let them = world.citizens[target_index].position();
    if chebyshev(me, them) > 1 {
        let target = &world.citizens[target_index];
        if target.hailed_by == Some(my_id) && !target.path.is_empty() {
            return;
        }
        if world.citizens[index].want == 0 {
            finish(world, index);
            return;
        }
        world.citizens[index].want -= 1;
        let mut pathfinder = std::mem::take(&mut world.pathfinder);
        pathfinder.can_sail = world.can_sail(index);
        let path = pathfinder.path_to(&world.grid, me, them, SEARCH_NEAR * 4);
        world.pathfinder = pathfinder;
        match path {
            Some(path) => world.citizens[index].path = path,
            None => finish(world, index),
        }
        return;
    }
    match world.citizens[index].goal {
        Goal::Socialise => talk(world, index, target_index),
        Goal::Teach => teach(world, index, target_index),
        _ => give(world, index, target_index),
    }
}

fn talk(world: &mut World, index: usize, target_index: usize) {
    let my_id = world.citizens[index].id;
    let their_id = world.citizens[target_index].id;
    let sociability = world.citizens[index].personality.sociability;
    let extra = i32::from(world.rng.chance(sociability));
    world.citizens[index].adjust_affinity(their_id, 1 + extra);
    world.citizens[target_index].adjust_affinity(my_id, 1 + extra);
    if world.citizens[index].occupation == Occupation::Leader {
        world.citizens[index].skills.grow(SkillKind::Leadership, 0.05);
    }
    let tending = world.citizens[target_index].health < 85.0 || world.citizens[target_index].infected(world.tick);
    if tending {
        tech::contribute(world, index, Activity::Tend, tech::TUNING.work_amount);
    }
    if world.citizens[index].known.has(Tech::Medicine) {
        let healing = world.citizens[index].skills.get(SkillKind::Medicine) / 40.0;
        let target = &mut world.citizens[target_index];
        if target.health < 90.0 {
            target.health = (target.health + healing).min(100.0);
            world.citizens[index].skills.grow(SkillKind::Medicine, 0.08);
        }
    }
    shocks::spread_by_talk(world, index, target_index);
    let settlement = world.citizens[index].settlement;
    directive::on_talk(world, settlement);
    world.citizens[index].work_ticks += 1;
    if world.citizens[index].work_ticks < 6 {
        return;
    }
    let tick = world.tick;
    let my_name = world.citizens[index].name.clone();
    let their_name = world.citizens[target_index].name.clone();
    world.citizens[index].remember(tick, MemoryKind::Talked, format!("Talked with {their_name}"));
    world.citizens[target_index].remember(tick, MemoryKind::Talked, format!("Talked with {my_name}"));
    let generosity = world.citizens[index].personality.generosity;
    let target_hungry = world.citizens[target_index].hunger > 50.0 && world.citizens[target_index].inventory.food == 0;
    if target_hungry && world.citizens[index].inventory.food > 4 && world.rng.chance(generosity) {
        world.citizens[index].inventory.food -= 3;
        world.citizens[target_index].inventory.food += 3;
        world.citizens[target_index].adjust_affinity(my_id, 5);
        world.citizens[target_index].remember(tick, MemoryKind::Gift, format!("{my_name} shared food"));
    }
    finish(world, index);
}

fn teach(world: &mut World, index: usize, target_index: usize) {
    let skill = world.citizens[index].teach_skill.unwrap_or_else(|| world.citizens[index].skills.best());
    let mine = world.citizens[index].skills.get(skill);
    let theirs = world.citizens[target_index].skills.get(skill);
    let mut rate = 0.15 + world.citizens[index].skills.get(SkillKind::Teaching) / 200.0;
    if world.citizens[index].known.has(Tech::Printing) {
        rate *= 2.0;
    }
    tech::contribute(world, index, Activity::Teach, tech::TUNING.work_amount);
    let cap = if world.citizens[index].is_agent() { mine - 10.0 } else { mine };
    if cap > theirs {
        world.citizens[target_index].skills.learn(skill, rate, cap);
    }
    world.citizens[index].skills.grow(SkillKind::Teaching, 0.05);
    let my_id = world.citizens[index].id;
    world.citizens[target_index].adjust_affinity(my_id, 1);
    world.citizens[index].work_ticks += 1;
    if world.citizens[index].work_ticks < 6 {
        return;
    }
    let tick = world.tick;
    let my_name = world.citizens[index].name.clone();
    let their_name = world.citizens[target_index].name.clone();
    let their_id = world.citizens[target_index].id;
    *world.citizens[index].taught.entry(their_id).or_insert(0) += 1;
    let teacher_pool = tech::pool_of(world, index);
    let student_pool = tech::pool_of(world, target_index);
    if teacher_pool != student_pool {
        let known = world.citizens[index].known;
        tech::spread(world, student_pool, known, tech::TUNING.teach_share, Some(skill));
    }
    world.citizens[index].remember(tick, MemoryKind::Taught, format!("Taught {} to {their_name}", skill.name()));
    world.citizens[target_index].remember(tick, MemoryKind::Learned, format!("Learned {} from {my_name}", skill.name()));
    finish(world, index);
}

fn give(world: &mut World, index: usize, target_index: usize) {
    let Some((item, amount)) = world.citizens[index].give else {
        finish(world, index);
        return;
    };
    let (have, room) = {
        let me = &world.citizens[index].inventory;
        let them = &world.citizens[target_index].inventory;
        match item {
            Item::Food => (me.food, FOOD_CAP - them.food),
            Item::Wood => (me.wood, WOOD_CAP - them.wood),
            Item::Stone => (me.stone, STONE_CAP - them.stone),
        }
    };
    let agent = world.citizens[index].is_agent();
    let allowance = if agent { gift_allowance(world, index) } else { u16::MAX };
    let moved = amount.min(have).min(room).min(allowance);
    if agent {
        world.citizens[index].agent_given = world.citizens[index].agent_given.saturating_add(moved);
    }
    if moved > 0 {
        match item {
            Item::Food => {
                world.citizens[index].inventory.food -= moved;
                world.citizens[target_index].inventory.food += moved;
            }
            Item::Wood => {
                world.citizens[index].inventory.wood -= moved;
                world.citizens[target_index].inventory.wood += moved;
            }
            Item::Stone => {
                world.citizens[index].inventory.stone -= moved;
                world.citizens[target_index].inventory.stone += moved;
            }
        }
        let tick = world.tick;
        let my_id = world.citizens[index].id;
        let my_name = world.citizens[index].name.clone();
        world.citizens[target_index].adjust_affinity(my_id, 5);
        world.citizens[target_index].remember(tick, MemoryKind::Gift, format!("{my_name} gave {moved} {}", item.name()));
    }
    world.citizens[index].give = None;
    finish(world, index);
}

fn research(world: &mut World, index: usize) {
    let machine = world.citizens[index].settlement.is_some_and(|sid| {
        crate::settlement::settlement_knows(world, sid, Tech::Computing)
            && world.buildings.iter().any(|b| b.kind == BuildingKind::Machine && b.settlement == Some(sid))
    });
    let scholar = world.citizens[index].occupation == Occupation::Scholar;
    let citizen = &mut world.citizens[index];
    let amount = tech::TUNING.research_gain * (1.0 + citizen.skills.get(SkillKind::Research) / 50.0);
    citizen.skills.grow(SkillKind::Research, 0.05);
    if machine {
        citizen.skills.grow(SkillKind::Building, 0.04);
        citizen.skills.grow(SkillKind::Teaching, 0.04);
    }
    let done = citizen.work_ticks <= 1;
    citizen.work_ticks = citizen.work_ticks.saturating_sub(1);
    tech::add_research(world, index, amount, scholar);
    tire(world, index);
    if done {
        finish(world, index);
    }
}

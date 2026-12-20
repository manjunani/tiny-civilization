use std::collections::BTreeMap;

use crate::citizen::{ADULT_AGE, ELDER_AGE, FOOD_CAP, Harm, MemoryKind, Occupation, PRACTICE_LIMIT, SKILL_KINDS, Sex, chebyshev};
use crate::directive;
use crate::events::{Drama, EventKind};
use crate::settlement::house_residents;
use crate::tech::{self, Tech};
use crate::world::{SpawnSpec, World};

pub(crate) fn run(world: &mut World) {
    if world.tick % 6 == 0 {
        feed_children(world);
    }
    if world.tick % 24 == 12 {
        pair_up(world);
        household_bonding(world);
    }
}

fn feed_children(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    for child in 0..world.citizens.len() {
        let c = &world.citizens[child];
        if !c.alive || c.is_adult(tpy) || c.hunger <= 50.0 || c.inventory.food > 0 {
            continue;
        }
        let position = c.position();
        let home = c.home;
        let parents = c.parents.clone();
        let feeder = (0..world.citizens.len()).find(|&other| {
            let o = &world.citizens[other];
            o.alive
                && other != child
                && o.is_adult(tpy)
                && o.inventory.food > 2
                && chebyshev(o.position(), position) <= 3
                && (parents.contains(&o.id) || (home.is_some() && o.home == home))
        });
        if let Some(feeder) = feeder {
            let amount = 3u16.min(world.citizens[feeder].inventory.food);
            world.citizens[feeder].inventory.food -= amount;
            let child_citizen = &mut world.citizens[child];
            child_citizen.inventory.food = (child_citizen.inventory.food + amount).min(FOOD_CAP);
        }
    }
}

fn pair_up(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let tick = world.tick;
    let eligible = |world: &World, i: usize| {
        let c = &world.citizens[i];
        c.alive && c.partner.is_none() && c.age_years(tpy) >= 16 && c.age_years(tpy) <= ELDER_AGE
    };
    let festive: Vec<u32> = world.settlements.iter().filter(|s| s.festival_until > tick).map(|s| s.id).collect();
    for a in 0..world.citizens.len() {
        if !eligible(world, a) || world.citizens[a].sex != Sex::Female {
            continue;
        }
        let a_id = world.citizens[a].id;
        let threshold = if world.citizens[a].settlement.is_some_and(|sid| festive.contains(&sid)) { 50 } else { 60 };
        let mut best: Option<(i32, usize)> = None;
        for b in 0..world.citizens.len() {
            if b == a || !eligible(world, b) || world.citizens[b].sex != Sex::Male {
                continue;
            }
            if !could_meet(world, a, b) || kin(world, a, b) {
                continue;
            }
            let b_id = world.citizens[b].id;
            let ab = i32::from(world.citizens[a].affinity(b_id));
            let ba = i32::from(world.citizens[b].affinity(a_id));
            let talent = world.citizens[b].skills.get(world.citizens[b].skills.best()) as i32 / 2;
            let kinship = if related(world, a, b) { KINSHIP_PENALTY } else { 0 };
            let score = ab + ba + talent - kinship;
            if ab > threshold && ba > threshold && best.is_none_or(|(s, _)| score > s) {
                best = Some((score, b));
            }
        }
        let Some((_, b)) = best else {
            continue;
        };
        let b_id = world.citizens[b].id;
        world.citizens[a].partner = Some(b_id);
        world.citizens[b].partner = Some(a_id);
        let a_name = world.citizens[a].name.clone();
        let b_name = world.citizens[b].name.clone();
        world.citizens[a].remember(tick, MemoryKind::Paired, format!("Became partners with {b_name}"));
        world.citizens[b].remember(tick, MemoryKind::Paired, format!("Became partners with {a_name}"));
        let residents = house_residents(world);
        let room = |home: Option<u32>| home.is_some_and(|h| residents.get(&h).copied().unwrap_or(0) < 4);
        if world.citizens[a].home.is_none() && room(world.citizens[b].home) {
            world.citizens[a].home = world.citizens[b].home;
        } else if world.citizens[b].home.is_none() && room(world.citizens[a].home) {
            world.citizens[b].home = world.citizens[a].home;
        }
        let position = world.citizens[a].position();
        world.log(EventKind::Pairing, format!("{a_name} and {b_name} became partners"), vec![a_id, b_id], position);
        crate::rivalry::on_pairing(world, a, b);
        let (pool_a, pool_b) = (tech::pool_of(world, a), tech::pool_of(world, b));
        if pool_a != pool_b {
            let (known_a, known_b) = (world.citizens[a].known, world.citizens[b].known);
            tech::spread(world, pool_a, known_b, tech::TUNING.marriage_share, None);
            tech::spread(world, pool_b, known_a, tech::TUNING.marriage_share, None);
        }
    }
}

const PAIRING_RANGE: i32 = 12;
const KINSHIP_PENALTY: i32 = 40;

fn related(world: &World, a: usize, b: usize) -> bool {
    let first = &world.citizens[a];
    let second = &world.citizens[b];
    first.lineage.iter().any(|ancestor| second.lineage.contains(ancestor))
}

fn could_meet(world: &World, a: usize, b: usize) -> bool {
    let first = &world.citizens[a];
    let second = &world.citizens[b];
    let same_settlement = first.settlement.is_some() && first.settlement == second.settlement;
    same_settlement
        || (chebyshev(first.position(), second.position()) <= PAIRING_RANGE
            && world.grid.same_landmass_for(first.position(), second.position(), world.can_sail(a)))
}

fn kin(world: &World, a: usize, b: usize) -> bool {
    let first = &world.citizens[a];
    let second = &world.citizens[b];
    first.lineage.contains(&second.id)
        || second.lineage.contains(&first.id)
        || first.parents.iter().any(|parent| second.parents.contains(parent))
}

fn household_bonding(world: &mut World) {
    let homes: Vec<(usize, u32, Option<u32>)> = world
        .citizens
        .iter()
        .enumerate()
        .filter(|(_, c)| c.alive && c.home.is_some())
        .map(|(i, c)| (i, c.id, c.home))
        .collect();
    for &(i, _, home) in &homes {
        for &(_, other, other_home) in &homes {
            if home == other_home {
                world.citizens[i].adjust_affinity(other, 1);
            }
        }
    }
}

pub(crate) fn soft_cap(world: &World) -> u32 {
    let area = u32::from(world.grid.width) * u32::from(world.grid.height);
    (area / 20).clamp(60, 360)
}

pub(crate) fn population_ceiling(world: &World) -> u32 {
    let cap = soft_cap(world);
    world.config.citizen_budget.map_or(cap, |budget| cap.min(u32::from(budget)))
}

const HOUSE_SLACK: u32 = 8;
const FOOD_ROOM_PER_HEAD: f32 = 4.0;
const BAND_RADIUS: i32 = 12;
const BAND_ROOM: f32 = 80.0;

#[derive(Clone, Copy, Default)]
struct Room {
    capacity: u32,
    occupied: u32,
    members: u32,
    food: u32,
}

impl Room {
    fn has_space(self) -> bool {
        self.capacity > self.occupied
    }

    fn food_per_head(self) -> f32 {
        self.food as f32 / self.members.max(1) as f32
    }

    fn factor(self, carried_per_head: f32) -> f32 {
        let space = (self.capacity + HOUSE_SLACK).saturating_sub(self.occupied) as f32 / (self.capacity + HOUSE_SLACK) as f32;
        let fed = ((self.food_per_head() + carried_per_head) / FOOD_ROOM_PER_HEAD).clamp(0.0, 1.0);
        space.clamp(0.0, 1.0) * fed
    }
}

fn settlement_rooms(world: &World) -> BTreeMap<u32, Room> {
    let mut rooms: BTreeMap<u32, Room> = world.settlements.iter().map(|s| (s.id, Room { food: s.food, ..Room::default() })).collect();
    for building in world.buildings.iter().filter(|b| b.kind == crate::settlement::BuildingKind::House) {
        if let Some(room) = building.settlement.and_then(|sid| rooms.get_mut(&sid)) {
            room.capacity += 4;
        }
    }
    for citizen in world.citizens.iter().filter(|c| c.alive) {
        if let Some(room) = citizen.settlement.and_then(|sid| rooms.get_mut(&sid)) {
            room.members += 1;
            room.occupied += 1 + u32::from(citizen.pregnant_until.is_some());
        }
    }
    rooms
}

fn band_factor(world: &World, index: usize) -> f32 {
    let here = world.citizens[index].position();
    let nearby = world
        .citizens
        .iter()
        .filter(|c| c.alive && c.settlement.is_none() && crate::citizen::chebyshev(c.position(), here) <= BAND_RADIUS)
        .count();
    (1.0 - nearby as f32 / BAND_ROOM).clamp(0.0, 1.0)
}

pub(crate) fn population(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let tick = world.tick;
    for index in 0..world.citizens.len() {
        let citizen = &mut world.citizens[index];
        if !citizen.alive {
            continue;
        }
        let before = citizen.age_years(tpy);
        citizen.age_ticks += 1;
        let after = citizen.age_years(tpy);
        if after != before && (after == ADULT_AGE || after == ELDER_AGE) {
            if after == ADULT_AGE && citizen.occupation == Occupation::Child {
                citizen.occupation = Occupation::Gatherer;
            }
            if after == ELDER_AGE && citizen.occupation != Occupation::Leader {
                citizen.occupation = Occupation::Elder;
            }
        }
    }
    if tick % 24 == 20 {
        hazards(world);
    }
    for index in 0..world.citizens.len() {
        if world.citizens[index].alive && world.citizens[index].health <= 0.0 {
            die(world, index);
        }
    }
    deliver_births(world);
    if tick % 24 == 18 {
        conceive(world);
    }
    if tick % 24 == 23 {
        compact(world);
    }
}

fn hazards(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let tick = world.tick;
    for index in 0..world.citizens.len() {
        if !world.citizens[index].alive {
            continue;
        }
        let sickness = if world.citizens[index].known.has(Tech::Medicine) { 0.001 } else { 0.003 };
        let age = world.citizens[index].age_years(tpy) as f32;
        if age >= 60.0 {
            let effective = (age - 58.0 - world.citizens[index].body.age_shift()).max(0.0);
            let chance = effective * effective * 0.0004;
            if world.rng.chance(chance) {
                let citizen = &mut world.citizens[index];
                citizen.health = 0.0;
                citizen.harm = Harm::OldAge;
                continue;
            }
        }
        if world.rng.chance(sickness * world.citizens[index].body.sickness()) {
            let damage = world.rng.between(20, 40) as f32;
            let citizen = &mut world.citizens[index];
            citizen.health -= damage;
            citizen.harm = Harm::Sickness;
            citizen.remember(tick, MemoryKind::Sick, "Fell ill".to_string());
        }
    }
}

pub(crate) fn die(world: &mut World, index: usize) {
    let tpy = world.config.ticks_per_year;
    let tick = world.tick;
    let heir = crate::houses::inherit(world, index).map(|heir| heir.id);
    let drama = death_drama(world, index);
    let writing = world.citizens[index].settlement.is_some_and(|sid| crate::settlement::settlement_knows(world, sid, Tech::Writing));
    let citizen = &mut world.citizens[index];
    citizen.alive = false;
    citizen.died_tick = Some(tick);
    citizen.path.clear();
    citizen.goal = crate::citizen::Goal::Idle;
    citizen.pregnant_until = None;
    let id = citizen.id;
    let name = citizen.name.clone();
    let age = citizen.age_years(tpy);
    let cause = citizen.harm.cause();
    let position = citizen.position();
    let food = citizen.inventory.food;
    citizen.inventory.food = 0;
    let partner = citizen.partner.take();
    let settlement = citizen.settlement;
    let skills = citizen.skills;
    let memories = citizen.memories.len() as u32;
    let harm = citizen.harm;
    let taught = std::mem::take(&mut citizen.taught);
    citizen.home = None;
    citizen.faction = None;
    world.deaths += 1;
    world.genealogy.died(id, tick, settlement);
    match harm {
        Harm::Starvation => world.counters.starvation_deaths += 1,
        Harm::Plague | Harm::Sickness | Harm::Fever => world.counters.sickness_deaths += 1,
        Harm::Raid | Harm::War => {
            world.counters.conflict_deaths += 1;
            world.counters.last_conflict_death = Some(tick);
        }
        _ => {}
    }
    let apprentice = taught.iter().any(|(student, sessions)| {
        *sessions >= 10 && world.citizen_index(*student).is_some_and(|s| world.citizens[s].alive)
    });
    let tile = world.grid.idx(position.0, position.1);
    world.grid.tiles[tile].food = world.grid.tiles[tile].food.saturating_add(food);
    if let Some(partner_index) = partner.and_then(|p| world.citizen_index(p)) {
        let partner = &mut world.citizens[partner_index];
        partner.partner = None;
        partner.remember(tick, MemoryKind::Bereaved, format!("Lost {name}"));
    }
    if let Some(sid) = settlement {
        if let Some(settlement_index) = world.settlement_index(sid) {
            let settlement = &mut world.settlements[settlement_index];
            if settlement.leader == Some(id) {
                settlement.leader = None;
            }
            settlement.deaths_recent += 1.0;
            if writing {
                settlement.records += memories + 1;
            } else if !apprentice {
                for kind in SKILL_KINDS {
                    if skills.get(kind) > PRACTICE_LIMIT {
                        let ceiling = &mut settlement.skill_ceiling[kind as usize];
                        *ceiling = (*ceiling - 10.0).max(PRACTICE_LIMIT);
                    }
                }
            }
        }
    }
    world.log_drama(EventKind::Death, format!("{name} died {cause} at {age}"), vec![id], position, drama);
    crate::memorial::on_death(world, index);
    crate::rivalry::inherit_feuds(world, id, heir);
    crate::saga::on_death(world, index);
}

fn death_drama(world: &World, index: usize) -> Drama {
    let tpy = world.config.ticks_per_year;
    let c = &world.citizens[index];
    let leader = world.settlements.iter().any(|s| s.leader == Some(c.id));
    let age = c.age_years(tpy);
    let (mut score, tag) = if leader {
        (65, "leader-death")
    } else if age < ADULT_AGE {
        (60, "child-death")
    } else if matches!(c.harm, Harm::Raid | Harm::Meteor | Harm::Flood | Harm::Fire | Harm::Quake | Harm::War) {
        (55, "violent-death")
    } else if c.harm == Harm::Starvation {
        (45, "hunger-death")
    } else if c.harm == Harm::OldAge {
        (25, "old-age")
    } else {
        (35, "death")
    };
    if !crate::rivalry::rivals_of(world, c.id).is_empty() {
        score += 10;
    }
    if c.house.is_some() && world.lore.houses.iter().any(|h| h.head == Some(c.id)) {
        score += 10;
    }
    Drama::new(score, tag)
}

fn deliver_births(world: &mut World) {
    let tick = world.tick;
    for index in 0..world.citizens.len() {
        let mother = &world.citizens[index];
        if !mother.alive || mother.pregnant_until.is_none_or(|due| due > tick) {
            continue;
        }
        let father = mother.pregnancy_father;
        world.citizens[index].pregnant_until = None;
        world.citizens[index].pregnancy_father = None;
        world.citizens[index].last_birth_tick = Some(tick);
        let mother_id = world.citizens[index].id;
        let mut parents = vec![mother_id];
        if let Some(f) = father {
            parents.push(f);
        }
        let position = world.citizens[index].position();
        let Some(child) = world.spawn_citizen(SpawnSpec { position, age_years: 0, parents: parents.clone(), agent: None }) else {
            continue;
        };
        let Some(child_index) = world.citizen_index(child) else {
            continue;
        };
        world.births += 1;
        let child_name = world.citizens[child_index].name.clone();
        let mother_name = world.citizens[index].name.clone();
        let father_name = father
            .and_then(|f| world.citizen_index(f))
            .map(|f| world.citizens[f].name.clone())
            .unwrap_or_else(|| "a lost partner".to_string());
        for parent in &parents {
            if let Some(p) = world.citizen_index(*parent) {
                world.citizens[p].remember(tick, MemoryKind::ChildBorn, format!("{child_name} was born"));
                world.citizens[p].adjust_affinity(child, 40);
                world.citizens[child_index].adjust_affinity(*parent, 40);
            }
        }
        let stranger = crate::houses::agent_child(world, child_index, &parents);
        let text = match stranger {
            Some(_) => format!("{child_name} was born to {mother_name} and {father_name}, a child of a stranger from beyond"),
            None => format!("{child_name} was born to {mother_name} and {father_name}"),
        };
        let mut ids = vec![child];
        ids.extend(parents);
        world.log(EventKind::Birth, text, ids, position);
    }
}

fn conceive(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let tick = world.tick;
    let population = world.citizens.iter().filter(|c| c.alive).count() as u32;
    let cap = population_ceiling(world);
    if population >= cap {
        return;
    }
    let crowding = 1.0 - population as f32 / cap as f32;
    let local_room = world.is_earth();
    let mut rooms = settlement_rooms(world);
    let mut residents = house_residents(world);
    for index in 0..world.citizens.len() {
        let c = &world.citizens[index];
        let age = c.age_years(tpy);
        if !c.alive || c.sex != Sex::Female || !(16..=45).contains(&age) || c.pregnant_until.is_some() || c.hunger >= 70.0 {
            continue;
        }
        if c.last_birth_tick.is_some_and(|last| last + u64::from(tpy / 2) > tick) {
            continue;
        }
        let Some(home) = c.home else {
            continue;
        };
        let crowded = residents.get(&home).copied().unwrap_or(0) >= 4;
        let room = c.settlement.and_then(|sid| rooms.get(&sid).copied());
        let settlement_room = room.is_some_and(Room::has_space);
        if crowded && !settlement_room {
            continue;
        }
        let Some(partner_index) = c.partner.and_then(|p| world.citizen_index(p)) else {
            continue;
        };
        let partner = &world.citizens[partner_index];
        if !partner.alive || partner.hunger >= 75.0 {
            continue;
        }
        let stored_per_head = room.map_or(0.0, Room::food_per_head);
        let carried = f32::from(c.inventory.food) + f32::from(partner.inventory.food);
        let household = carried + stored_per_head;
        if household < 6.0 {
            continue;
        }
        let grow = directive::citizen_bias(world, index).grow;
        let room_factor = match (local_room, room) {
            (false, _) => crowding,
            (true, Some(room)) => room.factor(carried / 2.0) * crowding,
            (true, None) => band_factor(world, index) * crowding,
        };
        let chance = 0.06 * room_factor * (if grow { 2.0 } else { 1.0 }) * c.body.fertility();
        let partner_id = partner.id;
        let settlement = c.settlement;
        if world.rng.chance(chance) {
            let citizen = &mut world.citizens[index];
            citizen.pregnant_until = Some(tick + u64::from(tpy) * 3 / 4);
            citizen.pregnancy_father = Some(partner_id);
            *residents.entry(home).or_insert(0) += 1;
            if let Some(room) = settlement.and_then(|sid| rooms.get_mut(&sid)) {
                room.occupied += 1;
            }
        }
    }
}

fn compact(world: &mut World) {
    let tick = world.tick;
    let mut removed: Vec<u32> = Vec::new();
    world.citizens.retain(|c| {
        let keep = c.alive || c.is_agent() || c.died_tick.is_some_and(|died| died + 48 > tick);
        if !keep {
            removed.push(c.id);
        }
        keep
    });
    let settlements: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    world.realm.commerce.named_roads.retain(|(a, b)| settlements.contains(a) && settlements.contains(b));
    if removed.is_empty() {
        return;
    }
    for citizen in world.citizens.iter_mut() {
        citizen.relationships.retain(|id, _| removed.binary_search(id).is_err());
    }
    world.story.notable.retain(|id, _| removed.binary_search(id).is_err());
    world.story.first_seen.retain(|id, _| removed.binary_search(id).is_err());
}

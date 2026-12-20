use std::collections::{BTreeMap, VecDeque};

use crate::houses::{Guild, House};
use crate::memorial::{Grave, Ruin, Stone};
use crate::prophecy::Prophecy;
use crate::rivalry::Rivalry;
use crate::wonders::Wonder;
use crate::world::World;

pub(crate) const LORE_HOUR: u64 = 13;

#[derive(Clone, Debug, Default)]
pub(crate) struct Lore {
    pub houses: Vec<House>,
    pub next_house_id: u32,
    pub guilds: Vec<Guild>,
    pub rivalries: BTreeMap<(u32, u32), Rivalry>,
    pub house_grudges: BTreeMap<(u32, u32), u64>,
    pub prophecies: VecDeque<Prophecy>,
    pub next_prophecy_id: u32,
    pub graves: VecDeque<Grave>,
    pub stones: VecDeque<Stone>,
    pub ruins: VecDeque<Ruin>,
    pub next_ruin_id: u32,
    pub wonders: Vec<Wonder>,
    pub next_wonder_id: u32,
    pub first_translator: Option<u32>,
}

pub(crate) fn roll(world: &World, salt: u64, a: u64, b: u64) -> f32 {
    crate::rng::hash_unit(world.config.seed ^ salt, a, b)
}

pub(crate) fn pick(world: &World, salt: u64, a: u64, b: u64, n: usize) -> usize {
    if n == 0 {
        return 0;
    }
    (crate::rng::hash3(world.config.seed ^ salt, a, b) % n as u64) as usize
}

pub(crate) fn day_of_year(world: &World) -> u64 {
    let tpy = u64::from(world.config.ticks_per_year).max(24);
    (world.tick % tpy) / 24
}

pub(crate) fn year_of(world: &World, tick: u64) -> u64 {
    tick / u64::from(world.config.ticks_per_year).max(1) + 1
}

pub(crate) fn days_per_year(world: &World) -> u64 {
    (u64::from(world.config.ticks_per_year) / 24).max(4)
}

pub(crate) fn update(world: &mut World) {
    if world.tick % 24 != LORE_HOUR {
        return;
    }
    let day = day_of_year(world);
    let per_year = days_per_year(world);
    crate::rivalry::daily(world);
    crate::houses::daily(world);
    crate::wonders::daily(world);
    crate::prophecy::daily(world);
    crate::memorial::daily(world);
    if day == per_year / 6 {
        crate::language::yearly(world);
    }
    if day == per_year / 3 {
        crate::houses::yearly(world);
    }
    if day == per_year / 3 + 1 {
        crate::wonders::yearly(world);
    }
    if day == per_year * 2 / 3 {
        crate::prophecy::yearly(world);
    }
    if day == per_year * 5 / 6 {
        crate::memorial::remembrance(world);
    }
}

pub(crate) fn scrub_name(world: &mut World, citizen: u32, name: &str, with: &str) {
    crate::houses::scrub_name(world, citizen, name, with);
    crate::memorial::scrub_name(world, citizen, name, with);
    crate::prophecy::scrub_name(world, citizen, name, with);
    crate::wonders::scrub_name(world, citizen, name, with);
    crate::realm::scrub_name(world, citizen, name, with);
}

pub(crate) fn forget(world: &mut World, citizen: u32) {
    crate::realm::forget(world, citizen);
    world.lore.rivalries.retain(|(a, b), _| *a != citizen && *b != citizen);
    for other in world.citizens.iter_mut() {
        if other.master == Some(citizen) {
            other.master = None;
        }
    }
    for guild in world.lore.guilds.iter_mut() {
        if guild.master == Some(citizen) {
            guild.master = None;
        }
    }
    for house in world.lore.houses.iter_mut() {
        if house.head == Some(citizen) {
            house.head = None;
        }
    }
}

pub(crate) fn on_abandoned(world: &mut World, settlement: &crate::settlement::Settlement) {
    let wonders = crate::wonders::ruin_all(world, settlement);
    crate::memorial::leave_ruin(world, settlement, wonders);
    for guild in world.lore.guilds.iter_mut() {
        if guild.settlement == settlement.id {
            guild.members = 0;
        }
    }
    world.lore.guilds.retain(|guild| guild.members > 0);
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use crate::citizen::Goal;
    use crate::culture::{FoodSource, source_of};
    use crate::memorial::{Grave, Stone};
    use crate::world::{Config, World};

    fn settled_world() -> World {
        let mut world = World::new(Config { seed: 42, ..Config::default() });
        while world.settlements.is_empty() && world.tick < 4 * 720 {
            world.step_n(24);
        }
        assert!(!world.settlements.is_empty(), "seed 42 founds a settlement within four years");
        world
    }

    #[test]
    fn members_never_forage_their_taboo_food() {
        let mut world = settled_world();
        for settlement in world.settlements.iter_mut() {
            settlement.culture.food_taboo = Some(FoodSource::Fruit);
        }
        for _ in 0..240 {
            world.step();
            for citizen in world.citizens.iter().filter(|c| c.alive && c.settlement.is_some() && !c.is_agent()) {
                if citizen.goal == Goal::Gather && !citizen.path.is_empty() {
                    let target = citizen.target.expect("a walking gatherer has a target");
                    let idx = world.grid.idx(target.0, target.1);
                    assert_ne!(source_of(&world.grid, idx), Some(FoodSource::Fruit), "{} walked to taboo fruit", citizen.name);
                }
            }
        }
    }

    #[test]
    fn an_heir_receives_goods_and_a_memory() {
        let mut world = settled_world();
        let parent = world.citizens.iter().position(|c| c.alive && c.is_adult(720)).unwrap();
        let parent_id = world.citizens[parent].id;
        let child = world.citizens.iter().position(|c| c.alive && c.id != parent_id && c.is_adult(720)).unwrap();
        world.citizens[child].parents = vec![parent_id];
        world.citizens[child].inventory.wood = 0;
        world.citizens[parent].inventory.wood = 12;
        world.citizens[parent].health = 0.0;
        crate::social::die(&mut world, parent);
        assert_eq!(world.citizens[child].inventory.wood, 12);
        assert!(world.citizens[child].memories.iter().any(|m| m.text.starts_with("Inherited")));
        assert!(world.lore.graves.iter().any(|g| g.citizen == parent_id));
    }

    #[test]
    fn a_departing_agent_leaves_no_name_in_the_lore() {
        let mut world = settled_world();
        let citizen = world.agent_join(9, "Wren", &BTreeMap::new()).unwrap();
        world.lore.graves.push_back(Grave { citizen, name: "Wren".to_string(), position: (1, 1), died: 0, settlement: None });
        world.lore.stones.push_back(Stone {
            citizen: 1,
            name: "Ka".to_string(),
            epithet: "sworn rival of Wren".to_string(),
            position: (1, 1),
            settlement: None,
            died: 0,
            agent: false,
            mentions: vec![citizen],
        });
        world.agent_leave(9);
        assert!(world.lore.graves.iter().all(|g| g.name != "Wren"));
        assert!(world.lore.stones.iter().all(|s| !s.epithet.contains("Wren")));
        assert!(world.lore.rivalries.keys().all(|(a, b)| *a != citizen && *b != citizen));
    }
}

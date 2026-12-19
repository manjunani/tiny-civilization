use crate::citizen::{Goal, Harm, MemoryKind, Occupation, SkillKind};
use crate::environment::Weather;
use crate::settlement::Rule;
use crate::shocks;
use crate::tech::Tech;
use crate::terrain::TileKind;
use crate::world::World;

const JUNGLE_PLAGUE: f32 = 1.3;
const JUNGLE_FEVER: f32 = 0.015;

pub(crate) fn update(world: &mut World) {

    let rationing: Vec<u32> = world
        .settlements
        .iter()
        .filter(|s| s.rule == Some(Rule::Ration))
        .map(|s| s.id)
        .collect();
    let tick = world.tick;
    let bite = shocks::winter_bite(world);
    let appetite = shocks::hunger_bite(world);
    let plague = shocks::plague_drain(world);
    for index in 0..world.citizens.len() {
        if !world.citizens[index].alive {
            continue;
        }
        let at_home = world.at_home(index);
        let position = world.citizens[index].position();
        let cold = world.is_cold_at(position);
        let weather = world.weather_at(position);
        let snow = weather == Weather::Snow;
        let storm = weather == Weather::Storm;
        let tropical = world.is_earth() && world.is_tropical_at(position.1);
        let jungle = world.grid.tile(position.0, position.1).kind == TileKind::Jungle;
        let (appetite, bite) = if tropical { (1.0, 1.0) } else { (appetite, bite) };
        let citizen = &mut world.citizens[index];
        let regen = if citizen.known.has(Tech::Medicine) { 0.1 } else { 0.03 };
        let hunger_rate = if citizen.occupation == Occupation::Child {
            0.6
        } else if citizen.settlement.is_some_and(|sid| rationing.contains(&sid)) {
            0.65
        } else {
            0.8
        };
        citizen.hunger = (citizen.hunger + hunger_rate * appetite * citizen.body.hunger_rate()).min(100.0);
        if citizen.goal != Goal::Rest {
            let drain = if storm { 0.5 } else { 0.3 };
            citizen.energy = (citizen.energy - drain).max(0.0);
        }
        if cold && !at_home {
            let loss = (if snow { 0.7 } else { 0.5 }) * bite * citizen.body.cold_loss();
            citizen.warmth = (citizen.warmth - loss).max(0.0);
        } else {
            citizen.warmth = (citizen.warmth + 1.5).min(100.0);
        }
        if citizen.hunger >= 100.0 {
            citizen.health -= 0.5;
            citizen.harm = Harm::Starvation;
            if !citizen.starving_noted {
                citizen.starving_noted = true;
                citizen.remember(tick, MemoryKind::Starving, "Starving".to_string());
            }
        } else if citizen.hunger > 85.0 {
            citizen.health -= 0.1;
            citizen.harm = Harm::Starvation;
        }
        if citizen.warmth < 20.0 {
            citizen.health -= 0.2;
            citizen.harm = Harm::Cold;
        }
        let sick = citizen.infected(tick);
        if sick && plague > 0.0 {
            citizen.health -= (if jungle { plague * JUNGLE_PLAGUE } else { plague }) * citizen.body.plague();
            citizen.harm = Harm::Plague;
        }
        if jungle {
            citizen.health -= JUNGLE_FEVER;
        }
        if citizen.hunger < 60.0 && citizen.warmth >= 20.0 && !sick {
            let bonus = citizen.skills.get(SkillKind::Medicine) / 2000.0;
            citizen.health += regen + bonus;
        }
        citizen.health = citizen.health.clamp(0.0, 100.0);
    }
}

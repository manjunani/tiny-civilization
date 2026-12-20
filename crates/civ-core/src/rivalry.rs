use serde::{Deserialize, Serialize};

use crate::citizen::{MemoryKind, SkillKind, chebyshev};
use crate::events::{Drama, EventKind};
use crate::lore::{roll, year_of};
use crate::world::World;

const NEMESIS_AT: i16 = 40;
const SCORE_CAP: i16 = 200;
const LEDGER_CAP: usize = 256;
const ACTION_SALT: u64 = 0x2E3E_0001;
const DUEL_SALT: u64 = 0x2E3E_0002;
const MEND_SALT: u64 = 0x2E3E_0003;
const ACTION_CHANCE: f32 = 0.025;
const DECAY_DAYS: u64 = 5;
const MEETING_RANGE: i32 = 12;
const FRAME_RIVALRIES: usize = 16;

#[derive(Clone, Debug)]
pub(crate) struct Rivalry {
    pub score: i16,
    pub nemesis: bool,
    pub since: u64,
    pub cause: String,
    pub last_quarrel: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RivalryView {
    pub a: u32,
    pub b: u32,
    pub score: i16,
    pub since_year: u64,
    pub cause: String,
}

fn key(a: u32, b: u32) -> (u32, u32) {
    (a.min(b), a.max(b))
}

pub(crate) fn rivals_of(world: &World, citizen: u32) -> Vec<u32> {
    world
        .lore
        .rivalries
        .iter()
        .filter(|(_, r)| r.nemesis)
        .filter_map(|((a, b), _)| if *a == citizen { Some(*b) } else if *b == citizen { Some(*a) } else { None })
        .collect()
}

pub(crate) fn nemeses(world: &World, a: u32, b: u32) -> bool {
    world.lore.rivalries.get(&key(a, b)).is_some_and(|r| r.nemesis)
}

pub(crate) fn views(world: &World) -> Vec<RivalryView> {
    let mut sworn: Vec<RivalryView> = world
        .lore
        .rivalries
        .iter()
        .filter(|(_, r)| r.nemesis)
        .map(|((a, b), r)| RivalryView { a: *a, b: *b, score: r.score, since_year: year_of(world, r.since), cause: r.cause.clone() })
        .collect();
    sworn.sort_by(|x, y| y.score.cmp(&x.score).then(x.a.cmp(&y.a)).then(x.b.cmp(&y.b)));
    sworn.truncate(FRAME_RIVALRIES);
    sworn
}

pub(crate) fn offend(world: &mut World, a: u32, b: u32, points: i16, cause: &str) {
    if a == b {
        return;
    }
    let (Some(ia), Some(ib)) = (world.citizen_index(a), world.citizen_index(b)) else {
        return;
    };
    if !world.citizens[ia].alive || !world.citizens[ib].alive {
        return;
    }
    let tick = world.tick;
    let entry = world
        .lore
        .rivalries
        .entry(key(a, b))
        .or_insert_with(|| Rivalry { score: 0, nemesis: false, since: tick, cause: cause.to_string(), last_quarrel: u64::MAX });
    entry.score = (entry.score + points).min(SCORE_CAP);
    if entry.nemesis || entry.score < NEMESIS_AT {
        trim(world);
        return;
    }
    entry.nemesis = true;
    entry.since = tick;
    entry.cause = cause.to_string();
    let (name_a, name_b) = (world.citizens[ia].name.clone(), world.citizens[ib].name.clone());
    world.citizens[ia].remember(tick, MemoryKind::Feud, format!("Swore never to forgive {name_b}"));
    world.citizens[ib].remember(tick, MemoryKind::Feud, format!("Swore never to forgive {name_a}"));
    let position = world.citizens[ia].position();
    let text = format!("{name_a} and {name_b} became sworn rivals over {cause}");
    world.log_drama(EventKind::NemesisSworn, text, vec![a, b], position, Drama::new(60, "feud"));
    trim(world);
}

pub(crate) fn quarrel(world: &mut World, a: u32, b: u32, points: i16) {
    let day = world.tick / 24;
    if world.lore.rivalries.get(&key(a, b)).is_some_and(|r| r.last_quarrel == day) {
        return;
    }
    offend(world, a, b, points, "the same patch of land");
    if let Some(r) = world.lore.rivalries.get_mut(&key(a, b)) {
        r.last_quarrel = day;
    }
}

fn trim(world: &mut World) {
    while world.lore.rivalries.len() > LEDGER_CAP {
        let weakest = world
            .lore
            .rivalries
            .iter()
            .filter(|(_, r)| !r.nemesis)
            .min_by_key(|(k, r)| (r.score, **k))
            .map(|(k, _)| *k)
            .or_else(|| world.lore.rivalries.iter().min_by_key(|(k, r)| (r.score, **k)).map(|(k, _)| *k));
        match weakest {
            Some(k) => {
                world.lore.rivalries.remove(&k);
            }
            None => break,
        }
    }
}

pub(crate) fn daily(world: &mut World) {
    let day = world.tick / 24;
    if day.is_multiple_of(DECAY_DAYS) {
        world.lore.rivalries.retain(|_, r| {
            if !r.nemesis {
                r.score -= 1;
            }
            r.score > 0
        });
    }
    let sworn: Vec<(u32, u32)> = world.lore.rivalries.iter().filter(|(_, r)| r.nemesis).map(|(k, _)| *k).collect();
    for (a, b) in sworn {
        let (Some(ia), Some(ib)) = (world.citizen_index(a), world.citizen_index(b)) else {
            continue;
        };
        if !world.citizens[ia].alive || !world.citizens[ib].alive {
            continue;
        }
        if chebyshev(world.citizens[ia].position(), world.citizens[ib].position()) > MEETING_RANGE {
            continue;
        }
        if roll(world, ACTION_SALT, u64::from(a) << 32 | u64::from(b), day) >= ACTION_CHANCE {
            continue;
        }
        let (bolder, other) =
            if world.citizens[ia].personality.aggression >= world.citizens[ib].personality.aggression { (ia, ib) } else { (ib, ia) };
        let hungry = world.citizens[bolder].inventory.food < 5 && world.citizens[other].inventory.food >= 6;
        if hungry && !world.citizens[bolder].is_agent() {
            rival_theft(world, bolder, other);
        } else {
            duel(world, bolder, other, day);
        }
    }
}

fn rival_theft(world: &mut World, thief: usize, victim: usize) {
    let tick = world.tick;
    world.citizens[victim].inventory.food -= 4;
    world.citizens[thief].inventory.food += 4;
    let (thief_id, victim_id) = (world.citizens[thief].id, world.citizens[victim].id);
    let (thief_name, victim_name) = (world.citizens[thief].name.clone(), world.citizens[victim].name.clone());
    world.citizens[victim].adjust_affinity(thief_id, -15);
    world.citizens[victim].remember(tick, MemoryKind::Stole, format!("My rival {thief_name} robbed me"));
    if let Some(r) = world.lore.rivalries.get_mut(&key(thief_id, victim_id)) {
        r.score = (r.score + 8).min(SCORE_CAP);
    }
    let position = world.citizens[victim].position();
    let text = format!("{thief_name} stole food from their rival {victim_name}");
    world.log_drama(EventKind::RivalTheft, text, vec![thief_id, victim_id], position, Drama::new(45, "theft"));
}

fn duel(world: &mut World, challenger: usize, other: usize, day: u64) {
    let tick = world.tick;
    let (a, b) = (world.citizens[challenger].id, world.citizens[other].id);
    let wit = |i: usize, salt: u64| {
        let c = &world.citizens[i];
        c.skills.get(SkillKind::Leadership) + c.personality.sociability * 40.0 + roll(world, DUEL_SALT, u64::from(c.id), day ^ salt) * 30.0
    };
    let (winner, loser) = if wit(challenger, 1) >= wit(other, 2) { (challenger, other) } else { (other, challenger) };
    world.citizens[winner].skills.grow(SkillKind::Leadership, 2.0);
    let (winner_name, loser_name) = (world.citizens[winner].name.clone(), world.citizens[loser].name.clone());
    world.citizens[winner].remember(tick, MemoryKind::Feud, format!("Out-talked {loser_name} before a crowd"));
    world.citizens[loser].remember(tick, MemoryKind::Feud, format!("Lost a duel of words to {winner_name}"));
    world.citizens[loser].grievance += 5.0;
    if let Some(r) = world.lore.rivalries.get_mut(&key(a, b)) {
        r.score = (r.score + 5).min(SCORE_CAP);
    }
    let challenger_name = world.citizens[challenger].name.clone();
    let other_name = world.citizens[other].name.clone();
    let place = world.citizens[challenger].settlement.and_then(|sid| world.settlement(sid)).map(|s| format!(" in {}", s.name)).unwrap_or_default();
    let position = world.citizens[challenger].position();
    let text = format!("{challenger_name} challenged {other_name} to a duel of words{place}; {winner_name} won the crowd");
    world.log_drama(EventKind::Duel, text, vec![a, b], position, Drama::new(50, "duel"));
}

pub(crate) fn festival(world: &mut World, settlement: u32) {
    let tick = world.tick;
    let pairs: Vec<(u32, u32)> = world
        .lore
        .rivalries
        .iter()
        .filter(|(_, r)| r.nemesis)
        .map(|(k, _)| *k)
        .filter(|(a, b)| {
            [*a, *b].iter().all(|id| world.citizen_index(*id).is_some_and(|i| world.citizens[i].alive && world.citizens[i].settlement == Some(settlement)))
        })
        .collect();
    let season_name = world.season.label().to_lowercase();
    for (a, b) in pairs {
        let (Some(ia), Some(ib)) = (world.citizen_index(a), world.citizen_index(b)) else {
            continue;
        };
        let generosity = (world.citizens[ia].personality.generosity + world.citizens[ib].personality.generosity) / 2.0;
        if roll(world, MEND_SALT, u64::from(a) << 32 | u64::from(b), tick) >= 0.2 + 0.3 * generosity {
            continue;
        }
        world.lore.rivalries.remove(&key(a, b));
        world.citizens[ia].adjust_affinity(b, 30);
        world.citizens[ib].adjust_affinity(a, 30);
        let (name_a, name_b) = (world.citizens[ia].name.clone(), world.citizens[ib].name.clone());
        world.citizens[ia].remember(tick, MemoryKind::Feud, format!("Made peace with {name_b} at the festival"));
        world.citizens[ib].remember(tick, MemoryKind::Feud, format!("Made peace with {name_a} at the festival"));
        let position = world.citizens[ia].position();
        let text = format!("At the {season_name} festival {name_a} and {name_b} laid down their feud");
        world.log_drama(EventKind::Reconciled, text, vec![a, b], position, Drama::new(55, "reconciliation"));
    }
}

pub(crate) fn on_new_leader(world: &mut World, settlement: u32, winner: u32, previous: Option<u32>, runner_up: Option<u32>) {
    let place = world.settlement(settlement).map(|s| s.name.clone()).unwrap_or_default();
    if let Some(runner_up) = runner_up.filter(|r| *r != winner) {
        offend(world, winner, runner_up, 8, &format!("the leadership of {place}"));
    }
    let Some(previous) = previous.filter(|p| *p != winner && nemeses(world, *p, winner)) else {
        return;
    };
    let (Some(iw), Some(ip)) = (world.citizen_index(winner), world.citizen_index(previous)) else {
        return;
    };
    let (winner_name, previous_name) = (world.citizens[iw].name.clone(), world.citizens[ip].name.clone());
    let position = world.citizens[iw].position();
    let text = format!("{winner_name} took the leadership of {place} from their rival {previous_name}");
    world.log_drama(EventKind::Duel, text, vec![winner, previous], position, Drama::new(65, "feud"));
}

pub(crate) fn on_pairing(world: &mut World, woman: usize, chosen: usize) {
    let tpy = world.config.ticks_per_year;
    let woman_id = world.citizens[woman].id;
    let chosen_id = world.citizens[chosen].id;
    let woman_name = world.citizens[woman].name.clone();
    let suitors: Vec<u32> = world
        .citizens
        .iter()
        .filter(|c| {
            c.alive
                && c.id != chosen_id
                && c.sex == world.citizens[chosen].sex
                && c.partner.is_none()
                && c.is_adult(tpy)
                && c.affinity(woman_id) > 45
                && chebyshev(c.position(), world.citizens[woman].position()) <= 12
        })
        .map(|c| c.id)
        .take(3)
        .collect();
    for suitor in suitors {
        offend(world, suitor, chosen_id, 12, &format!("{woman_name}'s hand"));
    }
}

pub(crate) fn inherit_feuds(world: &mut World, dead: u32, heir: Option<u32>) {
    let feuds: Vec<((u32, u32), Rivalry)> =
        world.lore.rivalries.iter().filter(|((a, b), _)| *a == dead || *b == dead).map(|(k, r)| (*k, r.clone())).collect();
    for ((a, b), rivalry) in feuds {
        world.lore.rivalries.remove(&(a, b));
        let survivor = if a == dead { b } else { a };
        let Some(heir) = heir.filter(|h| *h != survivor && rivalry.nemesis) else {
            continue;
        };
        let (Some(ih), Some(is), Some(id)) = (world.citizen_index(heir), world.citizen_index(survivor), world.citizen_index(dead)) else {
            continue;
        };
        if !world.citizens[is].alive || !world.citizens[ih].alive {
            continue;
        }
        let tick = world.tick;
        world.lore.rivalries.insert(
            key(heir, survivor),
            Rivalry { score: NEMESIS_AT, nemesis: true, since: tick, cause: "an inherited feud".to_string(), last_quarrel: u64::MAX },
        );
        let (heir_name, survivor_name, dead_name) =
            (world.citizens[ih].name.clone(), world.citizens[is].name.clone(), world.citizens[id].name.clone());
        world.citizens[ih].remember(tick, MemoryKind::Feud, format!("Took up {dead_name}'s feud with {survivor_name}"));
        let (house_h, house_s) = (world.citizens[ih].house, world.citizens[is].house);
        if let (Some(x), Some(y)) = (house_h, house_s)
            && x != y
        {
            world.lore.house_grudges.insert((x.min(y), x.max(y)), tick);
        }
        let position = world.citizens[ih].position();
        let text = format!("{heir_name} inherited {dead_name}'s feud with {survivor_name}");
        world.log_drama(EventKind::FeudInherited, text, vec![heir, survivor, dead], position, Drama::new(55, "feud"));
    }
}

pub(crate) fn grudge_memory(world: &World, house: Option<u32>) -> Option<String> {
    let house = house?;
    let other = world.lore.house_grudges.keys().find_map(|(a, b)| if *a == house { Some(*b) } else if *b == house { Some(*a) } else { None })?;
    let name = crate::houses::house_name(world, other)?;
    Some(format!("Was told never to trust {name}"))
}

use serde::{Deserialize, Serialize};

use crate::citizen::{ELDER_AGE, MemoryKind, Occupation, SkillKind};
use crate::events::{Drama, EventKind};
use crate::lore::{pick, roll, year_of};
use crate::settlement::{food_per_head, members_of, population_of};
use crate::tech::{TECH_ORDER, Tech};
use crate::world::World;

const SPEAK_SALT: u64 = 0x9A0F_0001;
const CHOICE_SALT: u64 = 0x9A0F_0002;
const SPEAK_CHANCE: f32 = 0.4;
const RESOLVED_KEPT: usize = 8;
const FAITH_STEP: i16 = 10;
const FAITH_LIMIT: i16 = 50;

#[derive(Clone, Debug)]
pub(crate) enum Omen {
    Famine { after_season: u64 },
    Teacher { tech: Tech },
    Growth { target: u32 },
    Fall { settlement: u32 },
    Wonder { wonder: u32 },
    HouseLeads { house: u32 },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum ProphecyStatus {
    Open,
    Kept,
    Broken,
}

#[derive(Clone, Debug)]
pub(crate) struct Prophecy {
    pub id: u32,
    pub settlement: u32,
    pub prophet: u32,
    pub prophet_name: String,
    pub text: String,
    pub made: u64,
    pub deadline: u64,
    pub omen: Omen,
    pub status: ProphecyStatus,
    pub resolved: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProphecyView {
    pub id: u32,
    pub settlement: u32,
    pub prophet: u32,
    pub prophet_name: String,
    pub text: String,
    pub made_year: u64,
    pub deadline_year: u64,
    pub status: ProphecyStatus,
}

pub(crate) fn views(world: &World) -> Vec<ProphecyView> {
    world
        .lore
        .prophecies
        .iter()
        .map(|p| ProphecyView {
            id: p.id,
            settlement: p.settlement,
            prophet: p.prophet,
            prophet_name: p.prophet_name.clone(),
            text: p.text.clone(),
            made_year: year_of(world, p.made),
            deadline_year: year_of(world, p.deadline),
            status: p.status,
        })
        .collect()
}

fn prophet_of(world: &World, settlement: u32) -> Option<usize> {
    let tpy = world.config.ticks_per_year;
    let members = members_of(world, settlement);
    let elder = members
        .iter()
        .copied()
        .filter(|&m| !world.citizens[m].is_agent() && world.citizens[m].age_years(tpy) >= ELDER_AGE - 5)
        .max_by_key(|&m| (world.citizens[m].age_ticks, std::cmp::Reverse(world.citizens[m].id)));
    elder.or_else(|| {
        members
            .iter()
            .copied()
            .filter(|&m| !world.citizens[m].is_agent() && world.citizens[m].occupation == Occupation::Scholar)
            .max_by(|&a, &b| {
                world.citizens[a].personality.curiosity.total_cmp(&world.citizens[b].personality.curiosity).then(world.citizens[b].id.cmp(&world.citizens[a].id))
            })
    })
}

fn candidates(world: &World, settlement: u32) -> Vec<(Omen, String, u64)> {
    let Some(s) = world.settlement(settlement) else {
        return Vec::new();
    };
    let tpy = u64::from(world.config.ticks_per_year);
    let year = year_of(world, world.tick);
    let mut out = Vec::new();
    if food_per_head(world, settlement) < 6.0 || s.low_food_days > 0 {
        let season = world.tick / world.season_len();
        out.push((
            Omen::Famine { after_season: season },
            format!("Hunger will come to {} before Year {} ends", s.name, year + 2),
            3 * tpy,
        ));
    }
    let wanted = TECH_ORDER.iter().copied().find(|tech| {
        !s.knowledge.known.has(*tech)
            && (*tech != Tech::Sailing || world.tech.sailing_enabled)
            && (world.settlements.iter().any(|o| o.knowledge.known.has(*tech)) || world.citizens.iter().any(|c| c.alive && c.known.has(*tech)))
    });
    if let Some(tech) = wanted {
        out.push((Omen::Teacher { tech }, format!("A stranger will teach {} the secret of {}", s.name, tech_word(tech)), 3 * tpy));
    }
    let population = population_of(world, settlement);
    if population >= 6 {
        let target = population * 5 / 4 + 1;
        out.push((Omen::Growth { target }, format!("{} will number {target} before Year {}", s.name, year + 4), 4 * tpy));
    }
    if let Some(enemy) = s.relations.iter().filter(|(_, v)| **v <= -20).min_by_key(|(id, v)| (**v, **id)).and_then(|(id, _)| world.settlement(*id)) {
        out.push((Omen::Fall { settlement: enemy.id }, format!("{} will fall and be forgotten", enemy.name), 5 * tpy));
    }
    if let Some(wonder) = world.lore.wonders.iter().find(|w| w.settlement == Some(settlement) && w.completed.is_none() && w.ruined.is_none()) {
        out.push((
            Omen::Wonder { wonder: wonder.id },
            format!("{} will be crowned before Year {}", crate::wonders::capitalised(&wonder.name), year + 3),
            3 * tpy,
        ));
    }
    let leader_house = s.leader.and_then(|l| world.citizen_index(l)).and_then(|i| world.citizens[i].house);
    if let Some(house) = world.lore.houses.iter().find(|h| h.members > 0 && h.settlement == Some(settlement) && Some(h.id) != leader_house) {
        out.push((Omen::HouseLeads { house: house.id }, format!("A child of {} will lead {}", house.name, s.name), 5 * tpy));
    }
    out
}

fn tech_word(tech: Tech) -> String {
    crate::text::humanize(&format!("{tech:?}")).to_lowercase()
}

pub(crate) fn yearly(world: &mut World) {
    let year = year_of(world, world.tick);
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        if world.lore.prophecies.iter().any(|p| p.settlement == id && p.status == ProphecyStatus::Open) {
            continue;
        }
        if population_of(world, id) < 6 || roll(world, SPEAK_SALT, u64::from(id), year) >= SPEAK_CHANCE {
            continue;
        }
        let Some(prophet) = prophet_of(world, id) else {
            continue;
        };
        let options = candidates(world, id);
        if options.is_empty() {
            continue;
        }
        let choice = pick(world, CHOICE_SALT, u64::from(id), year, options.len());
        let Some((omen, text, span)) = options.into_iter().nth(choice) else {
            continue;
        };
        speak(world, id, prophet, omen, text, span);
    }
}

fn speak(world: &mut World, settlement: u32, prophet: usize, omen: Omen, text: String, span: u64) {
    let tick = world.tick;
    let id = world.lore.next_prophecy_id + 1;
    world.lore.next_prophecy_id = id;
    let prophet_id = world.citizens[prophet].id;
    let prophet_name = world.citizens[prophet].name.clone();
    world.lore.prophecies.push_back(Prophecy {
        id,
        settlement,
        prophet: prophet_id,
        prophet_name: prophet_name.clone(),
        text: text.clone(),
        made: tick,
        deadline: tick + span,
        omen,
        status: ProphecyStatus::Open,
        resolved: None,
    });
    world.citizens[prophet].remember(tick, MemoryKind::Prophecy, format!("Foretold: {text}"));
    let position = world.citizens[prophet].position();
    let line = format!("{prophet_name} prophesied: \"{text}\"");
    let mut people = vec![prophet_id];
    people.extend(named_in(world, id));
    world.log_drama(EventKind::ProphecyMade, line, people, position, Drama::new(40, "prophecy"));
    trim(world);
}

fn named_in(world: &World, id: u32) -> Option<u32> {
    let prophecy = world.lore.prophecies.iter().find(|p| p.id == id)?;
    match prophecy.omen {
        Omen::Wonder { wonder } => world.lore.wonders.iter().find(|w| w.id == wonder).map(|w| w.patron),
        Omen::HouseLeads { house } => world.lore.houses.iter().find(|h| h.id == house).map(|h| h.founder),
        _ => None,
    }
}

fn trim(world: &mut World) {
    let resolved = world.lore.prophecies.iter().filter(|p| p.status != ProphecyStatus::Open).count();
    if resolved <= RESOLVED_KEPT {
        return;
    }
    if let Some(oldest) = world.lore.prophecies.iter().position(|p| p.status != ProphecyStatus::Open) {
        world.lore.prophecies.remove(oldest);
    }
}

fn fulfilled(world: &World, prophecy: &Prophecy) -> bool {
    let sid = prophecy.settlement;
    match &prophecy.omen {
        Omen::Famine { after_season } => world.settlement(sid).and_then(|s| s.famine_season).is_some_and(|season| season > *after_season),
        Omen::Teacher { tech } => world.settlement(sid).is_some_and(|s| s.knowledge.known.has(*tech)),
        Omen::Growth { target } => population_of(world, sid) >= *target,
        Omen::Fall { settlement } => world.settlement(*settlement).is_none(),
        Omen::Wonder { wonder } => world.lore.wonders.iter().any(|w| w.id == *wonder && w.completed.is_some()),
        Omen::HouseLeads { house } => world
            .settlement(sid)
            .and_then(|s| s.leader)
            .and_then(|l| world.citizen_index(l))
            .is_some_and(|i| world.citizens[i].house == Some(*house)),
    }
}

pub(crate) fn daily(world: &mut World) {
    let tick = world.tick;
    for index in 0..world.lore.prophecies.len() {
        if world.lore.prophecies[index].status != ProphecyStatus::Open {
            continue;
        }
        let kept = fulfilled(world, &world.lore.prophecies[index]);
        if kept {
            resolve(world, index, true);
        } else if tick >= world.lore.prophecies[index].deadline || world.settlement(world.lore.prophecies[index].settlement).is_none() {
            resolve(world, index, false);
        }
    }
    trim(world);
}

fn resolve(world: &mut World, index: usize, kept: bool) {
    let tick = world.tick;
    let prophecy = &mut world.lore.prophecies[index];
    prophecy.status = if kept { ProphecyStatus::Kept } else { ProphecyStatus::Broken };
    prophecy.resolved = Some(tick);
    let prophecy = prophecy.clone();
    if let Some(s) = world.settlement_index(prophecy.settlement) {
        let faith = world.settlements[s].faith + if kept { FAITH_STEP } else { -FAITH_STEP };
        world.settlements[s].faith = faith.clamp(-FAITH_LIMIT, FAITH_LIMIT);
    }
    let prophet = world.citizen_index(prophecy.prophet);
    let alive = prophet.is_some_and(|p| world.citizens[p].alive);
    let speaker = if alive { prophecy.prophet_name.clone() } else { format!("the late {}", prophecy.prophet_name) };
    let members = members_of(world, prophecy.settlement);
    let memory = if kept {
        format!("Saw {speaker}'s prophecy come true")
    } else {
        format!("Saw {speaker}'s prophecy fail")
    };
    for &member in &members {
        world.citizens[member].remember(tick, MemoryKind::Prophecy, memory.clone());
        if !kept && alive {
            world.citizens[member].adjust_affinity(prophecy.prophet, -5);
        }
    }
    if let Some(p) = prophet.filter(|_| kept && alive) {
        world.citizens[p].skills.grow(SkillKind::Leadership, 5.0);
    }
    let position = world
        .settlement(prophecy.settlement)
        .map(|s| s.center)
        .or_else(|| prophet.map(|p| world.citizens[p].position()))
        .unwrap_or((0, 0));
    let agent = matches!(prophecy.omen, Omen::Teacher { .. })
        .then(|| members.iter().copied().find(|&m| world.citizens[m].is_agent()))
        .flatten()
        .map(|m| world.citizens[m].name.clone());
    let text = match (kept, agent) {
        (true, Some(agent)) => format!("{speaker}'s prophecy came true, and the stranger was {agent}: \"{}\"", prophecy.text),
        (true, None) => format!("{speaker}'s prophecy came true: \"{}\"", prophecy.text),
        (false, _) => format!("{speaker}'s prophecy failed: \"{}\"", prophecy.text),
    };
    let (kind, drama) = if kept { (EventKind::ProphecyKept, 65) } else { (EventKind::ProphecyBroken, 45) };
    let mut people = vec![prophecy.prophet];
    people.extend(named_in(world, prophecy.id));
    world.log_drama(kind, text, people, position, Drama::new(drama, "prophecy"));
}

pub(crate) fn scrub_name(world: &mut World, citizen: u32, name: &str, with: &str) {
    for prophecy in world.lore.prophecies.iter_mut() {
        if prophecy.prophet == citizen {
            prophecy.prophet_name = with.to_string();
        }
        if let Some(text) = crate::text::scrub_word(&prophecy.text, name, with) {
            prophecy.text = text;
        }
    }
}

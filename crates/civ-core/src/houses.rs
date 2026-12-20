use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::citizen::{FOOD_CAP, MemoryKind, Occupation, STONE_CAP, SKILL_KINDS, SkillKind, WOOD_CAP};
use crate::chronicle;
use crate::events::{Drama, EventKind};
use crate::lore::year_of;
use crate::settlement::members_of;
use crate::world::World;

const HOUSE_CAP: usize = 48;
const FRAME_HOUSES: usize = 24;
const NEW_HOUSES_PER_YEAR: usize = 3;
const GUILD_CAP: usize = 32;
const GUILD_SIZE: usize = 5;
const GUILD_DISSOLVE: usize = 3;
const APPRENTICE_GAP: f32 = 20.0;
const APPRENTICE_AGE: u32 = 30;
const APPRENTICES_PER_MASTER: usize = 2;
const LESSON: f32 = 0.25;
const MASTER_MARGIN: f32 = 8.0;
const NOTED_MASTERY: f32 = 60.0;
const CRAFTS: [Occupation; 7] = [
    Occupation::Gatherer,
    Occupation::Farmer,
    Occupation::Woodcutter,
    Occupation::Miner,
    Occupation::Builder,
    Occupation::Scholar,
    Occupation::Translator,
];

#[derive(Clone, Debug)]
pub(crate) struct House {
    pub id: u32,
    pub name: String,
    pub founder: u32,
    pub head: Option<u32>,
    pub settlement: Option<u32>,
    pub founded: u64,
    pub members: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct HouseView {
    pub id: u32,
    pub name: String,
    pub founder: u32,
    pub head: Option<u32>,
    pub settlement: Option<u32>,
    pub members: u32,
    pub founded_year: u64,
    pub grudges: Vec<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum GuildNorm {
    TeachTheYoung,
    ShareTheSurplus,
    GuardTheCraft,
}

impl GuildNorm {
    fn label(self) -> &'static str {
        match self {
            GuildNorm::TeachTheYoung => "teach the young",
            GuildNorm::ShareTheSurplus => "share the surplus",
            GuildNorm::GuardTheCraft => "guard the craft",
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Guild {
    pub settlement: u32,
    pub craft: Occupation,
    pub master: Option<u32>,
    pub norm: GuildNorm,
    pub founded: u64,
    pub members: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct GuildView {
    pub name: String,
    pub craft: Occupation,
    pub master: Option<u32>,
    pub norm: GuildNorm,
    pub norm_text: String,
    pub members: u32,
    pub founded_year: u64,
}

pub(crate) fn craft_skill(occupation: Occupation) -> Option<SkillKind> {
    match occupation {
        Occupation::Gatherer => Some(SkillKind::Gathering),
        Occupation::Farmer => Some(SkillKind::Farming),
        Occupation::Woodcutter => Some(SkillKind::Woodcutting),
        Occupation::Miner => Some(SkillKind::Mining),
        Occupation::Builder => Some(SkillKind::Building),
        Occupation::Scholar => Some(SkillKind::Research),
        Occupation::Translator => Some(SkillKind::Trading),
        _ => None,
    }
}

fn craft_plural(occupation: Occupation) -> &'static str {
    match occupation {
        Occupation::Gatherer => "Gatherers'",
        Occupation::Farmer => "Farmers'",
        Occupation::Woodcutter => "Woodcutters'",
        Occupation::Miner => "Miners'",
        Occupation::Builder => "Builders'",
        Occupation::Scholar => "Scholars'",
        Occupation::Translator => "Translators'",
        _ => "Workers'",
    }
}

fn guild_name(world: &World, guild: &Guild) -> String {
    let place = world.settlement(guild.settlement).map(|s| s.name.clone()).unwrap_or_default();
    format!("the {} Guild of {place}", craft_plural(guild.craft))
}

pub(crate) fn house_name(world: &World, id: u32) -> Option<String> {
    world.lore.houses.iter().find(|h| h.id == id).map(|h| h.name.clone())
}

pub(crate) fn views(world: &World) -> Vec<HouseView> {
    world
        .lore
        .houses
        .iter()
        .filter(|h| h.members >= 2)
        .take(FRAME_HOUSES)
        .map(|h| HouseView {
            id: h.id,
            name: h.name.clone(),
            founder: h.founder,
            head: h.head,
            settlement: h.settlement,
            members: h.members,
            founded_year: year_of(world, h.founded),
            grudges: world
                .lore
                .house_grudges
                .keys()
                .filter_map(|(a, b)| if *a == h.id { Some(*b) } else if *b == h.id { Some(*a) } else { None })
                .take(8)
                .collect(),
        })
        .collect()
}

pub(crate) fn guild_views(world: &World, settlement: u32) -> Vec<GuildView> {
    world
        .lore
        .guilds
        .iter()
        .filter(|g| g.settlement == settlement)
        .map(|g| GuildView {
            name: guild_name(world, g),
            craft: g.craft,
            master: g.master,
            norm: g.norm,
            norm_text: g.norm.label().to_string(),
            members: g.members,
            founded_year: year_of(world, g.founded),
        })
        .collect()
}

fn guild_norm(world: &World, settlement: u32, craft: Occupation) -> Option<GuildNorm> {
    world.lore.guilds.iter().find(|g| g.settlement == settlement && g.craft == craft).map(|g| g.norm)
}

pub(crate) fn newborn_house(world: &World, parents: &[u32]) -> Option<u32> {
    let house_of = |id: &u32| world.citizen_index(*id).and_then(|i| world.citizens[i].house);
    parents.get(1).and_then(house_of).or_else(|| parents.first().and_then(house_of))
}

fn living_descendants(world: &World, ancestor: u32) -> Vec<usize> {
    (0..world.citizens.len())
        .filter(|&i| world.citizens[i].alive && (world.citizens[i].lineage.contains(&ancestor) || world.citizens[i].parents.contains(&ancestor)))
        .collect()
}

pub(crate) fn yearly(world: &mut World) {
    refresh_houses(world);
    found_houses(world);
    guilds(world);
}

fn refresh_houses(world: &mut World) {
    let mut counts: BTreeMap<u32, u32> = BTreeMap::new();
    for citizen in world.citizens.iter().filter(|c| c.alive) {
        if let Some(house) = citizen.house {
            *counts.entry(house).or_insert(0) += 1;
        }
    }
    let tick = world.tick;
    let tpy = u64::from(world.config.ticks_per_year);
    for house in world.lore.houses.iter_mut() {
        house.members = counts.get(&house.id).copied().unwrap_or(0);
    }
    let gone: Vec<u32> = world.lore.houses.iter().filter(|h| h.members == 0 && h.founded + tpy < tick).map(|h| h.id).collect();
    if gone.is_empty() {
        return;
    }
    world.lore.houses.retain(|h| !gone.contains(&h.id));
    world.lore.house_grudges.retain(|(a, b), _| !gone.contains(a) && !gone.contains(b));
    for citizen in world.citizens.iter_mut() {
        if citizen.house.is_some_and(|h| gone.contains(&h)) {
            citizen.house = None;
        }
    }
}

fn descendant_counts(world: &World) -> BTreeMap<u32, u32> {
    let mut counts: BTreeMap<u32, u32> = BTreeMap::new();
    for citizen in world.citizens.iter().filter(|c| c.alive) {
        let mut seen: Vec<u32> = Vec::with_capacity(8);
        for &ancestor in citizen.parents.iter().chain(citizen.lineage.iter()) {
            if !seen.contains(&ancestor) {
                seen.push(ancestor);
                *counts.entry(ancestor).or_insert(0) += 1;
            }
        }
    }
    counts
}

fn found_houses(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let leaders: Vec<u32> = world.settlements.iter().filter_map(|s| s.leader).collect();
    let counts = descendant_counts(world);
    let mut founded = 0;
    for index in 0..world.citizens.len() {
        if founded >= NEW_HOUSES_PER_YEAR || world.lore.houses.len() >= HOUSE_CAP {
            break;
        }
        let c = &world.citizens[index];
        if !c.alive || c.house.is_some() || !c.is_adult(tpy) || c.settlement.is_none() {
            continue;
        }
        let leading = leaders.contains(&c.id) && c.age_years(tpy) >= 30;
        if counts.get(&c.id).copied().unwrap_or(0) < 3 && !leading {
            continue;
        }
        let descendants = living_descendants(world, c.id);
        found_house(world, index, descendants);
        founded += 1;
    }
}

fn found_house(world: &mut World, founder: usize, descendants: Vec<usize>) {
    let id = world.lore.next_house_id + 1;
    world.lore.next_house_id = id;
    let tick = world.tick;
    let founder_id = world.citizens[founder].id;
    let stem = world.citizens[founder].name.split(' ').next().unwrap_or("").to_string();
    let name = format!("House {stem}");
    let settlement = world.citizens[founder].settlement;
    let partner = world.citizens[founder].partner.and_then(|p| world.citizen_index(p));
    let mut joined = vec![founder];
    joined.extend(descendants.into_iter().filter(|&d| world.citizens[d].house.is_none()));
    joined.extend(partner.filter(|&p| world.citizens[p].alive && world.citizens[p].house.is_none()));
    for &member in &joined {
        world.citizens[member].house = Some(id);
        world.citizens[member].remember(tick, MemoryKind::Family, format!("Counted among {name}"));
    }
    world.lore.houses.push(House {
        id,
        name: name.clone(),
        founder: founder_id,
        head: Some(founder_id),
        settlement,
        founded: tick,
        members: joined.len() as u32,
    });
    let place = settlement.and_then(|sid| world.settlement(sid)).map(|s| s.name.clone()).unwrap_or_default();
    let founder_name = world.citizens[founder].name.clone();
    let text = match joined.len() - 1 {
        0 => format!("{name} rose in {place} around {founder_name}"),
        kin => format!("{name} rose in {place}: {founder_name} and {}", crate::text::count(kin as u64, "relative", "relatives")),
    };
    let position = world.citizens[founder].position();
    world.log_drama(EventKind::HouseFounded, text.clone(), vec![founder_id], position, Drama::new(35, "house"));
    chronicle::record(world, format!("{name} founded"), text);
}

fn guilds(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let tick = world.tick;
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for sid in ids {
        let members = members_of(world, sid);
        for craft in CRAFTS {
            let workers: Vec<usize> = members.iter().copied().filter(|&m| world.citizens[m].occupation == craft && world.citizens[m].is_adult(tpy)).collect();
            let Some(skill) = craft_skill(craft) else {
                continue;
            };
            let best = workers.iter().copied().max_by(|&a, &b| {
                world.citizens[a].skills.get(skill).total_cmp(&world.citizens[b].skills.get(skill)).then(world.citizens[b].id.cmp(&world.citizens[a].id))
            });
            let existing = world.lore.guilds.iter().position(|g| g.settlement == sid && g.craft == craft);
            match existing {
                None if workers.len() >= GUILD_SIZE && world.lore.guilds.len() < GUILD_CAP => {
                    let Some(master) = best else {
                        continue;
                    };
                    let norm = norm_for(world, master);
                    let guild = Guild {
                        settlement: sid,
                        craft,
                        master: Some(world.citizens[master].id),
                        norm,
                        founded: tick,
                        members: workers.len() as u32,
                    };
                    let name = guild_name(world, &guild);
                    world.lore.guilds.push(guild);
                    let master_name = world.citizens[master].name.clone();
                    let master_id = world.citizens[master].id;
                    for &worker in &workers {
                        world.citizens[worker].remember(tick, MemoryKind::Guild, format!("Joined {name}"));
                    }
                    let text = format!(
                        "{} formed; {master_name} was chosen master and set its rule: {}",
                        crate::wonders::capitalised(&name),
                        norm.label()
                    );
                    let position = world.citizens[master].position();
                    world.log_drama(EventKind::GuildFounded, text, vec![master_id], position, Drama::new(30, "guild"));
                }
                None => {}
                Some(index) if workers.len() < GUILD_DISSOLVE => {
                    let name = guild_name(world, &world.lore.guilds[index]);
                    world.lore.guilds.remove(index);
                    let center = world.settlement(sid).map_or((0, 0), |s| s.center);
                    let text = format!("{} broke up for want of members", crate::wonders::capitalised(&name));
                    world.log_drama(EventKind::GuildMaster, text, Vec::new(), center, Drama::new(15, "guild"));
                }
                Some(index) => {
                    world.lore.guilds[index].members = workers.len() as u32;
                    let Some(master) = best else {
                        continue;
                    };
                    let master_id = world.citizens[master].id;
                    let incumbent = world.lore.guilds[index].master.and_then(|m| world.citizen_index(m)).filter(|&m| workers.contains(&m));
                    let keeps = incumbent.is_some_and(|m| world.citizens[m].skills.get(skill) + MASTER_MARGIN >= world.citizens[master].skills.get(skill));
                    if world.lore.guilds[index].master == Some(master_id) || keeps {
                        continue;
                    }
                    world.lore.guilds[index].master = Some(master_id);
                    let name = guild_name(world, &world.lore.guilds[index]);
                    let master_name = world.citizens[master].name.clone();
                    world.citizens[master].remember(tick, MemoryKind::Guild, format!("Became master of {name}"));
                    let text = format!("{master_name} became master of {name}");
                    let position = world.citizens[master].position();
                    world.log_drama(EventKind::GuildMaster, text, vec![master_id], position, Drama::new(20, "guild"));
                }
            }
        }
    }
}

fn norm_for(world: &World, master: usize) -> GuildNorm {
    let c = &world.citizens[master];
    if c.personality.generosity > 0.6 {
        GuildNorm::ShareTheSurplus
    } else if c.weights.teach_vs_work > 0.55 {
        GuildNorm::TeachTheYoung
    } else {
        GuildNorm::GuardTheCraft
    }
}

pub(crate) fn daily(world: &mut World) {
    note_peaks(world);
    guild_norms(world);
    apprenticeships(world);
}

fn note_peaks(world: &mut World) {
    let counts: Vec<u32> = world.settlements.iter().map(|s| crate::settlement::population_of(world, s.id)).collect();
    for (settlement, count) in world.settlements.iter_mut().zip(counts) {
        settlement.peak_population = settlement.peak_population.max(count);
    }
}

fn guild_norms(world: &mut World) {
    for g in 0..world.lore.guilds.len() {
        let (sid, craft, norm) = (world.lore.guilds[g].settlement, world.lore.guilds[g].craft, world.lore.guilds[g].norm);
        let Some(skill) = craft_skill(craft) else {
            continue;
        };
        let Some(index) = world.settlement_index(sid) else {
            continue;
        };
        for member in members_of(world, sid) {
            if world.citizens[member].occupation != craft {
                continue;
            }
            match norm {
                GuildNorm::GuardTheCraft => world.citizens[member].skills.grow(skill, 0.04),
                GuildNorm::ShareTheSurplus if world.citizens[member].inventory.food > 14 => {
                    world.citizens[member].inventory.food -= 2;
                    world.settlements[index].food += 2;
                }
                _ => {}
            }
        }
    }
}

fn apprenticeships(world: &mut World) {
    let tpy = world.config.ticks_per_year;
    let tick = world.tick;
    let mut taken: BTreeMap<u32, usize> = BTreeMap::new();
    for citizen in world.citizens.iter().filter(|c| c.alive) {
        if let Some(master) = citizen.master {
            *taken.entry(master).or_insert(0) += 1;
        }
    }
    for index in 0..world.citizens.len() {
        let c = &world.citizens[index];
        if !c.alive || c.is_agent() || !c.is_adult(tpy) {
            continue;
        }
        let Some(skill) = craft_skill(c.occupation) else {
            continue;
        };
        let Some(settlement) = c.settlement else {
            continue;
        };
        match c.master {
            Some(master) => lesson(world, index, master, skill, settlement),
            None if c.age_years(tpy) <= APPRENTICE_AGE => {
                let own = c.skills.get(skill);
                let occupation = c.occupation;
                let house = c.house;
                let candidate = members_of(world, settlement)
                    .into_iter()
                    .filter(|&m| {
                        let o = &world.citizens[m];
                        m != index
                            && o.occupation == occupation
                            && o.skills.get(skill) >= own + APPRENTICE_GAP
                            && taken.get(&o.id).copied().unwrap_or(0) < APPRENTICES_PER_MASTER
                    })
                    .max_by(|&a, &b| {
                        let score = |i: usize| world.citizens[i].skills.get(skill) + if house.is_some() && world.citizens[i].house == house { 10.0 } else { 0.0 };
                        score(a).total_cmp(&score(b)).then(world.citizens[b].id.cmp(&world.citizens[a].id))
                    });
                let Some(master) = candidate else {
                    continue;
                };
                let master_id = world.citizens[master].id;
                let master_name = world.citizens[master].name.clone();
                *taken.entry(master_id).or_insert(0) += 1;
                world.citizens[index].master = Some(master_id);
                world.citizens[index].remember(tick, MemoryKind::Learned, format!("Became {master_name}'s apprentice in {}", skill.name()));
            }
            None => {}
        }
    }
}

fn lesson(world: &mut World, index: usize, master: u32, skill: SkillKind, settlement: u32) {
    let Some(m) = world.citizen_index(master).filter(|&m| {
        let o = &world.citizens[m];
        o.alive && o.settlement == Some(settlement) && craft_skill(o.occupation) == Some(skill)
    }) else {
        world.citizens[index].master = None;
        return;
    };
    let norm = guild_norm(world, settlement, world.citizens[index].occupation);
    let gain = LESSON * if norm == Some(GuildNorm::TeachTheYoung) { 2.0 } else { 1.0 };
    let ceiling = world.citizens[m].skills.get(skill);
    world.citizens[index].skills.learn(skill, gain, ceiling + 1.0);
    world.citizens[m].skills.grow(SkillKind::Teaching, 0.02);
    if world.citizens[index].skills.get(skill) < ceiling {
        return;
    }
    let tick = world.tick;
    world.citizens[index].master = None;
    let student = world.citizens[index].id;
    let student_name = world.citizens[index].name.clone();
    let master_name = world.citizens[m].name.clone();
    world.citizens[index].remember(tick, MemoryKind::Learned, format!("Surpassed {master_name} at {}", skill.name()));
    world.citizens[m].remember(tick, MemoryKind::Taught, format!("{student_name} outgrew my teaching"));
    if ceiling >= NOTED_MASTERY {
        let text = format!("{student_name} surpassed their master {master_name} at {}", skill.name());
        let position = world.citizens[index].position();
        world.log_drama(EventKind::Surpassed, text, vec![student, master], position, Drama::new(35, "apprentice"));
    }
    if world.citizens[m].personality.aggression > 0.6 {
        crate::rivalry::offend(world, master, student, 12, "a student's pride");
    }
}

pub(crate) struct Heir {
    pub id: u32,
}

pub(crate) fn inherit(world: &mut World, dead: usize) -> Option<Heir> {
    let home = world.citizens[dead].home;
    let tpy = world.config.ticks_per_year;
    let tick = world.tick;
    let id = world.citizens[dead].id;
    let settlement = world.citizens[dead].settlement;
    let partner = world.citizens[dead].partner;
    let children: Vec<usize> = (0..world.citizens.len())
        .filter(|&i| world.citizens[i].alive && i != dead && world.citizens[i].parents.contains(&id))
        .collect();
    let named = crate::saga::named_heir(world, dead);
    let heir = named.or_else(|| children
        .iter()
        .copied()
        .filter(|&i| world.citizens[i].is_adult(tpy))
        .max_by_key(|&i| (world.citizens[i].settlement == settlement, world.citizens[i].age_ticks, std::cmp::Reverse(world.citizens[i].id)))
        .or_else(|| partner.and_then(|p| world.citizen_index(p)).filter(|&p| world.citizens[p].alive))
        .or_else(|| children.iter().copied().max_by_key(|&i| (world.citizens[i].age_ticks, std::cmp::Reverse(world.citizens[i].id)))))?;
    let name = world.citizens[dead].name.clone();
    let goods = world.citizens[dead].inventory;
    let skills = world.citizens[dead].skills;
    let heir_citizen = &mut world.citizens[heir];
    let food = goods.food.min(FOOD_CAP.saturating_sub(heir_citizen.inventory.food));
    heir_citizen.inventory.food += food;
    heir_citizen.inventory.wood += goods.wood.min(WOOD_CAP.saturating_sub(heir_citizen.inventory.wood));
    heir_citizen.inventory.stone += goods.stone.min(STONE_CAP.saturating_sub(heir_citizen.inventory.stone));
    let mut learned = 0.0;
    for kind in SKILL_KINDS {
        let gap = skills.get(kind) - heir_citizen.skills.get(kind);
        if gap >= 10.0 {
            heir_citizen.skills.learn(kind, gap * 0.1, skills.get(kind));
            learned += gap * 0.1;
        }
    }
    let housed = home.is_some() && heir_citizen.home.is_none() && world.building(home.unwrap_or(0)).is_some();
    let heir_citizen = &mut world.citizens[heir];
    if housed {
        heir_citizen.home = home;
    }
    world.citizens[dead].inventory.food -= food;
    world.citizens[dead].inventory.wood = 0;
    world.citizens[dead].inventory.stone = 0;
    let what = match (housed, learned >= 1.0) {
        (true, true) => "house and craft",
        (true, false) => "house",
        (false, true) => "tools and craft",
        (false, false) => "belongings",
    };
    world.citizens[heir].remember(tick, MemoryKind::Inherited, format!("Inherited {name}'s {what}"));
    let heir_id = world.citizens[heir].id;
    if named.is_some() {
        crate::saga::on_bequest(world, dead, heir);
    }
    pass_headship(world, id, heir_id);
    Some(Heir { id: heir_id })
}

fn pass_headship(world: &mut World, dead: u32, heir: u32) {
    let Some(h) = world.lore.houses.iter().position(|h| h.head == Some(dead)) else {
        return;
    };
    let house_id = world.lore.houses[h].id;
    let heir_in_house = world.citizen_index(heir).is_some_and(|i| world.citizens[i].house == Some(house_id));
    let next = if heir_in_house {
        Some(heir)
    } else {
        world
            .citizens
            .iter()
            .filter(|c| c.alive && c.id != dead && c.house == Some(house_id))
            .max_by_key(|c| (c.age_ticks, std::cmp::Reverse(c.id)))
            .map(|c| c.id)
    };
    world.lore.houses[h].head = next;
    let Some(next) = next.and_then(|n| world.citizen_index(n)) else {
        return;
    };
    let house = world.lore.houses[h].name.clone();
    let dead_name = world.citizen_index(dead).map(|i| world.citizens[i].name.clone()).unwrap_or_default();
    let name = world.citizens[next].name.clone();
    let next_id = world.citizens[next].id;
    let position = world.citizens[next].position();
    let founder = world.lore.houses[h].founder;
    let text = format!("{name} became head of {house} after {dead_name} died");
    world.log_drama(EventKind::HouseHeir, text, vec![next_id, dead, founder], position, Drama::new(30, "heir"));
}

pub(crate) fn agent_child(world: &mut World, child: usize, parents: &[u32]) -> Option<String> {
    let tick = world.tick;
    let agent = parents.iter().filter_map(|p| world.citizen_index(*p)).find(|&p| world.citizens[p].is_agent())?;
    let traits = world.citizens[agent].personality;
    let named = [
        ("warmth", traits.sociability),
        ("drive", traits.ambition),
        ("curiosity", traits.curiosity),
        ("fire", traits.aggression),
        ("open hand", traits.generosity),
    ];
    let (slot, (word, value)) = named
        .iter()
        .copied()
        .enumerate()
        .max_by(|a, b| a.1.1.total_cmp(&b.1.1).then(b.0.cmp(&a.0)))?;
    let own = &mut world.citizens[child].personality;
    let target = match slot {
        0 => &mut own.sociability,
        1 => &mut own.ambition,
        2 => &mut own.curiosity,
        3 => &mut own.aggression,
        _ => &mut own.generosity,
    };
    *target = target.max(value);
    let agent_name = world.citizens[agent].name.clone();
    world.citizens[child].remember(tick, MemoryKind::Family, format!("{agent_name} came from beyond the world; they say I have their {word}"));
    Some(agent_name)
}

pub(crate) fn scrub_name(world: &mut World, citizen: u32, name: &str, with: &str) {
    for house in world.lore.houses.iter_mut().filter(|h| h.founder == citizen) {
        if crate::text::scrub_word(&house.name, name, with).is_some() {
            house.name = "the House of a departed guest".to_string();
        }
    }
}

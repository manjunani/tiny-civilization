use serde::{Deserialize, Serialize};

use crate::citizen::{MemoryKind, chebyshev};
use crate::events::{Drama, EventKind};
use crate::lore::{pick, year_of};
use crate::settlement::{Settlement, members_of};
use crate::tech::Tech;
use crate::world::World;

const GRAVE_CAP: usize = 128;
const STONE_CAP: usize = 48;
const RUIN_CAP: usize = 24;
const FRAME_GRAVES: usize = 40;
const FRAME_STONES: usize = 24;
const FRAME_RUINS: usize = 16;
const FIND_RANGE: i32 = 3;
const RITE_SALT: u64 = 0x3E3E_0001;
const OLD_AGE: u32 = 75;

#[derive(Clone, Debug)]
pub(crate) struct Grave {
    pub citizen: u32,
    pub name: String,
    pub position: (u16, u16),
    pub died: u64,
    pub settlement: Option<u32>,
}

#[derive(Clone, Debug)]
pub(crate) struct Stone {
    pub citizen: u32,
    pub name: String,
    pub epithet: String,
    pub position: (u16, u16),
    pub settlement: Option<u32>,
    pub died: u64,
    pub agent: bool,
    pub mentions: Vec<u32>,
}

#[derive(Clone, Debug)]
pub(crate) struct Ruin {
    pub id: u32,
    pub name: String,
    pub position: (u16, u16),
    pub settlement: u32,
    pub founded: u64,
    pub fell: u64,
    pub peak: u32,
    pub wonders: Vec<String>,
    pub patrons: Vec<u32>,
    pub discovered_by: Vec<u32>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct GraveView {
    pub citizen: u32,
    pub name: String,
    pub x: u16,
    pub y: u16,
    pub died_year: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct StoneView {
    pub citizen: u32,
    pub name: String,
    pub epithet: String,
    pub x: u16,
    pub y: u16,
    pub settlement: Option<u32>,
    pub died_year: u64,
    pub agent: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RuinView {
    pub id: u32,
    pub name: String,
    pub x: u16,
    pub y: u16,
    pub founded_year: u64,
    pub fell_year: u64,
    pub peak_population: u32,
    pub wonders: Vec<String>,
    pub discovered: bool,
}

pub(crate) fn grave_views(world: &World) -> Vec<GraveView> {
    let skip = world.lore.graves.len().saturating_sub(FRAME_GRAVES);
    world
        .lore
        .graves
        .iter()
        .skip(skip)
        .map(|g| GraveView {
            citizen: g.citizen,
            name: g.name.clone(),
            x: g.position.0,
            y: g.position.1,
            died_year: year_of(world, g.died),
        })
        .collect()
}

pub(crate) fn stone_views(world: &World) -> Vec<StoneView> {
    let skip = world.lore.stones.len().saturating_sub(FRAME_STONES);
    world
        .lore
        .stones
        .iter()
        .skip(skip)
        .map(|s| StoneView {
            citizen: s.citizen,
            name: s.name.clone(),
            epithet: s.epithet.clone(),
            x: s.position.0,
            y: s.position.1,
            settlement: s.settlement,
            died_year: year_of(world, s.died),
            agent: s.agent,
        })
        .collect()
}

pub(crate) fn ruin_views(world: &World) -> Vec<RuinView> {
    let skip = world.lore.ruins.len().saturating_sub(FRAME_RUINS);
    world
        .lore
        .ruins
        .iter()
        .skip(skip)
        .map(|r| RuinView {
            id: r.id,
            name: r.name.clone(),
            x: r.position.0,
            y: r.position.1,
            founded_year: year_of(world, r.founded),
            fell_year: year_of(world, r.fell),
            peak_population: r.peak,
            wonders: r.wonders.clone(),
            discovered: !r.discovered_by.is_empty(),
        })
        .collect()
}

fn graveyard_spot(world: &World, settlement: &Settlement) -> (u16, u16) {
    let anchor = (settlement.center.0.saturating_add(4), settlement.center.1.saturating_add(3));
    let used = world.lore.graves.iter().filter(|g| g.settlement == Some(settlement.id)).count() as i32;
    let side = 7;
    for attempt in 0..side * side {
        let slot = (used + attempt) % (side * side);
        let x = i32::from(anchor.0) + slot % side - side / 2;
        let y = i32::from(anchor.1) + slot / side - side / 2;
        if world.grid.walkable(x, y) && world.building_at[world.grid.idx(x as u16, y as u16)] == 0 {
            return (x as u16, y as u16);
        }
    }
    world.nearest_walkable(anchor).unwrap_or(settlement.center)
}

fn epithet(world: &World, index: usize) -> Option<(String, Vec<u32>)> {
    let c = &world.citizens[index];
    if let Some(rival) = crate::rivalry::rivals_of(world, c.id).first().and_then(|r| world.citizen_index(*r))
        && title(world, index).is_none()
    {
        return Some((format!("sworn rival of {}", world.citizens[rival].name), vec![world.citizens[rival].id]));
    }
    title(world, index).map(|text| (text, Vec::new()))
}

fn title(world: &World, index: usize) -> Option<String> {
    let tpy = world.config.ticks_per_year;
    let c = &world.citizens[index];
    if c.is_agent() {
        return Some("who came from beyond the world".to_string());
    }
    let led = world
        .settlements
        .iter()
        .find(|s| s.recent_leaders.contains(&c.id) || s.leader == Some(c.id))
        .map(|s| s.name.clone())
        .or_else(|| c.memories.iter().find(|m| m.kind == MemoryKind::Led).map(|m| m.text.trim_start_matches("Chosen to lead ").to_string()));
    if let Some(place) = led {
        return Some(format!("who led {place}"));
    }
    if let Some(house) = world.lore.houses.iter().find(|h| h.founder == c.id) {
        return Some(format!("founder of {}", house.name));
    }
    if let Some(wonder) = world.lore.wonders.iter().find(|w| w.patron == c.id) {
        return Some(format!("who ordered {}", wonder.name));
    }
    if world.lore.guilds.iter().any(|g| g.master == Some(c.id)) {
        return Some("master of a guild".to_string());
    }
    if world.lore.first_translator == Some(c.id) {
        return Some("the first translator".to_string());
    }
    if !crate::rivalry::rivals_of(world, c.id).is_empty() {
        return None;
    }
    let age = c.age_years(tpy);
    (age >= OLD_AGE).then(|| format!("who lived to {age}"))
}

pub(crate) fn on_death(world: &mut World, index: usize) {
    let tick = world.tick;
    let c = &world.citizens[index];
    let (id, name, position, agent) = (c.id, c.name.clone(), c.position(), c.is_agent());
    let home = c.settlement.and_then(|sid| world.settlement(sid)).or_else(|| world.settlements.iter().find(|s| chebyshev(s.center, position) <= 12));
    let (spot, settlement) = match home {
        Some(s) => (graveyard_spot(world, s), Some(s.id)),
        None => (position, None),
    };
    world.lore.graves.push_back(Grave { citizen: id, name: name.clone(), position: spot, died: tick, settlement });
    while world.lore.graves.len() > GRAVE_CAP {
        world.lore.graves.pop_front();
    }
    let Some((epithet, mentions)) = epithet(world, index) else {
        return;
    };
    let mut people = vec![id];
    people.extend(mentions.iter().copied());
    world.lore.stones.push_back(Stone { citizen: id, name: name.clone(), epithet: epithet.clone(), position: spot, settlement, died: tick, agent, mentions });
    while world.lore.stones.len() > STONE_CAP {
        world.lore.stones.pop_front();
    }
    let text = match settlement.and_then(|sid| world.settlement(sid)) {
        Some(s) => format!("{} raised a stone for {name}, {epithet}", s.name),
        None => format!("A lonely stone was raised for {name}, {epithet}"),
    };
    world.log_drama(EventKind::MemorialRaised, text, people, spot, Drama::new(30, "memorial"));
}

pub(crate) fn ancestor_memory(world: &World, lineage: &[u32]) -> Option<String> {
    let stone = world.lore.stones.iter().rev().find(|s| lineage.contains(&s.citizen))?;
    Some(format!("Heard tales of {}, {}", stone.name, stone.epithet))
}

pub(crate) fn remembrance(world: &mut World) {
    let year = year_of(world, world.tick);
    let tick = world.tick;
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for sid in ids {
        let stones: Vec<usize> = (0..world.lore.stones.len()).filter(|&i| world.lore.stones[i].settlement == Some(sid)).collect();
        if stones.is_empty() || members_of(world, sid).len() < 3 {
            continue;
        }
        let stone = world.lore.stones[stones[pick(world, RITE_SALT, u64::from(sid), year, stones.len())]].clone();
        let place = world.settlement(sid).map(|s| s.name.clone()).unwrap_or_default();
        let descendants: Vec<usize> = (0..world.citizens.len())
            .filter(|&i| world.citizens[i].alive && (world.citizens[i].lineage.contains(&stone.citizen) || world.citizens[i].parents.contains(&stone.citizen)))
            .collect();
        for &descendant in &descendants {
            world.citizens[descendant].remember(tick, MemoryKind::Remembered, format!("Remembered {} at the stone", stone.name));
        }
        let kin = if descendants.is_empty() {
            String::new()
        } else {
            format!(" with {}", crate::text::count(descendants.len() as u64, "descendant", "descendants"))
        };
        let text = format!("{place} gathered{kin} at the stone of {}, {}", stone.name, stone.epithet);
        let mut people = vec![stone.citizen];
        people.extend(stone.mentions.iter().copied());
        world.log_drama(EventKind::Remembrance, text, people, stone.position, Drama::new(20, "remembrance"));
    }
}

pub(crate) fn leave_ruin(world: &mut World, settlement: &Settlement, wonders: Vec<(String, u32)>) {
    let (wonders, patrons): (Vec<String>, Vec<u32>) = wonders.into_iter().unzip();
    let id = world.lore.next_ruin_id + 1;
    world.lore.next_ruin_id = id;
    world.lore.ruins.push_back(Ruin {
        id,
        name: settlement.name.clone(),
        position: settlement.center,
        settlement: settlement.id,
        founded: settlement.founded,
        fell: world.tick,
        peak: settlement.peak_population,
        wonders,
        patrons,
        discovered_by: Vec::new(),
    });
    while world.lore.ruins.len() > RUIN_CAP {
        world.lore.ruins.pop_front();
    }
}

pub(crate) fn daily(world: &mut World) {
    let tick = world.tick;
    for r in 0..world.lore.ruins.len() {
        let ruin = &world.lore.ruins[r];
        let finder = world.citizens.iter().position(|c| {
            c.alive
                && chebyshev(c.position(), ruin.position) <= FIND_RANGE
                && c.settlement.is_some_and(|sid| sid != ruin.settlement && !ruin.discovered_by.contains(&sid))
        });
        let Some(finder) = finder else {
            continue;
        };
        let Some(sid) = world.citizens[finder].settlement else {
            continue;
        };
        world.lore.ruins[r].discovered_by.push(sid);
        let ruin = world.lore.ruins[r].clone();
        let first = ruin.discovered_by.len() == 1;
        let name = world.citizens[finder].name.clone();
        let finder_id = world.citizens[finder].id;
        let place = world.settlement(sid).map(|s| s.name.clone()).unwrap_or_default();
        world.citizens[finder].remember(tick, MemoryKind::Discovered, format!("Found the ruins of {}", ruin.name));
        if let Some(index) = world.settlement_index(sid).filter(|&i| world.settlements[i].knowledge.known.has(Tech::Writing)) {
            world.settlements[index].records += 3;
        }
        let relic = ruin.wonders.first().map(|w| format!(" and the broken stones of {w}")).unwrap_or_default();
        let text = format!(
            "{name} of {place} found the ruins of {}{relic}, abandoned in Year {}",
            ruin.name,
            year_of(world, ruin.fell)
        );
        let drama = if first { 55 } else { 35 };
        let mut people = vec![finder_id];
        people.extend(ruin.patrons.iter().take(1).copied());
        world.log_drama(EventKind::RuinsFound, text, people, ruin.position, Drama::new(drama, "ruins"));
    }
}

pub(crate) fn scrub_name(world: &mut World, citizen: u32, name: &str, with: &str) {
    for grave in world.lore.graves.iter_mut().filter(|g| g.citizen == citizen) {
        grave.name = with.to_string();
    }
    for stone in world.lore.stones.iter_mut() {
        if stone.citizen == citizen {
            stone.name = with.to_string();
        }
        if let Some(text) = crate::text::scrub_word(&stone.epithet, name, with) {
            stone.epithet = text;
        }
    }
    for ruin in world.lore.ruins.iter_mut() {
        for wonder in ruin.wonders.iter_mut() {
            if let Some(text) = crate::text::scrub_word(wonder, name, with) {
                *wonder = text;
            }
        }
    }
}

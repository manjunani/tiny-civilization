use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::citizen::{MemoryKind, Occupation, SkillKind};
use crate::events::{Drama, EventKind};
use crate::lore::{roll, year_of};
use crate::realm::{adults_of, place};
use crate::settlement::{members_of, settlement_knows};
use crate::tech::{TECH_ORDER, Tech};
use crate::terrain::{RIPE, TileKind};
use crate::world::World;

const CRAFT_SALT: u64 = 0xC4AF_0001;
const TERRACE_SALT: u64 = 0xC4AF_0002;
const HOLDER_CAP: usize = 6;
const TEACH_EVERY: u64 = 6;
const INVENT_EVERY: u64 = 5;
const LEARN_SKILL: f32 = 20.0;
const EPIC_CAP: usize = 4;
const IRRIGATION_BOOST: u16 = 150;
const BARDS_PER_SETTLEMENT: usize = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Craft {
    Irrigation,
    Terraces,
    Scribes,
    OralEpic,
    BronzeCasting,
    Ironworking,
}

const BRANCHES: [(Craft, Craft); 3] =
    [(Craft::Irrigation, Craft::Terraces), (Craft::Scribes, Craft::OralEpic), (Craft::BronzeCasting, Craft::Ironworking)];

impl Craft {
    pub fn label(self) -> &'static str {
        match self {
            Craft::Irrigation => "irrigation",
            Craft::Terraces => "terrace farming",
            Craft::Scribes => "the scribal art",
            Craft::OralEpic => "the oral epic",
            Craft::BronzeCasting => "bronze casting",
            Craft::Ironworking => "ironworking",
        }
    }

    fn keeper(self) -> &'static str {
        match self {
            Craft::Irrigation => "irrigator",
            Craft::Terraces => "terrace-builder",
            Craft::Scribes => "scribe",
            Craft::OralEpic => "bard",
            Craft::BronzeCasting => "bronze-caster",
            Craft::Ironworking => "smith",
        }
    }

    pub fn rival(self) -> Craft {
        match self {
            Craft::Irrigation => Craft::Terraces,
            Craft::Terraces => Craft::Irrigation,
            Craft::Scribes => Craft::OralEpic,
            Craft::OralEpic => Craft::Scribes,
            Craft::BronzeCasting => Craft::Ironworking,
            Craft::Ironworking => Craft::BronzeCasting,
        }
    }

    fn skill(self) -> SkillKind {
        match self {
            Craft::Irrigation | Craft::Terraces => SkillKind::Farming,
            Craft::Scribes => SkillKind::Research,
            Craft::OralEpic => SkillKind::Teaching,
            Craft::BronzeCasting | Craft::Ironworking => SkillKind::Mining,
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Hold {
    pub craft: Craft,
    pub since: u64,
    pub inventor: u32,
    pub inventor_name: String,
    pub holders: Vec<u32>,
    pub last_name: String,
}

#[derive(Clone, Debug)]
pub(crate) struct Epic {
    pub tech: Tech,
    pub bard: u32,
    pub bard_name: String,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Crafts {
    pub held: BTreeMap<u32, Vec<Hold>>,
    pub epics: BTreeMap<u32, Vec<Epic>>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CraftView {
    pub craft: Craft,
    pub barred: Craft,
    pub since_year: u64,
    pub inventor: u32,
    pub inventor_name: String,
    pub holders: Vec<u32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub epics: Vec<Tech>,
}

pub(crate) fn views(world: &World, settlement: u32) -> Vec<CraftView> {
    let epics: Vec<Tech> = world.realm.crafts.epics.get(&settlement).map(|e| e.iter().map(|epic| epic.tech).collect()).unwrap_or_default();
    world
        .realm
        .crafts
        .held
        .get(&settlement)
        .map(|holds| {
            holds
                .iter()
                .map(|h| CraftView {
                    craft: h.craft,
                    barred: h.craft.rival(),
                    since_year: year_of(world, h.since),
                    inventor: h.inventor,
                    inventor_name: h.inventor_name.clone(),
                    holders: h.holders.clone(),
                    epics: if h.craft == Craft::OralEpic { epics.clone() } else { Vec::new() },
                })
                .collect()
        })
        .unwrap_or_default()
}

pub(crate) fn holds(world: &World, settlement: u32, craft: Craft) -> bool {
    world.realm.crafts.held.get(&settlement).is_some_and(|h| h.iter().any(|hold| hold.craft == craft))
}

fn present_holders(world: &World, settlement: u32, hold: &Hold) -> Vec<usize> {
    hold.holders
        .iter()
        .filter_map(|id| world.citizen_index(*id))
        .filter(|&i| world.citizens[i].alive && world.citizens[i].settlement == Some(settlement))
        .collect()
}

pub(crate) fn held_by_epic(world: &World, settlement: u32, tech: Tech) -> bool {
    let sung = world.realm.crafts.epics.get(&settlement).is_some_and(|epics| epics.iter().any(|e| e.tech == tech));
    sung && world
        .realm
        .crafts
        .held
        .get(&settlement)
        .and_then(|holds| holds.iter().find(|h| h.craft == Craft::OralEpic))
        .is_some_and(|hold| !present_holders(world, settlement, hold).is_empty())
}

pub(crate) fn daily(world: &mut World) {
    let alive: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    world.realm.crafts.held.retain(|sid, _| alive.contains(sid));
    world.realm.crafts.epics.retain(|sid, _| alive.contains(sid));
    let day = world.tick / 24;
    for sid in alive {
        check_losses(world, sid);
        if day % TEACH_EVERY == 0 {
            teach(world, sid);
        }
        if day % INVENT_EVERY == sid as u64 % INVENT_EVERY {
            invent(world, sid);
        }
        apply_effects(world, sid);
    }
}

fn check_losses(world: &mut World, settlement: u32) {
    let Some(holds) = world.realm.crafts.held.get(&settlement).cloned() else {
        return;
    };
    let mut kept = Vec::new();
    for mut hold in holds {
        let present = present_holders(world, settlement, &hold);
        if let Some(&first) = present.first() {
            hold.last_name = world.citizens[first].name.clone();
            kept.push(hold);
            continue;
        }
        let last = hold.holders.iter().rev().find_map(|id| world.citizen_index(*id));
        let how = match last {
            Some(i) if world.citizens[i].alive => "went away",
            _ => "died",
        };
        let text = format!(
            "{} lost {}: its last {}, {}, {how} untaught",
            place(world, settlement),
            hold.craft.label(),
            hold.craft.keeper(),
            hold.last_name
        );
        if hold.craft == Craft::OralEpic {
            world.realm.crafts.epics.remove(&settlement);
        }
        let center = world.settlement(settlement).map_or((0, 0), |s| s.center);
        world.log_drama(EventKind::CraftLost, text, Vec::new(), center, Drama::new(55, "loss"));
    }
    world.realm.crafts.held.insert(settlement, kept);
}

fn teach(world: &mut World, settlement: u32) {
    let Some(holds) = world.realm.crafts.held.get(&settlement).cloned() else {
        return;
    };
    let tick = world.tick;
    for (slot, hold) in holds.iter().enumerate() {
        let present = present_holders(world, settlement, hold);
        if present.is_empty() || present.len() >= 4 || hold.holders.len() >= HOLDER_CAP {
            continue;
        }
        let skill = hold.craft.skill();
        let student = adults_of(world, settlement)
            .into_iter()
            .filter(|&m| !hold.holders.contains(&world.citizens[m].id) && world.citizens[m].skills.get(skill) >= LEARN_SKILL)
            .max_by(|&a, &b| world.citizens[a].skills.get(skill).total_cmp(&world.citizens[b].skills.get(skill)).then(world.citizens[b].id.cmp(&world.citizens[a].id)));
        let Some(student) = student else {
            continue;
        };
        let teacher = world.citizens[present[0]].name.clone();
        let id = world.citizens[student].id;
        world.citizens[student].remember(tick, MemoryKind::Craft, format!("Learned {} from {teacher}", hold.craft.label()));
        if let Some(stored) = world.realm.crafts.held.get_mut(&settlement).and_then(|h| h.get_mut(slot)) {
            stored.holders.push(id);
        }
    }
}

fn count_near(world: &World, center: (u16, u16), radius: i32, test: impl Fn(usize) -> bool) -> u32 {
    let grid = &world.grid;
    let mut total = 0;
    for dy in -radius..=radius {
        for dx in -radius..=radius {
            let x = i32::from(center.0) + dx;
            let y = i32::from(center.1) + dy;
            if grid.contains(x, y) && test(grid.idx(x as u16, y as u16)) {
                total += 1;
            }
        }
    }
    total
}

fn watered(world: &World, idx: usize) -> bool {
    let grid = &world.grid;
    if grid.river(idx) {
        return true;
    }
    let (x, y) = grid.xy(idx);
    [(0i32, -1i32), (1, 0), (0, 1), (-1, 0)].iter().any(|(dx, dy)| {
        let nx = i32::from(x) + dx;
        let ny = i32::from(y) + dy;
        grid.contains(nx, ny) && matches!(grid.tile(nx as u16, ny as u16).kind, TileKind::Water | TileKind::Shallows)
    })
}

fn choose(world: &World, settlement: u32, first: Craft) -> Option<Craft> {
    let s = world.settlement(settlement)?;
    let center = s.center;
    match first {
        Craft::Irrigation => {
            if !settlement_knows(world, settlement, Tech::Agriculture) {
                return None;
            }
            let river_farms = count_near(world, center, 8, |idx| world.grid.tiles[idx].kind == TileKind::Farm && watered(world, idx));
            if river_farms >= 2 {
                return Some(Craft::Irrigation);
            }
            let hills = count_near(world, center, 6, |idx| world.grid.tiles[idx].kind == TileKind::Hills);
            (hills >= 5).then_some(Craft::Terraces)
        }
        Craft::Scribes => {
            if !settlement_knows(world, settlement, Tech::Pottery) {
                return None;
            }
            if settlement_knows(world, settlement, Tech::Writing) {
                return Some(Craft::Scribes);
            }
            let storyteller = adults_of(world, settlement).iter().any(|&m| world.citizens[m].skills.get(SkillKind::Teaching) >= LEARN_SKILL);
            (storyteller && members_of(world, settlement).len() >= 8).then_some(Craft::OralEpic)
        }
        _ => {
            if !settlement_knows(world, settlement, Tech::Bronze) || members_of(world, settlement).len() < 12 {
                return None;
            }
            let ore = count_near(world, center, 8, |idx| world.grid.tiles[idx].kind == TileKind::Mountain);
            let iron = ore >= 3 && roll(world, CRAFT_SALT, u64::from(settlement), 3) < 0.7;
            Some(if iron { Craft::Ironworking } else { Craft::BronzeCasting })
        }
    }
}

fn invent(world: &mut World, settlement: u32) {
    for (first, second) in BRANCHES {
        if holds(world, settlement, first) || holds(world, settlement, second) {
            continue;
        }
        let Some(craft) = choose(world, settlement, first) else {
            continue;
        };
        let skill = craft.skill();
        let mut candidates = adults_of(world, settlement);
        candidates.sort_by(|&a, &b| world.citizens[b].skills.get(skill).total_cmp(&world.citizens[a].skills.get(skill)).then(world.citizens[a].id.cmp(&world.citizens[b].id)));
        let Some(&inventor) = candidates.first() else {
            continue;
        };
        let apprentices: Vec<usize> = candidates.iter().skip(1).take(2).copied().collect();
        let tick = world.tick;
        let inventor_name = world.citizens[inventor].name.clone();
        let mut holders = vec![world.citizens[inventor].id];
        holders.extend(apprentices.iter().map(|&a| world.citizens[a].id));
        world.citizens[inventor].remember(tick, MemoryKind::Craft, format!("Worked out {}", craft.label()));
        for &apprentice in &apprentices {
            world.citizens[apprentice].remember(tick, MemoryKind::Craft, format!("Learned {} from {inventor_name}", craft.label()));
        }
        world.realm.crafts.held.entry(settlement).or_default().push(Hold {
            craft,
            since: tick,
            inventor: holders[0],
            inventor_name: inventor_name.clone(),
            holders: holders.clone(),
            last_name: inventor_name.clone(),
        });
        let place_name = place(world, settlement);
        let names: Vec<String> = apprentices.iter().map(|&a| world.citizens[a].name.clone()).collect();
        let taught = match names.as_slice() {
            [] => String::new(),
            [one] => format!(", teaching {one}"),
            [one, two, ..] => format!(", teaching {one} and {two}"),
        };
        let text = format!(
            "{inventor_name} of {place_name} worked out {}{taught}; {place_name} turned its back on {}",
            craft.label(),
            craft.rival().label()
        );
        let position = world.citizens[inventor].position();
        world.log_drama(EventKind::CraftInvented, text, holders, position, Drama::new(45, "craft"));
    }
}

fn apply_effects(world: &mut World, settlement: u32) {
    let Some(center) = world.settlement(settlement).map(|s| s.center) else {
        return;
    };
    let day = world.tick / 24;
    if holds(world, settlement, Craft::Irrigation) {
        for dy in -8i32..=8 {
            for dx in -8i32..=8 {
                let x = i32::from(center.0) + dx;
                let y = i32::from(center.1) + dy;
                if !world.grid.contains(x, y) {
                    continue;
                }
                let idx = world.grid.idx(x as u16, y as u16);
                if world.grid.tiles[idx].kind == TileKind::Farm && watered(world, idx) {
                    let tile = &mut world.grid.tiles[idx];
                    if tile.growth > 0 && tile.growth < RIPE {
                        tile.growth = tile.growth.saturating_add(IRRIGATION_BOOST).min(RIPE);
                    }
                }
            }
        }
    }
    if holds(world, settlement, Craft::Terraces) {
        let seed = world.config.seed;
        for dy in -6i32..=6 {
            for dx in -6i32..=6 {
                let x = i32::from(center.0) + dx;
                let y = i32::from(center.1) + dy;
                if !world.grid.contains(x, y) {
                    continue;
                }
                let idx = world.grid.idx(x as u16, y as u16);
                let tile = &mut world.grid.tiles[idx];
                if tile.kind == TileKind::Hills && tile.food < 4 && crate::rng::hash_unit(seed ^ TERRACE_SALT, idx as u64, day) < 0.2 {
                    tile.food += 1;
                }
            }
        }
    }
    let members = members_of(world, settlement).len() as u32;
    let Some(index) = world.settlement_index(settlement) else {
        return;
    };
    if holds(world, settlement, Craft::Scribes) && world.settlements[index].knowledge.known.has(Tech::Writing) {
        world.settlements[index].records += 1;
    }
    if holds(world, settlement, Craft::Ironworking) {
        world.settlements[index].wood += members / 8;
    }
}

pub(crate) fn yearly(world: &mut World) {
    let singers: Vec<u32> = world.realm.crafts.held.iter().filter(|(_, h)| h.iter().any(|hold| hold.craft == Craft::OralEpic)).map(|(sid, _)| *sid).collect();
    for sid in singers {
        let Some(hold) = world.realm.crafts.held.get(&sid).and_then(|h| h.iter().find(|hold| hold.craft == Craft::OralEpic)).cloned() else {
            continue;
        };
        let Some(&bard) = present_holders(world, sid, &hold).first() else {
            continue;
        };
        let Some(known) = world.settlement(sid).map(|s| s.knowledge.known) else {
            continue;
        };
        let sung: Vec<Tech> = world.realm.crafts.epics.get(&sid).map(|e| e.iter().map(|epic| epic.tech).collect()).unwrap_or_default();
        let Some(tech) = TECH_ORDER.iter().copied().find(|t| known.has(*t) && !sung.contains(t)) else {
            continue;
        };
        let tick = world.tick;
        let bard_id = world.citizens[bard].id;
        let bard_name = world.citizens[bard].name.clone();
        let epics = world.realm.crafts.epics.entry(sid).or_default();
        if epics.len() >= EPIC_CAP {
            continue;
        }
        epics.push(Epic { tech, bard: bard_id, bard_name: bard_name.clone() });
        world.citizens[bard].remember(tick, MemoryKind::Craft, format!("Made {tech:?} into an epic"));
        let text = format!("{bard_name} the bard of {} made {tech:?} into an epic; it will be sung while bards live", place(world, sid));
        let position = world.citizens[bard].position();
        world.log_drama(EventKind::EpicSung, text, vec![bard_id], position, Drama::new(35, "epic"));
    }
}

pub(crate) fn assign_bards(world: &mut World) {
    let singers: Vec<(u32, Hold)> = world
        .realm
        .crafts
        .held
        .iter()
        .filter_map(|(sid, h)| h.iter().find(|hold| hold.craft == Craft::OralEpic).map(|hold| (*sid, hold.clone())))
        .collect();
    for (sid, hold) in singers {
        let leader = world.settlement(sid).and_then(|s| s.leader);
        let mut placed = 0;
        for index in present_holders(world, sid, &hold) {
            if placed >= BARDS_PER_SETTLEMENT {
                break;
            }
            if crate::realm::free_worker(world, index, sid, leader) || world.citizens[index].occupation == Occupation::Bard {
                world.citizens[index].occupation = Occupation::Bard;
                placed += 1;
            }
        }
    }
}

pub(crate) fn culture_line(world: &World, settlement: u32) -> Option<String> {
    let holds = world.realm.crafts.held.get(&settlement)?;
    let labels: Vec<&str> = holds.iter().map(|h| h.craft.label()).collect();
    match labels.as_slice() {
        [] => None,
        [one] => Some(format!("Their craft: {one}.")),
        [rest @ .., last] => Some(format!("Their crafts: {} and {last}.", rest.join(", "))),
    }
}

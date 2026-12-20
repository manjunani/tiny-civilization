use serde::{Deserialize, Serialize};

use crate::citizen::MemoryKind;
use crate::chronicle;
use crate::events::{Drama, EventKind};
use crate::lore::{days_per_year, year_of};
use crate::settlement::{BuildingKind, Settlement, free_site_near, members_of, settlement_knows};
use crate::tech::Tech;
use crate::terrain::TileKind;
use crate::world::World;

const WONDER_YEARS: u64 = 3;
const WONDER_CAP: usize = 24;
const WONDERS_PER_SETTLEMENT: usize = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum WonderKind {
    GreatGranary,
    StoneCircle,
    Lighthouse,
    Library,
}

const KINDS: [WonderKind; 4] = [WonderKind::Library, WonderKind::GreatGranary, WonderKind::StoneCircle, WonderKind::Lighthouse];

impl WonderKind {
    pub fn label(self) -> &'static str {
        match self {
            WonderKind::GreatGranary => "Great Granary",
            WonderKind::StoneCircle => "Stone Circle",
            WonderKind::Lighthouse => "Lighthouse",
            WonderKind::Library => "Library",
        }
    }

    fn cost(self) -> (u32, u32) {
        match self {
            WonderKind::GreatGranary => (2, 1),
            WonderKind::StoneCircle => (0, 3),
            WonderKind::Lighthouse => (2, 2),
            WonderKind::Library => (1, 1),
        }
    }

    fn purpose(self) -> &'static str {
        match self {
            WonderKind::GreatGranary => "Its stores keep half again as much food and spoil slower.",
            WonderKind::StoneCircle => "Festivals beneath its stones bind people closer.",
            WonderKind::Lighthouse => "Its light carries trade half again as far.",
            WonderKind::Library => "Children learn more from its records.",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum WonderPhase {
    Foundations,
    Rising,
    Crowning,
    Complete,
    Ruin,
}

#[derive(Clone, Debug)]
pub(crate) struct Wonder {
    pub id: u32,
    pub kind: WonderKind,
    pub name: String,
    pub settlement: Option<u32>,
    pub builder: u32,
    pub building: u32,
    pub position: (u16, u16),
    pub patron: u32,
    pub patron_name: String,
    pub progress: u64,
    pub started: u64,
    pub completed: Option<u64>,
    pub ruined: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct WonderView {
    pub id: u32,
    pub kind: WonderKind,
    pub name: String,
    pub settlement: Option<u32>,
    pub builder: u32,
    pub x: u16,
    pub y: u16,
    pub phase: WonderPhase,
    pub progress: u8,
    pub patron: u32,
    pub started_year: u64,
    pub completed_year: Option<u64>,
    pub ruined_year: Option<u64>,
}

fn required(world: &World) -> u64 {
    WONDER_YEARS * days_per_year(world)
}

fn phase_of(world: &World, wonder: &Wonder) -> WonderPhase {
    if wonder.ruined.is_some() {
        return WonderPhase::Ruin;
    }
    if wonder.completed.is_some() {
        return WonderPhase::Complete;
    }
    let need = required(world);
    if wonder.progress * 3 < need {
        WonderPhase::Foundations
    } else if wonder.progress * 3 < need * 2 {
        WonderPhase::Rising
    } else {
        WonderPhase::Crowning
    }
}

pub(crate) fn has(world: &World, settlement: u32, kind: WonderKind) -> bool {
    world
        .lore
        .wonders
        .iter()
        .any(|w| w.kind == kind && w.settlement == Some(settlement) && w.completed.is_some() && w.ruined.is_none())
}

pub(crate) fn views(world: &World) -> Vec<WonderView> {
    let need = required(world).max(1);
    world
        .lore
        .wonders
        .iter()
        .map(|w| WonderView {
            id: w.id,
            kind: w.kind,
            name: w.name.clone(),
            settlement: w.settlement,
            builder: w.builder,
            x: w.position.0,
            y: w.position.1,
            phase: phase_of(world, w),
            progress: (w.progress.min(need) * 100 / need) as u8,
            patron: w.patron,
            started_year: year_of(world, w.started),
            completed_year: w.completed.map(|t| year_of(world, t)),
            ruined_year: w.ruined.map(|t| year_of(world, t)),
        })
        .collect()
}

fn coastal(world: &World, center: (u16, u16)) -> bool {
    let grid = &world.grid;
    for dy in -6i32..=6 {
        for dx in -6i32..=6 {
            let x = i32::from(center.0) + dx;
            let y = i32::from(center.1) + dy;
            if grid.contains(x, y) && grid.tile(x as u16, y as u16).kind == TileKind::Water {
                return true;
            }
        }
    }
    false
}

fn eligible(world: &World, settlement: &Settlement, kind: WonderKind, members: usize) -> bool {
    match kind {
        WonderKind::Library => settlement_knows(world, settlement.id, Tech::Writing) && settlement.records >= 50,
        WonderKind::GreatGranary => {
            settlement_knows(world, settlement.id, Tech::Pottery) && members >= 12 && settlement.food as usize >= members * 8
        }
        WonderKind::StoneCircle => members >= 10 && settlement.stone >= 40,
        WonderKind::Lighthouse => members >= 12 && settlement.wood >= 50 && coastal(world, settlement.center),
    }
}

pub(crate) fn yearly(world: &mut World) {
    if world.lore.wonders.len() >= WONDER_CAP {
        return;
    }
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        let Some(settlement) = world.settlement(id) else {
            continue;
        };
        let Some(leader) = settlement.leader.and_then(|l| world.citizen_index(l)) else {
            continue;
        };
        let own: Vec<&Wonder> = world.lore.wonders.iter().filter(|w| w.builder == id).collect();
        if own.len() >= WONDERS_PER_SETTLEMENT || own.iter().any(|w| w.completed.is_none() && w.ruined.is_none()) {
            continue;
        }
        let members = members_of(world, id).len();
        let Some(kind) = KINDS.into_iter().find(|kind| !own.iter().any(|w| w.kind == *kind) && eligible(world, settlement, *kind, members))
        else {
            continue;
        };
        let center = settlement.center;
        let Some(site) = free_site_near(world, center, 7) else {
            continue;
        };
        begin(world, id, kind, leader, site);
    }
}

fn begin(world: &mut World, settlement: u32, kind: WonderKind, leader: usize, site: (u16, u16)) {
    let building = world.place_building(BuildingKind::Wonder, site, Some(settlement));
    let patron = world.citizens[leader].id;
    let patron_name = world.citizens[leader].name.clone();
    let name = format!("the {} of {patron_name}", kind.label());
    let id = world.lore.next_wonder_id + 1;
    world.lore.next_wonder_id = id;
    world.lore.wonders.push(Wonder {
        id,
        kind,
        name: name.clone(),
        settlement: Some(settlement),
        builder: settlement,
        building,
        position: site,
        patron,
        patron_name: patron_name.clone(),
        progress: 0,
        started: world.tick,
        completed: None,
        ruined: None,
    });
    let place = world.settlement(settlement).map(|s| s.name.clone()).unwrap_or_default();
    let tick = world.tick;
    world.citizens[leader].remember(tick, MemoryKind::Built, format!("Ordered {name}"));
    let text = format!("{place} began {name}, ordered by its leader; the work will take years");
    world.log_drama(EventKind::WonderBegun, text, vec![patron], site, Drama::new(45, "wonder"));
}

pub(crate) fn daily(world: &mut World) {
    let need = required(world);
    for index in 0..world.lore.wonders.len() {
        let wonder = &world.lore.wonders[index];
        if wonder.completed.is_some() || wonder.ruined.is_some() {
            continue;
        }
        let Some(settlement) = wonder.settlement.and_then(|sid| world.settlement_index(sid)) else {
            continue;
        };
        if world.building(wonder.building).is_none() {
            let id = wonder.id;
            ruin(world, id, "was struck down before it was finished");
            continue;
        }
        let (wood, stone) = wonder.kind.cost();
        let s = &world.settlements[settlement];
        let members = members_of(world, s.id).len();
        if s.wood < wood + 20 || s.stone < stone + 10 || members < 3 {
            continue;
        }
        world.settlements[settlement].wood -= wood;
        world.settlements[settlement].stone -= stone;
        let before = phase_of(world, &world.lore.wonders[index]);
        world.lore.wonders[index].progress += if members >= 30 { 2 } else { 1 };
        let after = phase_of(world, &world.lore.wonders[index]);
        if world.lore.wonders[index].progress >= need {
            complete(world, index);
        } else if after != before {
            let wonder = &world.lore.wonders[index];
            let stage = if after == WonderPhase::Rising { "walls are rising" } else { "crown is being set" };
            let text = format!("The {stage} on {}", wonder.name);
            let (position, patron) = (wonder.position, wonder.patron);
            world.log_drama(EventKind::WonderPhase, text, vec![patron], position, Drama::new(25, "wonder"));
        }
    }
}

fn complete(world: &mut World, index: usize) {
    let tick = world.tick;
    world.lore.wonders[index].completed = Some(tick);
    let wonder = world.lore.wonders[index].clone();
    let place = wonder.settlement.and_then(|sid| world.settlement(sid)).map(|s| s.name.clone()).unwrap_or_default();
    let years = (tick - wonder.started) / u64::from(world.config.ticks_per_year).max(1);
    if let Some(sid) = wonder.settlement {
        for member in members_of(world, sid) {
            world.citizens[member].remember(tick, MemoryKind::Built, format!("Saw {} completed", wonder.name));
        }
    }
    let title = format!("{} completed", capitalised(&wonder.name));
    let text = format!(
        "{} stands complete in {place} after {}. {}",
        capitalised(&wonder.name),
        crate::text::count(years.max(1), "year", "years"),
        wonder.kind.purpose()
    );
    world.log_drama(EventKind::WonderCompleted, text.clone(), vec![wonder.patron], wonder.position, Drama::new(75, "wonder"));
    chronicle::record(world, title, text);
}

pub(crate) fn capitalised(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => String::new(),
    }
}

fn ruin(world: &mut World, id: u32, how: &str) -> Option<(String, u32)> {
    let index = world.lore.wonders.iter().position(|w| w.id == id)?;
    let tick = world.tick;
    let wonder = &mut world.lore.wonders[index];
    wonder.ruined = Some(tick);
    wonder.settlement = None;
    let name = wonder.name.clone();
    let (position, patron) = (wonder.position, wonder.patron);
    let text = format!("{} {how}", capitalised(&name));
    world.log_drama(EventKind::WonderRuined, text, vec![patron], position, Drama::new(55, "ruins"));
    Some((name, patron))
}

pub(crate) fn ruin_all(world: &mut World, settlement: &Settlement) -> Vec<(String, u32)> {
    let ids: Vec<u32> = world.lore.wonders.iter().filter(|w| w.settlement == Some(settlement.id) && w.ruined.is_none()).map(|w| w.id).collect();
    let how = format!("stands in ruins now that {} has fallen", settlement.name);
    ids.into_iter().filter_map(|id| ruin(world, id, &how)).collect()
}

pub(crate) fn library_bonus(world: &World, settlement: u32, records: u32) -> f32 {
    if has(world, settlement, WonderKind::Library) { (records / 4).min(25) as f32 } else { (records / 5).min(20) as f32 }
}

pub(crate) fn scrub_name(world: &mut World, citizen: u32, name: &str, with: &str) {
    for wonder in world.lore.wonders.iter_mut() {
        if let Some(scrubbed) = crate::text::scrub_word(&wonder.name, name, with) {
            wonder.name = scrubbed;
        }
        if wonder.patron == citizen {
            wonder.patron_name = with.to_string();
        }
    }
}

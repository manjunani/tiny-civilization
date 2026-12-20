use serde::{Deserialize, Serialize};

use crate::chronicle;
use crate::citizen::{ADULT_AGE, MemoryKind, Occupation, SkillKind};
use crate::events::EventKind;
use crate::terrain::TileKind;
use crate::world::World;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Tech {
    Tools,
    Agriculture,
    Pottery,
    Masonry,
    Writing,
    Trade,
    Medicine,
    Bronze,
    Mathematics,
    Printing,
    Engineering,
    Electricity,
    Radio,
    Computing,
    Internet,
    Sailing,
}

pub const TECH_ORDER: [Tech; 16] = [
    Tech::Tools,
    Tech::Agriculture,
    Tech::Pottery,
    Tech::Sailing,
    Tech::Masonry,
    Tech::Writing,
    Tech::Trade,
    Tech::Medicine,
    Tech::Bronze,
    Tech::Mathematics,
    Tech::Printing,
    Tech::Engineering,
    Tech::Electricity,
    Tech::Radio,
    Tech::Computing,
    Tech::Internet,
];

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Era {
    Stone,
    Agrarian,
    Bronze,
    Classical,
    Industrial,
    Information,
}

impl Tech {
    pub fn cost(self) -> f32 {
        match self {
            Tech::Tools => 40.0,
            Tech::Agriculture => 100.0,
            Tech::Pottery => 200.0,
            Tech::Sailing => 250.0,
            Tech::Masonry => 300.0,
            Tech::Writing => 450.0,
            Tech::Trade => 650.0,
            Tech::Medicine => 800.0,
            Tech::Bronze => 1300.0,
            Tech::Mathematics => 2600.0,
            Tech::Printing => 3200.0,
            Tech::Engineering => 3800.0,
            Tech::Electricity => 9000.0,
            Tech::Radio => 15_000.0,
            Tech::Computing => 16_000.0,
            Tech::Internet => 10_000.0,
        }
    }

    pub fn tier(self) -> u8 {
        match self {
            Tech::Tools | Tech::Agriculture | Tech::Pottery | Tech::Sailing | Tech::Masonry => 1,
            Tech::Writing | Tech::Trade | Tech::Medicine | Tech::Bronze => 2,
            Tech::Mathematics | Tech::Printing | Tech::Engineering => 3,
            Tech::Electricity | Tech::Radio | Tech::Computing | Tech::Internet => 4,
        }
    }

    pub fn practitioners_needed(self) -> usize {
        if self.tier() == 1 { 2 } else { 3 }
    }

    pub fn linked_skill(self) -> SkillKind {
        match self {
            Tech::Tools => SkillKind::Gathering,
            Tech::Agriculture | Tech::Pottery => SkillKind::Farming,
            Tech::Masonry | Tech::Engineering => SkillKind::Building,
            Tech::Bronze => SkillKind::Mining,
            Tech::Sailing => SkillKind::Woodcutting,
            Tech::Writing | Tech::Printing => SkillKind::Teaching,
            Tech::Trade => SkillKind::Trading,
            Tech::Medicine => SkillKind::Medicine,
            Tech::Mathematics | Tech::Electricity | Tech::Radio | Tech::Computing | Tech::Internet => SkillKind::Research,
        }
    }

    pub fn prerequisites(self) -> &'static [Tech] {
        match self {
            Tech::Tools => &[],
            Tech::Agriculture => &[Tech::Tools],
            Tech::Pottery => &[Tech::Agriculture],
            Tech::Sailing => &[Tech::Tools, Tech::Pottery],
            Tech::Masonry => &[Tech::Tools],
            Tech::Writing => &[Tech::Pottery],
            Tech::Trade => &[Tech::Writing, Tech::Masonry],
            Tech::Medicine => &[Tech::Writing],
            Tech::Bronze => &[Tech::Masonry],
            Tech::Mathematics => &[Tech::Writing],
            Tech::Printing => &[Tech::Mathematics],
            Tech::Engineering => &[Tech::Bronze, Tech::Mathematics],
            Tech::Electricity => &[Tech::Engineering],
            Tech::Radio => &[Tech::Electricity],
            Tech::Computing => &[Tech::Radio, Tech::Mathematics],
            Tech::Internet => &[Tech::Computing],
        }
    }

    pub(crate) fn blurb(self) -> &'static str {
        match self {
            Tech::Tools => "stone tools make gathering faster",
            Tech::Agriculture => "fields can now be tilled and sown",
            Tech::Pottery => "pots keep food from spoiling",
            Tech::Sailing => "boats carry people across shallow seas",
            Tech::Masonry => "stone houses rise faster",
            Tech::Writing => "libraries keep the knowledge of the dead",
            Tech::Trade => "settlements can swap their surplus",
            Tech::Medicine => "healers mend the sick",
            Tech::Bronze => "bronze tools cut deeper",
            Tech::Mathematics => "numbers sharpen every inquiry",
            Tech::Printing => "printed pages speed up teaching",
            Tech::Engineering => "engineers build twice as fast",
            Tech::Electricity => "lamps light long nights of study",
            Tech::Radio => "voices carry between settlements",
            Tech::Computing => "machines think alongside people",
            Tech::Internet => "the people can ask the world anything",
        }
    }
}

impl Era {
    pub(crate) fn for_techs(known: &[Tech]) -> Era {
        let has = |tech: Tech| known.contains(&tech);
        if has(Tech::Computing) {
            Era::Information
        } else if has(Tech::Engineering) {
            Era::Industrial
        } else if has(Tech::Mathematics) {
            Era::Classical
        } else if has(Tech::Bronze) {
            Era::Bronze
        } else if has(Tech::Agriculture) {
            Era::Agrarian
        } else {
            Era::Stone
        }
    }

    pub(crate) fn label(self) -> &'static str {
        match self {
            Era::Stone => "Stone Age",
            Era::Agrarian => "Agrarian Age",
            Era::Bronze => "Bronze Age",
            Era::Classical => "Classical Age",
            Era::Industrial => "Industrial Age",
            Era::Information => "Information Age",
        }
    }
}

pub(crate) const TECHS: usize = 16;
pub(crate) const TOP_CONTRIBUTORS: usize = 8;
pub(crate) const ACTIVITIES: usize = 11;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Activity {
    Gather,
    Coast,
    Farm,
    Store,
    Trade,
    Build,
    Mine,
    Chop,
    Tend,
    Teach,
    Research,
}

pub const ACTIVITY_ORDER: [Activity; ACTIVITIES] = [
    Activity::Gather,
    Activity::Coast,
    Activity::Farm,
    Activity::Store,
    Activity::Trade,
    Activity::Build,
    Activity::Mine,
    Activity::Chop,
    Activity::Tend,
    Activity::Teach,
    Activity::Research,
];

impl Activity {
    pub fn targets(self) -> &'static [(Tech, f32)] {
        match self {
            Activity::Gather => &[(Tech::Tools, 1.0), (Tech::Agriculture, 0.25)],
            Activity::Coast => &[(Tech::Tools, 1.0), (Tech::Agriculture, 0.25), (Tech::Sailing, 0.8)],
            Activity::Farm => &[(Tech::Pottery, 1.0), (Tech::Agriculture, 0.3)],
            Activity::Store => &[(Tech::Pottery, 0.6), (Tech::Writing, 0.6), (Tech::Mathematics, 0.4), (Tech::Trade, 0.4)],
            Activity::Trade => &[(Tech::Mathematics, 1.0), (Tech::Writing, 1.0), (Tech::Trade, 1.0)],
            Activity::Build => &[(Tech::Masonry, 1.0), (Tech::Engineering, 0.5)],
            Activity::Mine => &[(Tech::Masonry, 0.6), (Tech::Bronze, 0.35), (Tech::Engineering, 0.3)],
            Activity::Chop => &[(Tech::Masonry, 0.2), (Tech::Engineering, 0.2)],
            Activity::Tend => &[(Tech::Medicine, 1.0)],
            Activity::Teach => &[(Tech::Writing, 1.0), (Tech::Printing, 0.6)],
            Activity::Research => &[],
        }
    }

    pub fn deeds(self) -> &'static str {
        match self {
            Activity::Gather => "hours of foraging",
            Activity::Coast => "hours foraging the shore",
            Activity::Farm => "hours in the fields",
            Activity::Store => "trips to the storehouse",
            Activity::Trade => "trades",
            Activity::Build => "hours of building",
            Activity::Mine => "hours in the quarry",
            Activity::Chop => "hours of woodcutting",
            Activity::Tend => "hours tending the sick",
            Activity::Teach => "hours of teaching",
            Activity::Research => "hours of study",
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TechSet(u16);

impl TechSet {
    pub fn has(self, tech: Tech) -> bool {
        self.0 & (1 << tech as u16) != 0
    }

    pub fn insert(&mut self, tech: Tech) {
        self.0 |= 1 << tech as u16;
    }

    pub fn remove(&mut self, tech: Tech) {
        self.0 &= !(1 << tech as u16);
    }

    pub fn count(self) -> u32 {
        self.0.count_ones()
    }

    pub fn bits(self) -> u16 {
        self.0
    }

    pub fn union(self, other: TechSet) -> TechSet {
        TechSet(self.0 | other.0)
    }

    pub fn techs(self) -> Vec<Tech> {
        TECH_ORDER.iter().copied().filter(|tech| self.has(*tech)).collect()
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Contributor {
    pub id: u32,
    pub points: f32,
    pub deeds: [u16; ACTIVITIES],
}

impl Contributor {
    fn main_activity(&self) -> (Activity, u16) {
        ACTIVITY_ORDER
            .iter()
            .zip(self.deeds)
            .max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(a.0)))
            .map_or((Activity::Research, 0), |(activity, count)| (*activity, count))
    }
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Knowledge {
    pub progress: [f32; TECHS],
    pub known: TechSet,
    pub since: [u64; TECHS],
    pub deficit: [u16; TECHS],
    pub top: [[Contributor; TOP_CONTRIBUTORS]; TECHS],
}

impl Default for Knowledge {
    fn default() -> Knowledge {
        Knowledge {
            progress: [0.0; TECHS],
            known: TechSet::default(),
            since: [0; TECHS],
            deficit: [0; TECHS],
            top: [[Contributor::default(); TOP_CONTRIBUTORS]; TECHS],
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Tuning {
    pub activity_gain: f32,
    pub work_amount: f32,
    pub research_gain: f32,
    pub scholar_factor: f32,
    pub knowledge_start: f32,
    pub island_start: f32,
    pub wanderer_reach: i32,
    pub knowledge_growth: f32,
    pub knowledge_cap: f32,
    pub unmet_rate: f32,
    pub river_counting: f32,
    pub store_amount: f32,
    pub trade_amount: f32,
    pub trade_share: f32,
    pub teach_share: f32,
    pub marriage_share: f32,
    pub carrier_skill: f32,
    pub carrier_days: u64,
    pub carriers_needed: usize,
}

pub(crate) const TUNING: Tuning = Tuning {
    activity_gain: 0.5,
    work_amount: 0.004,
    research_gain: 0.16,
    scholar_factor: 2.0,
    knowledge_start: 0.015,
    island_start: 0.07,
    wanderer_reach: 2,
    knowledge_growth: 5.0,
    knowledge_cap: 1.1,
    unmet_rate: 0.25,
    river_counting: 1.3,
    store_amount: 4.0,
    trade_amount: 30.0,
    trade_share: 0.08,
    teach_share: 0.03,
    marriage_share: 0.05,
    carrier_skill: 40.0,
    carrier_days: 30,
    carriers_needed: 2,
};

pub(crate) const PRACTITIONER_SKILL: f32 = 40.0;
pub(crate) const LIBRARY_DAYS_PER_TECH: f32 = 10.0;

impl Knowledge {
    pub fn knowledge_gain(&self, start: f32) -> f32 {
        let mut gain = start;
        for _ in 0..self.known.count() {
            gain *= TUNING.knowledge_growth;
            if gain >= TUNING.knowledge_cap {
                return TUNING.knowledge_cap;
            }
        }
        gain
    }

    pub fn research_multiplier(&self) -> f32 {
        let mut multiplier = 1.0;
        for (tech, factor) in [(Tech::Writing, 1.15), (Tech::Mathematics, 1.2), (Tech::Electricity, 1.3), (Tech::Computing, 1.5)] {
            if self.known.has(tech) {
                multiplier *= factor;
            }
        }
        multiplier
    }

    pub fn fraction(&self, tech: Tech) -> f32 {
        if self.known.has(tech) { 1.0 } else { (self.progress[tech as usize] / tech.cost()).clamp(0.0, 1.0) }
    }

    fn prerequisites_met(&self, tech: Tech) -> bool {
        tech.prerequisites().iter().all(|pre| self.known.has(*pre))
    }

    pub fn frontier(&self, sailing: bool) -> Option<Tech> {
        let mut best: Option<(f32, Tech)> = None;
        for tech in TECH_ORDER {
            if self.known.has(tech) || (tech == Tech::Sailing && !sailing) || !self.prerequisites_met(tech) {
                continue;
            }
            let fraction = self.fraction(tech);
            if best.is_none_or(|(score, _)| fraction > score) {
                best = Some((fraction, tech));
            }
        }
        best.map(|(_, tech)| tech)
    }

    fn credit(&mut self, tech: Tech, id: u32, points: f32, activity: Activity) {
        if id == 0 {
            return;
        }
        let list = &mut self.top[tech as usize];
        let deed = |deeds: &mut [u16; ACTIVITIES]| deeds[activity as usize] = deeds[activity as usize].saturating_add(1);
        if let Some(entry) = list.iter_mut().find(|c| c.id == id) {
            entry.points += points;
            deed(&mut entry.deeds);
            return;
        }
        let slot = match list.iter().position(|c| c.id == 0) {
            Some(empty) => empty,
            None => list
                .iter()
                .enumerate()
                .min_by(|a, b| a.1.points.total_cmp(&b.1.points).then(a.0.cmp(&b.0)))
                .map_or(0, |(index, _)| index),
        };
        let floor = if list[slot].id == 0 { 0.0 } else { list[slot].points };
        let mut deeds = [0u16; ACTIVITIES];
        deed(&mut deeds);
        list[slot] = Contributor { id, points: floor + points, deeds };
    }

    fn add(&mut self, tech: Tech, amount: f32, credit: Option<(u32, Activity)>) {
        if amount <= 0.0 || self.known.has(tech) {
            return;
        }
        self.progress[tech as usize] += amount;
        if let Some((id, activity)) = credit {
            self.credit(tech, id, amount, activity);
        }
    }

    pub fn contributors(&self, tech: Tech) -> Vec<Contributor> {
        let mut list: Vec<Contributor> = self.top[tech as usize].iter().copied().filter(|c| c.id != 0).collect();
        list.sort_by(|a, b| b.points.total_cmp(&a.points).then(a.id.cmp(&b.id)));
        list
    }

    fn learn(&mut self, tech: Tech, tick: u64) {
        self.known.insert(tech);
        self.since[tech as usize] = tick;
        self.deficit[tech as usize] = 0;
        self.progress[tech as usize] = self.progress[tech as usize].min(tech.cost());
    }

    fn forget(&mut self, tech: Tech) {
        self.known.remove(tech);
        self.deficit[tech as usize] = 0;
        self.progress[tech as usize] = 0.0;
    }
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Technology {
    pub known: Vec<Tech>,
    pub bands: Vec<Knowledge>,
    pub awareness_boost: f32,
    pub sailing_enabled: bool,
}

impl Technology {
    pub fn has(&self, tech: Tech) -> bool {
        self.known.contains(&tech)
    }

    pub fn era(&self) -> Era {
        Era::for_techs(&self.known)
    }
}

pub(crate) fn work_multiplier(known: TechSet) -> f32 {
    let mut multiplier = 1.0;
    if known.has(Tech::Tools) {
        multiplier *= 1.4;
    }
    if known.has(Tech::Bronze) {
        multiplier *= 1.3;
    }
    multiplier
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Pool {
    Settlement(u32),
    Band(u8),
}

pub(crate) fn pool_of(world: &World, index: usize) -> Pool {
    let citizen = &world.citizens[index];
    if let Some(sid) = citizen.settlement.filter(|sid| world.settlement_index(*sid).is_some()) {
        return Pool::Settlement(sid);
    }
    let reach = crate::settlement::reach(world).spacing * TUNING.wanderer_reach;
    let position = citizen.position();
    let near = world
        .settlements
        .iter()
        .map(|s| (crate::citizen::chebyshev(s.center, position), s.id, s.center))
        .filter(|(distance, _, center)| *distance <= reach && world.reachable(position, *center))
        .min_by_key(|(distance, id, _)| (*distance, *id));
    match near {
        Some((_, sid, _)) => Pool::Settlement(sid),
        None => Pool::Band(citizen.band),
    }
}

pub(crate) fn start_gain(world: &World) -> f32 {
    if world.is_earth() { TUNING.knowledge_start } else { TUNING.island_start }
}

pub(crate) fn knowledge(world: &World, pool: Pool) -> Option<&Knowledge> {
    match pool {
        Pool::Settlement(id) => world.settlement(id).map(|s| &s.knowledge),
        Pool::Band(band) => world.tech.bands.get(usize::from(band)),
    }
}

fn knowledge_mut(world: &mut World, pool: Pool) -> Option<&mut Knowledge> {
    match pool {
        Pool::Settlement(id) => {
            let index = world.settlement_index(id)?;
            Some(&mut world.settlements[index].knowledge)
        }
        Pool::Band(band) => {
            let band = usize::from(band);
            if world.tech.bands.len() <= band {
                world.tech.bands.resize(band + 1, Knowledge::default());
            }
            Some(&mut world.tech.bands[band])
        }
    }
}

pub(crate) fn pool_members(world: &World, pool: Pool) -> Vec<usize> {
    (0..world.citizens.len())
        .filter(|&i| {
            let c = &world.citizens[i];
            c.alive
                && match pool {
                    Pool::Settlement(id) => c.settlement == Some(id),
                    Pool::Band(band) => c.settlement.is_none() && c.band == band,
                }
        })
        .collect()
}

fn place_name(world: &World, pool: Pool) -> String {
    match pool {
        Pool::Settlement(id) => world.settlement(id).map_or_else(|| "a lost settlement".to_string(), |s| s.name.clone()),
        Pool::Band(_) => "a wandering band".to_string(),
    }
}

fn pool_center(world: &World, pool: Pool) -> (u16, u16) {
    match pool {
        Pool::Settlement(id) => world.settlement(id).map_or(world.map_center(), |s| s.center),
        Pool::Band(band) => world.bands.get(usize::from(band)).copied().unwrap_or(world.map_center()),
    }
}

pub(crate) fn trait_factor(world: &World, index: usize) -> f32 {
    let c = &world.citizens[index];
    0.6 + (c.personality.curiosity + c.gene_weights.research_vs_food) / 2.0
}

fn on_river(world: &World, index: usize) -> bool {
    let c = &world.citizens[index];
    world.grid.river(world.grid.idx(c.x, c.y))
}

pub(crate) fn coastal(world: &World, index: usize) -> bool {
    if !world.tech.sailing_enabled {
        return false;
    }
    let (x, y) = world.citizens[index].position();
    (-1i32..=1).any(|dy| {
        (-1i32..=1).any(|dx| {
            let nx = i32::from(x) + dx;
            let ny = i32::from(y) + dy;
            world.grid.contains(nx, ny)
                && matches!(world.grid.tile(nx as u16, ny as u16).kind, TileKind::Water | TileKind::Shallows)
        })
    })
}

pub(crate) fn contribute(world: &mut World, index: usize, activity: Activity, amount: f32) {
    let pool = pool_of(world, index);
    let factor = trait_factor(world, index);
    let river = on_river(world, index);
    let id = world.citizens[index].id;
    contribute_pool(world, pool, Some(id), activity, amount * factor, river);
}

pub(crate) fn contribute_pool(world: &mut World, pool: Pool, credit: Option<u32>, activity: Activity, amount: f32, river: bool) {
    let sailing = world.tech.sailing_enabled;
    let start = start_gain(world);
    let Some(knowledge) = knowledge_mut(world, pool) else {
        return;
    };
    let scale = amount * knowledge.knowledge_gain(start) * knowledge.research_multiplier() * TUNING.activity_gain;
    for &(tech, weight) in activity.targets() {
        if knowledge.known.has(tech) || (tech == Tech::Sailing && !sailing) {
            continue;
        }
        let prerequisites = if knowledge.prerequisites_met(tech) { 1.0 } else { TUNING.unmet_rate };
        let environment = if tech == Tech::Mathematics && river { TUNING.river_counting } else { 1.0 };
        knowledge.add(tech, scale * weight * prerequisites * environment, credit.map(|id| (id, activity)));
    }
}

pub(crate) fn add_research(world: &mut World, index: usize, amount: f32, scholar: bool) {
    let pool = pool_of(world, index);
    let factor = trait_factor(world, index) * if scholar { TUNING.scholar_factor } else { 1.0 };
    let id = world.citizens[index].id;
    research_pool(world, pool, Some(id), amount * factor);
}

pub(crate) fn research_pool(world: &mut World, pool: Pool, credit: Option<u32>, amount: f32) {
    let sailing = world.tech.sailing_enabled;
    let boost = world.tech.awareness_boost;
    let start = start_gain(world);
    let Some(knowledge) = knowledge_mut(world, pool) else {
        return;
    };
    let Some(tech) = knowledge.frontier(sailing) else {
        return;
    };
    let awareness = if matches!(tech, Tech::Radio | Tech::Computing | Tech::Internet) { 1.0 + boost } else { 1.0 };
    let gain = amount * knowledge.knowledge_gain(start) * knowledge.research_multiplier() * awareness * TUNING.activity_gain;
    knowledge.add(tech, gain, credit.map(|id| (id, Activity::Research)));
}

pub(crate) fn answer_boost(world: &mut World, settlement: u32, credit: Option<u32>, amount: f32) {
    let sailing = world.tech.sailing_enabled;
    let Some(knowledge) = knowledge_mut(world, Pool::Settlement(settlement)) else {
        return;
    };
    if let Some(tech) = knowledge.frontier(sailing) {
        let gain = amount * knowledge.research_multiplier() * TUNING.activity_gain;
        knowledge.add(tech, gain, credit.map(|id| (id, Activity::Research)));
    }
}

fn first_missing(world: &World, known: TechSet, from: TechSet, skill: Option<SkillKind>) -> Option<Tech> {
    TECH_ORDER
        .iter()
        .copied()
        .filter(|tech| world.tech.sailing_enabled || *tech != Tech::Sailing)
        .filter(|tech| from.has(*tech) && !known.has(*tech))
        .find(|tech| skill.is_none_or(|kind| tech.linked_skill() == kind))
}

pub(crate) fn spread(world: &mut World, to: Pool, from: TechSet, share: f32, skill: Option<SkillKind>) {
    let Some(known) = knowledge(world, to).map(|k| k.known) else {
        return;
    };
    let tech = first_missing(world, known, from, skill).or_else(|| skill.and_then(|_| first_missing(world, known, from, None)));
    if let Some(tech) = tech {
        if let Some(knowledge) = knowledge_mut(world, to) {
            knowledge.add(tech, tech.cost() * share, None);
        }
    }
}

pub(crate) fn run(world: &mut World) {
    let mut pools: Vec<Pool> = world.settlements.iter().map(|s| Pool::Settlement(s.id)).collect();
    pools.extend((0..world.tech.bands.len()).map(|band| Pool::Band(band as u8)));
    for pool in pools {
        let Some(knowledge) = knowledge(world, pool) else {
            continue;
        };
        let ready: Vec<Tech> = TECH_ORDER
            .iter()
            .copied()
            .filter(|tech| !knowledge.known.has(*tech) && knowledge.progress[*tech as usize] >= tech.cost())
            .collect();
        for tech in ready {
            discover_in(world, pool, tech);
        }
    }
}

fn credited(world: &World, pool: Pool, tech: Tech) -> Option<(usize, Contributor)> {
    let tpy = world.config.ticks_per_year;
    knowledge(world, pool)?.contributors(tech).into_iter().find_map(|contributor| {
        let index = world.citizen_index(contributor.id)?;
        let c = &world.citizens[index];
        (c.alive && c.age_years(tpy) >= ADULT_AGE).then_some((index, contributor))
    })
}

fn teach_pool(world: &mut World, pool: Pool, tech: Tech) {
    for index in pool_members(world, pool) {
        world.citizens[index].known.insert(tech);
    }
}

fn discover_in(world: &mut World, pool: Pool, tech: Tech) {
    let tick = world.tick;
    let credit = credited(world, pool, tech);
    if let Some(knowledge) = knowledge_mut(world, pool) {
        knowledge.learn(tech, tick);
    }
    teach_pool(world, pool, tech);
    let place = place_name(world, pool);
    let first = !world.tech.has(tech);
    let mut position = pool_center(world, pool);
    let mut citizens = Vec::new();
    let mut text = if first {
        format!("{place} discovered {tech:?}: {}", tech.blurb())
    } else {
        format!("{place} worked out {tech:?} for themselves: {}", tech.blurb())
    };
    if let Some((index, contributor)) = credit {
        let (activity, deeds) = contributor.main_activity();
        let citizen = &world.citizens[index];
        citizens.push(citizen.id);
        position = citizen.position();
        let doing = format!("after {deeds} {}", activity.deeds());
        let helped = match helpers(world, pool, tech, citizen.id).as_slice() {
            [] => String::new(),
            [one] => format!(", with {one} as apprentice"),
            [one, two, ..] => format!(", with {one} and {two} as apprentices"),
        };
        text = if first {
            format!("{} of {place} discovered {tech:?}, {doing}{helped}: {}", citizen.name, tech.blurb())
        } else {
            format!("{} of {place} worked out {tech:?} for themselves, {doing}{helped}", citizen.name)
        };
        world.citizens[index].remember(tick, MemoryKind::Discovered, format!("Discovered {tech:?}"));
    }
    world.log(if first { EventKind::Discovery } else { EventKind::Learned }, text, citizens, position);
    if first {
        add_to_union(world, tech);
    }
}

fn add_to_union(world: &mut World, tech: Tech) {
    if world.tech.has(tech) {
        return;
    }
    world.tech.known.push(tech);
    chronicle::on_discovery(world, tech);
    let era_after = world.tech.era();
    if era_after > world.era_tracker.era {
        let summary = chronicle::close_era(world, era_after);
        let text = format!("The civilization entered the {}", era_after.label());
        let detail = chronicle::summary_text(&summary);
        world.log_summary(EventKind::EraReached, text.clone(), world.map_center(), summary);
        chronicle::record(world, text, detail);
    }
}

pub(crate) fn learn_in(world: &mut World, pool: Pool, tech: Tech, reason: &str) {
    if knowledge(world, pool).is_none_or(|k| k.known.has(tech)) {
        return;
    }
    let tick = world.tick;
    if let Some(knowledge) = knowledge_mut(world, pool) {
        knowledge.learn(tech, tick);
    }
    teach_pool(world, pool, tech);
    if let Pool::Settlement(_) = pool {
        let text = format!("{} learned {tech:?} {reason}", place_name(world, pool));
        let center = pool_center(world, pool);
        world.log(EventKind::Learned, text, Vec::new(), center);
    }
    add_to_union(world, tech);
}

pub(crate) fn founding_knowledge(world: &World, founders: &[usize], inherited: bool) -> Knowledge {
    let tick = world.tick;
    let mut knowledge = Knowledge::default();
    if !inherited {
        let mut bands: Vec<(u8, usize)> = Vec::new();
        for &index in founders {
            let band = world.citizens[index].band;
            match bands.iter_mut().find(|(b, _)| *b == band) {
                Some(entry) => entry.1 += 1,
                None => bands.push((band, 1)),
            }
        }
        if let Some((band, _)) = bands.iter().max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(&a.0))) {
            if let Some(source) = world.tech.bands.get(usize::from(*band)) {
                knowledge.progress = source.progress;
                knowledge.top = source.top;
            }
        }
    }
    for &index in founders {
        for tech in world.citizens[index].known.techs() {
            if !knowledge.known.has(tech) {
                knowledge.learn(tech, tick);
            }
        }
    }
    knowledge
}

pub(crate) fn daily(world: &mut World) {
    if world.tick % 24 != 8 {
        return;
    }
    sync_members(world);
    learn_from_carriers(world);
    share_by_radio(world);
    record_libraries(world);
    apply_skill_limits(world);
    decay(world);
    refresh_union(world);
    world.tech.awareness_boost = world.settlements.iter().map(|s| s.awareness).fold(0.0, f32::max) / 200.0;
}

fn sync_members(world: &mut World) {
    let tick = world.tick;
    let settlement_known: Vec<(u32, TechSet)> = world.settlements.iter().map(|s| (s.id, s.knowledge.known)).collect();
    let band_known: Vec<TechSet> = world.tech.bands.iter().map(|k| k.known).collect();
    for citizen in world.citizens.iter_mut().filter(|c| c.alive) {
        if citizen.known_home != citizen.settlement {
            citizen.known_home = citizen.settlement;
            citizen.home_since = tick;
        }
        let shared = match citizen.settlement {
            Some(sid) => settlement_known.iter().find(|(id, _)| *id == sid).map(|(_, known)| *known),
            None => band_known.get(usize::from(citizen.band)).copied(),
        };
        if let Some(shared) = shared {
            citizen.known = citizen.known.union(shared);
        }
    }
    let mut carried: Vec<TechSet> = vec![TechSet::default(); world.tech.bands.len()];
    for citizen in world.citizens.iter().filter(|c| c.alive && c.settlement.is_none()) {
        if let Some(slot) = carried.get_mut(usize::from(citizen.band)) {
            *slot = slot.union(citizen.known);
        }
    }
    for (band, known) in carried.into_iter().enumerate() {
        for tech in known.techs() {
            if !world.tech.bands[band].known.has(tech) {
                world.tech.bands[band].learn(tech, tick);
            }
        }
    }
}

fn learn_from_carriers(world: &mut World) {
    let tick = world.tick;
    let settle = TUNING.carrier_days * 24;
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        let Some(known) = world.settlement(id).map(|s| s.knowledge.known) else {
            continue;
        };
        let members = pool_members(world, Pool::Settlement(id));
        let learned: Vec<Tech> = TECH_ORDER
            .iter()
            .copied()
            .filter(|tech| !known.has(*tech))
            .filter(|tech| {
                members
                    .iter()
                    .filter(|&&i| {
                        let c = &world.citizens[i];
                        c.known.has(*tech)
                            && c.skills.get(tech.linked_skill()) >= TUNING.carrier_skill
                            && tick.saturating_sub(c.home_since) >= settle
                    })
                    .count()
                    >= TUNING.carriers_needed
            })
            .collect();
        for tech in learned {
            learn_in(world, Pool::Settlement(id), tech, "from newcomers who carried it");
        }
    }
}

fn share_by_radio(world: &mut World) {
    let linked: Vec<u32> = world.settlements.iter().filter(|s| s.knowledge.known.has(Tech::Radio)).map(|s| s.id).collect();
    if linked.len() < 2 {
        return;
    }
    let shared = world
        .settlements
        .iter()
        .filter(|s| linked.contains(&s.id))
        .fold(TechSet::default(), |all, s| all.union(s.knowledge.known));
    for id in linked {
        for tech in shared.techs() {
            learn_in(world, Pool::Settlement(id), tech, "over the radio");
        }
    }
}

fn record_libraries(world: &mut World) {
    let scholar_counts: Vec<(u32, u32)> = world
        .settlements
        .iter()
        .filter(|s| s.knowledge.known.has(Tech::Writing))
        .map(|s| {
            let scholars = world
                .citizens
                .iter()
                .filter(|c| c.alive && c.settlement == Some(s.id) && c.occupation == Occupation::Scholar)
                .count() as u32;
            (s.id, scholars.min(3))
        })
        .collect();
    for (id, scholars) in scholar_counts {
        if scholars == 0 {
            continue;
        }
        let Some(index) = world.settlement_index(id) else {
            continue;
        };
        let settlement = &mut world.settlements[index];
        settlement.records += scholars;
        let known = settlement.knowledge.known.techs();
        let Some(next) = known.into_iter().find(|t| !settlement.library_techs.contains(t)) else {
            settlement.recording = 0.0;
            continue;
        };
        settlement.recording += scholars as f32;
        if settlement.recording >= LIBRARY_DAYS_PER_TECH {
            settlement.recording -= LIBRARY_DAYS_PER_TECH;
            settlement.library_techs.push(next);
        }
    }
}

fn apply_skill_limits(world: &mut World) {
    let tpy = u64::from(world.config.ticks_per_year);
    let new_year = world.tick % tpy < 24;
    for settlement in world.settlements.iter_mut() {
        if new_year && settlement.knowledge.known.has(Tech::Writing) {
            for value in settlement.skill_ceiling.iter_mut() {
                *value = (*value + 10.0).min(100.0);
            }
        }
    }
    let ceilings: Vec<(u32, [f32; 10])> = world.settlements.iter().map(|s| (s.id, s.skill_ceiling)).collect();
    for citizen in world.citizens.iter_mut() {
        if !citizen.alive {
            continue;
        }
        if citizen.known.has(Tech::Writing) {
            citizen.skills.lift_limits();
        } else {
            citizen.skills.apprentice_limits();
        }
        if let Some(ceiling) = citizen.settlement.and_then(|sid| ceilings.iter().find(|(id, _)| *id == sid)).map(|(_, c)| c) {
            citizen.skills.cap_limits(ceiling);
        }
    }
}

pub(crate) fn held_by_library(world: &World, settlement: u32, tech: Tech) -> bool {
    world.settlement(settlement).is_some_and(|s| s.library_techs.contains(&tech)) || crate::crafts::held_by_epic(world, settlement, tech)
}

fn helpers(world: &World, pool: Pool, tech: Tech, inventor: u32) -> Vec<String> {
    let tpy = world.config.ticks_per_year;
    knowledge(world, pool)
        .map(|k| k.contributors(tech))
        .unwrap_or_default()
        .into_iter()
        .filter(|c| c.id != inventor)
        .filter_map(|c| world.citizen_index(c.id))
        .filter(|&i| world.citizens[i].alive && world.citizens[i].age_years(tpy) >= ADULT_AGE)
        .take(2)
        .map(|i| world.citizens[i].name.clone())
        .collect()
}

fn decay(world: &mut World) {
    let tpy = u64::from(world.config.ticks_per_year);
    let days_per_year = (tpy / 24).max(1) as u16;
    let tick = world.tick;
    let ids: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    for id in ids {
        let members = pool_members(world, Pool::Settlement(id));
        let Some(index) = world.settlement_index(id) else {
            continue;
        };
        let known = world.settlements[index].knowledge.known.techs();
        let mut lost: Vec<Tech> = Vec::new();
        for tech in known {
            let since = world.settlements[index].knowledge.since[tech as usize];
            if tick.saturating_sub(since) < 2 * tpy {
                continue;
            }
            let needed = tech.practitioners_needed();
            let skill = tech.linked_skill();
            let practitioners =
                members.iter().filter(|&&i| world.citizens[i].skills.get(skill) >= PRACTITIONER_SKILL).take(needed).count();
            let knowledge = &mut world.settlements[index].knowledge;
            if practitioners >= needed {
                knowledge.deficit[tech as usize] = 0;
                continue;
            }
            knowledge.deficit[tech as usize] = knowledge.deficit[tech as usize].saturating_add(1);
            if knowledge.deficit[tech as usize] >= days_per_year && !held_by_library(world, id, tech) {
                lost.push(tech);
            }
        }
        for tech in lost {
            forget_in(world, id, tech);
        }
    }
}

fn forget_in(world: &mut World, settlement: u32, tech: Tech) {
    let Some(index) = world.settlement_index(settlement) else {
        return;
    };
    world.settlements[index].knowledge.forget(tech);
    for member in pool_members(world, Pool::Settlement(settlement)) {
        world.citizens[member].known.remove(tech);
    }
    let name = world.settlements[index].name.clone();
    let center = world.settlements[index].center;
    let text = format!("{name} forgot {tech:?}: too few practitioners kept the knowledge alive");
    world.log(EventKind::TechLost, text, Vec::new(), center);
}

pub(crate) fn refresh_union(world: &mut World) {
    let living = world.citizens.iter().filter(|c| c.alive).fold(TechSet::default(), |all, c| all.union(c.known));
    let union = world.settlements.iter().fold(living, |all, s| all.union(s.knowledge.known));
    for tech in TECH_ORDER {
        if union.has(tech) && !world.tech.has(tech) {
            add_to_union(world, tech);
        }
    }
    let lost: Vec<Tech> = world.tech.known.iter().copied().filter(|tech| !union.has(*tech)).collect();
    for tech in lost {
        lose(world, tech);
    }
}

pub(crate) fn lose(world: &mut World, tech: Tech) {
    let era_before = world.tech.era();
    world.tech.known.retain(|t| *t != tech);
    let text = format!("{tech:?} was lost everywhere: too few practitioners kept the knowledge alive");
    world.log(EventKind::TechLost, text.clone(), Vec::new(), world.map_center());
    chronicle::record(world, format!("{tech:?} lost"), text);
    let era_after = world.tech.era();
    if era_after < era_before {
        let text = format!("The civilization fell back to the {}", era_after.label());
        chronicle::record(world, text.clone(), text);
    }
}

pub(crate) fn grant(world: &mut World, tech: Tech) {
    for pre in tech.prerequisites() {
        grant(world, *pre);
    }
    if world.tech.has(tech) && world.settlements.iter().all(|s| s.knowledge.known.has(tech)) {
        return;
    }
    let tick = world.tick;
    for settlement in world.settlements.iter_mut() {
        settlement.knowledge.learn(tech, tick);
    }
    if world.tech.bands.len() < world.bands.len().max(1) {
        world.tech.bands.resize(world.bands.len().max(1), Knowledge::default());
    }
    for band in world.tech.bands.iter_mut() {
        band.learn(tech, tick);
    }
    for citizen in world.citizens.iter_mut().filter(|c| c.alive) {
        citizen.known.insert(tech);
    }
    if !world.tech.has(tech) {
        let text = format!("Discovery: {tech:?} - {}", tech.blurb());
        world.log(EventKind::Discovery, text, Vec::new(), world.map_center());
        add_to_union(world, tech);
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TechProgress {
    pub tech: Tech,
    pub fraction: f32,
    pub leader: Option<u32>,
}

pub(crate) fn progress_view(knowledge: &Knowledge, sailing: bool) -> Vec<TechProgress> {
    TECH_ORDER
        .iter()
        .copied()
        .filter(|tech| !knowledge.known.has(*tech) && (sailing || *tech != Tech::Sailing))
        .filter(|tech| knowledge.fraction(*tech) >= 0.001)
        .map(|tech| TechProgress {
            tech,
            fraction: (knowledge.fraction(tech) * 1000.0).round() / 1000.0,
            leader: knowledge.contributors(tech).first().map(|c| c.id),
        })
        .collect()
}

pub(crate) fn best_fraction(world: &World, tech: Tech) -> f32 {
    let settlements = world.settlements.iter().map(|s| s.knowledge.fraction(tech));
    let bands = world.tech.bands.iter().map(|k| k.fraction(tech));
    settlements.chain(bands).fold(0.0, f32::max)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::earth::MapKind;
    use crate::world::Config;

    fn settled_world(map: MapKind) -> World {
        let mut world = World::new(Config { seed: 42, map, ..Config::default() });
        while world.settlements.len() < 2 && world.tick < 720 * 10 {
            world.step_n(24);
        }
        assert!(world.settlements.len() >= 2, "need two settlements");
        world
    }

    fn daily_tick(world: &mut World) {
        while world.tick % 24 != 7 {
            world.step();
        }
        world.step();
    }

    #[test]
    fn settlements_discover_on_their_own() {
        let mut world = settled_world(MapKind::Island);
        let (a, b) = (world.settlements[0].id, world.settlements[1].id);
        world.settlements[0].knowledge.progress[Tech::Tools as usize] = Tech::Tools.cost();
        world.settlements[1].knowledge.progress[Tech::Tools as usize] = 0.0;
        run(&mut world);
        assert!(world.settlement(a).unwrap().knowledge.known.has(Tech::Tools));
        assert!(!world.settlement(b).unwrap().knowledge.known.has(Tech::Tools));
        assert!(pool_members(&world, Pool::Settlement(a)).iter().all(|&i| world.citizens[i].known.has(Tech::Tools)));
        assert!(pool_members(&world, Pool::Settlement(b)).iter().all(|&i| !world.citizens[i].known.has(Tech::Tools)));
        assert!(world.tech.has(Tech::Tools), "the world view is the union");
        let frame = world.snapshot();
        let view = frame.settlements.iter().find(|s| s.id == a).unwrap();
        assert!(view.known.contains(&Tech::Tools));
        assert!(frame.events.iter().any(|e| e.kind == EventKind::Discovery));
    }

    #[test]
    fn credit_goes_to_the_top_adult_contributor_and_names_the_deed() {
        let mut world = settled_world(MapKind::Island);
        let id = world.settlements[0].id;
        let members = pool_members(&world, Pool::Settlement(id));
        let tpy = world.config.ticks_per_year;
        let adult = members.iter().copied().find(|&i| world.citizens[i].is_adult(tpy)).unwrap();
        let adult_id = world.citizens[adult].id;
        world.citizens[adult].age_ticks = 30 * u64::from(tpy);
        let child_id = world.next_citizen_id + 50;
        for _ in 0..212 {
            contribute(&mut world, adult, Activity::Gather, 0.001);
        }
        world.settlements[0].knowledge.credit(Tech::Tools, child_id, 1000.0, Activity::Gather);
        world.settlements[0].knowledge.progress[Tech::Tools as usize] = Tech::Tools.cost();
        world.frame();
        run(&mut world);
        let events = world.frame().events;
        let discovery = events.iter().find(|e| e.kind == EventKind::Discovery).expect("discovery event");
        assert_eq!(discovery.citizens, vec![adult_id]);
        assert!(discovery.text.contains("after 212 hours of foraging"), "{}", discovery.text);
    }

    #[test]
    fn soft_prerequisites_slow_progress_to_a_quarter() {
        let mut blocked = Knowledge::default();
        let mut open = Knowledge::default();
        open.learn(Tech::Tools, 0);
        let mut world = settled_world(MapKind::Island);
        let index = pool_members(&world, Pool::Settlement(world.settlements[0].id))[0];
        world.settlements[0].knowledge = blocked.clone();
        contribute(&mut world, index, Activity::Gather, 1.0);
        blocked = world.settlements[0].knowledge.clone();
        world.settlements[0].knowledge = open.clone();
        contribute(&mut world, index, Activity::Gather, 1.0);
        open = world.settlements[0].knowledge.clone();
        let start = start_gain(&world);
        let ratio = (blocked.progress[Tech::Agriculture as usize] / Knowledge::default().knowledge_gain(start))
            / (open.progress[Tech::Agriculture as usize] / open.knowledge_gain(start));
        assert!((ratio - TUNING.unmet_rate).abs() < 1e-3, "ratio {ratio}");
    }

    #[test]
    fn two_settled_carriers_teach_their_new_home() {
        let mut world = settled_world(MapKind::Island);
        let id = world.settlements[0].id;
        let members = pool_members(&world, Pool::Settlement(id));
        assert!(members.len() >= 2);
        world.settlements[0].knowledge = Knowledge::default();
        for &i in &members {
            world.citizens[i].known = TechSet::default();
        }
        let carriers = &members[..2];
        let settle = TUNING.carrier_days * 24;
        world.citizens[carriers[0]].known.insert(Tech::Pottery);
        world.citizens[carriers[0]].skills.set(SkillKind::Farming, 45.0);
        world.citizens[carriers[0]].home_since = 0;
        world.citizens[carriers[0]].known_home = Some(id);
        world.tick = world.tick.max(settle + 24);
        learn_from_carriers(&mut world);
        assert!(!world.settlement(id).unwrap().knowledge.known.has(Tech::Pottery), "one carrier is not enough");
        world.citizens[carriers[1]].known.insert(Tech::Pottery);
        world.citizens[carriers[1]].skills.set(SkillKind::Farming, 45.0);
        world.citizens[carriers[1]].home_since = world.tick - 24;
        world.citizens[carriers[1]].known_home = Some(id);
        learn_from_carriers(&mut world);
        assert!(!world.settlement(id).unwrap().knowledge.known.has(Tech::Pottery), "the second carrier arrived too recently");
        world.citizens[carriers[1]].home_since = 0;
        learn_from_carriers(&mut world);
        assert!(world.settlement(id).unwrap().knowledge.known.has(Tech::Pottery));
        assert!(members.iter().all(|&i| world.citizens[i].known.has(Tech::Pottery)));
    }

    #[test]
    fn trade_teaching_and_marriage_spread_a_share_of_the_cost() {
        let mut world = settled_world(MapKind::Island);
        let (a, b) = (world.settlements[0].id, world.settlements[1].id);
        world.settlements[0].knowledge = Knowledge::default();
        world.settlements[1].knowledge = Knowledge::default();
        world.settlements[1].knowledge.learn(Tech::Tools, 0);
        let from = world.settlement(b).unwrap().knowledge.known;
        spread(&mut world, Pool::Settlement(a), from, TUNING.trade_share, None);
        let progress = world.settlement(a).unwrap().knowledge.progress[Tech::Tools as usize];
        assert!((progress - Tech::Tools.cost() * 0.08).abs() < 1e-4);
        spread(&mut world, Pool::Settlement(a), from, TUNING.teach_share, Some(SkillKind::Mining));
        let progress = world.settlement(a).unwrap().knowledge.progress[Tech::Tools as usize];
        assert!((progress - Tech::Tools.cost() * 0.11).abs() < 1e-4, "a skill with no linked tech falls back to any tech");
    }

    #[test]
    fn forgetting_is_local() {
        let mut world = settled_world(MapKind::Island);
        let (a, b) = (world.settlements[0].id, world.settlements[1].id);
        world.tick += 3 * u64::from(world.config.ticks_per_year);
        for index in 0..2 {
            world.settlements[index].knowledge.learn(Tech::Bronze, 0);
            world.settlements[index].library_techs.clear();
        }
        for i in pool_members(&world, Pool::Settlement(a)) {
            world.citizens[i].skills.set(SkillKind::Mining, 10.0);
        }
        let b_members = pool_members(&world, Pool::Settlement(b));
        assert!(b_members.len() >= 3);
        for &i in b_members.iter().take(3) {
            world.citizens[i].skills.set(SkillKind::Mining, 60.0);
        }
        for _ in 0..30 {
            decay(&mut world);
        }
        assert!(!world.settlement(a).unwrap().knowledge.known.has(Tech::Bronze));
        assert!(world.settlement(b).unwrap().knowledge.known.has(Tech::Bronze));
    }

    #[test]
    fn radio_shares_knowledge_at_once() {
        let mut world = settled_world(MapKind::Island);
        let b = world.settlements[1].id;
        world.settlements[0].knowledge.learn(Tech::Radio, 0);
        world.settlements[0].knowledge.learn(Tech::Writing, 0);
        world.settlements[1].knowledge.learn(Tech::Radio, 0);
        share_by_radio(&mut world);
        assert!(world.settlement(b).unwrap().knowledge.known.has(Tech::Writing));
    }

    #[test]
    fn sailing_belongs_to_the_walker() {
        let mut world = settled_world(MapKind::Earth);
        let alive: Vec<usize> = (0..world.citizens.len()).filter(|&i| world.citizens[i].alive).collect();
        for &i in &alive {
            world.citizens[i].known.remove(Tech::Sailing);
        }
        world.citizens[alive[0]].known.insert(Tech::Sailing);
        assert!(world.can_sail(alive[0]));
        assert!(!world.can_sail(alive[1]));
        daily_tick(&mut world);
        assert!(world.tech.has(Tech::Sailing) || !world.citizens[alive[0]].alive);
    }
}

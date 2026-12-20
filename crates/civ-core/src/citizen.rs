use std::collections::{BTreeMap, VecDeque};

use serde::{Deserialize, Serialize};

use crate::agent::{AgentAction, Item};
use crate::decide::Intent;
use crate::dna::{Body, Dna, GeneView};
use crate::events::Spoken;
use crate::tech::{Tech, TechSet};
use crate::genome::{Genome, PolicyWeights};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Sex {
    Female,
    Male,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Occupation {
    Gatherer,
    Farmer,
    Woodcutter,
    Miner,
    Builder,
    Scholar,
    Leader,
    Child,
    Elder,
    Translator,
    Priest,
    Merchant,
    Bard,
    Herder,
}

pub const OCCUPATIONS: [Occupation; 14] = [
    Occupation::Gatherer,
    Occupation::Farmer,
    Occupation::Woodcutter,
    Occupation::Miner,
    Occupation::Builder,
    Occupation::Scholar,
    Occupation::Leader,
    Occupation::Child,
    Occupation::Elder,
    Occupation::Translator,
    Occupation::Priest,
    Occupation::Merchant,
    Occupation::Bard,
    Occupation::Herder,
];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Goal {
    Idle,
    Wander,
    Explore,
    Gather,
    Eat,
    Rest,
    Chop,
    Mine,
    Till,
    Plant,
    Harvest,
    Build,
    Deposit,
    Withdraw,
    Socialise,
    Teach,
    Research,
    Migrate,
    GoHome,
    MoveTo,
    Give,
}

pub const GOALS: [Goal; 21] = [
    Goal::Idle,
    Goal::Wander,
    Goal::Explore,
    Goal::Gather,
    Goal::Eat,
    Goal::Rest,
    Goal::Chop,
    Goal::Mine,
    Goal::Till,
    Goal::Plant,
    Goal::Harvest,
    Goal::Build,
    Goal::Deposit,
    Goal::Withdraw,
    Goal::Socialise,
    Goal::Teach,
    Goal::Research,
    Goal::Migrate,
    Goal::GoHome,
    Goal::MoveTo,
    Goal::Give,
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Controller {
    Rule,
    Agent { agent_id: u32 },
}

impl Serialize for Controller {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        match self {
            Controller::Rule => serializer.serialize_str("Rule"),
            Controller::Agent { agent_id } => {
                let mut state = serializer.serialize_struct("Controller", 2)?;
                state.serialize_field("type", "Agent")?;
                state.serialize_field("agent_id", agent_id)?;
                state.end()
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum ControllerRepr {
    Named(String),
    Tagged {
        #[serde(rename = "type")]
        kind: String,
        agent_id: u32,
    },
}

impl<'de> Deserialize<'de> for Controller {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Controller, D::Error> {
        match ControllerRepr::deserialize(deserializer)? {
            ControllerRepr::Named(name) if name == "Rule" => Ok(Controller::Rule),
            ControllerRepr::Tagged { kind, agent_id } if kind == "Agent" => Ok(Controller::Agent { agent_id }),
            _ => Err(serde::de::Error::custom("controller must be \"Rule\" or {\"type\":\"Agent\",\"agent_id\":n}")),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Personality {
    pub sociability: f32,
    pub ambition: f32,
    pub curiosity: f32,
    pub aggression: f32,
    pub generosity: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SkillKind {
    Gathering,
    Farming,
    Building,
    Woodcutting,
    Mining,
    Leadership,
    Research,
    Medicine,
    Trading,
    Teaching,
}

pub const SKILL_KINDS: [SkillKind; 10] = [
    SkillKind::Gathering,
    SkillKind::Farming,
    SkillKind::Building,
    SkillKind::Woodcutting,
    SkillKind::Mining,
    SkillKind::Leadership,
    SkillKind::Research,
    SkillKind::Medicine,
    SkillKind::Trading,
    SkillKind::Teaching,
];

impl SkillKind {
    pub fn name(self) -> &'static str {
        match self {
            SkillKind::Gathering => "gathering",
            SkillKind::Farming => "farming",
            SkillKind::Building => "building",
            SkillKind::Woodcutting => "woodcutting",
            SkillKind::Mining => "mining",
            SkillKind::Leadership => "leadership",
            SkillKind::Research => "research",
            SkillKind::Medicine => "medicine",
            SkillKind::Trading => "trading",
            SkillKind::Teaching => "teaching",
        }
    }

    pub fn parse(name: &str) -> Option<SkillKind> {
        SKILL_KINDS.iter().copied().find(|kind| kind.name() == name.trim().to_ascii_lowercase())
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Skills {
    values: [f32; 10],
    limits: [f32; 10],
}

impl Default for Skills {
    fn default() -> Skills {
        Skills { values: [0.0; 10], limits: [100.0; 10] }
    }
}

pub(crate) const PRACTICE_LIMIT: f32 = 50.0;

impl Skills {
    pub fn get(&self, kind: SkillKind) -> f32 {
        self.values[kind as usize]
    }

    pub fn set(&mut self, kind: SkillKind, value: f32) {
        self.values[kind as usize] = value.clamp(0.0, 100.0);
    }

    pub fn grow(&mut self, kind: SkillKind, amount: f32) {
        let index = kind as usize;
        let value = self.values[index];
        let limit = self.limits[index];
        if amount <= 0.0 || value >= limit {
            return;
        }
        self.values[index] = (value + amount).min(limit).clamp(0.0, 100.0);
    }

    pub fn learn(&mut self, kind: SkillKind, amount: f32, cap: f32) {
        let index = kind as usize;
        let value = self.values[index];
        if amount <= 0.0 || value >= cap {
            return;
        }
        let next = (value + amount).min(cap).clamp(0.0, 100.0);
        self.values[index] = next;
        if next > self.limits[index] {
            self.limits[index] = next;
        }
    }

    pub fn apprentice_limits(&mut self) {
        for index in 0..10 {
            self.limits[index] = PRACTICE_LIMIT.max(self.values[index]);
        }
    }

    pub fn lift_limits(&mut self) {
        self.limits = [100.0; 10];
    }

    pub fn cap_limits(&mut self, ceiling: &[f32; 10]) {
        for index in 0..10 {
            self.limits[index] = self.limits[index].min(ceiling[index].max(self.values[index]));
        }
    }

    pub fn add_all(&mut self, amount: f32) {
        for index in 0..10 {
            self.values[index] = (self.values[index] + amount).clamp(0.0, 100.0);
            if self.values[index] > self.limits[index] {
                self.limits[index] = self.values[index];
            }
        }
    }

    pub fn best(&self) -> SkillKind {
        let mut best = SkillKind::Gathering;
        for kind in SKILL_KINDS {
            if self.get(kind) > self.get(best) {
                best = kind;
            }
        }
        best
    }

    pub fn view(&self) -> SkillsView {
        let level = |kind: SkillKind| self.get(kind).round() as u8;
        SkillsView {
            gathering: level(SkillKind::Gathering),
            farming: level(SkillKind::Farming),
            building: level(SkillKind::Building),
            woodcutting: level(SkillKind::Woodcutting),
            mining: level(SkillKind::Mining),
            leadership: level(SkillKind::Leadership),
            research: level(SkillKind::Research),
            medicine: level(SkillKind::Medicine),
            trading: level(SkillKind::Trading),
            teaching: level(SkillKind::Teaching),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SkillsView {
    pub gathering: u8,
    pub farming: u8,
    pub building: u8,
    pub woodcutting: u8,
    pub mining: u8,
    pub leadership: u8,
    pub research: u8,
    pub medicine: u8,
    pub trading: u8,
    pub teaching: u8,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Inventory {
    pub food: u16,
    pub wood: u16,
    pub stone: u16,
}

pub(crate) const FOOD_CAP: u16 = 30;
pub(crate) const WOOD_CAP: u16 = 30;
pub(crate) const STONE_CAP: u16 = 24;
pub(crate) const MEMORY_CAPACITY: usize = 12;
pub(crate) const ADULT_AGE: u32 = 14;
pub(crate) const ELDER_AGE: u32 = 60;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum MemoryKind {
    Ate,
    Gathered,
    Worked,
    Built,
    Talked,
    Paired,
    Born,
    ChildBorn,
    Bereaved,
    Migrated,
    Discovered,
    Starving,
    Cold,
    Sick,
    Blessed,
    Heard,
    Taught,
    Learned,
    Traded,
    Led,
    Moved,
    Gift,
    Rivalry,
    Arrived,
    Settled,
    Proposed,
    Voted,
    Answered,
    Directive,
    Infected,
    Recovered,
    Raided,
    Exiled,
    Festival,
    Faction,
    Reincarnated,
    Stole,
    Culture,
    Family,
    Guild,
    Inherited,
    Feud,
    Prophecy,
    Remembered,
    Faith,
    War,
    Craft,
    Disaster,
    Herd,
    Contact,
    Letter,
    Diary,
    Dream,
    Oracle,
    Institution,
    Passport,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Memory {
    pub tick: u64,
    pub kind: MemoryKind,
    pub text: String,
    #[serde(skip)]
    pub(crate) spoken: Option<Spoken>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Harm {
    Unknown,
    Starvation,
    Cold,
    OldAge,
    Sickness,
    Meteor,
    Plague,
    Raid,
    Flood,
    Fire,
    Quake,
    War,
    Fever,
}

impl Harm {
    pub fn cause(self) -> &'static str {
        match self {
            Harm::Unknown => "of unknown causes",
            Harm::Starvation => "of starvation",
            Harm::Cold => "of cold",
            Harm::OldAge => "of old age",
            Harm::Sickness => "of sickness",
            Harm::Meteor => "in the meteor strike",
            Harm::Plague => "of the plague",
            Harm::Raid => "in a raid",
            Harm::Flood => "in the flood",
            Harm::Fire => "in the fire",
            Harm::Quake => "when the earth shook",
            Harm::War => "in battle",
            Harm::Fever => "of fever",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Relationship {
    pub id: u32,
    pub name: String,
    pub affinity: i8,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Point {
    pub x: u16,
    pub y: u16,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Faction {
    Prophet,
    Contrarian,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CitizenDetail {
    pub id: u32,
    pub name: String,
    pub age: u32,
    pub sex: Sex,
    pub health: u8,
    pub energy: u8,
    pub hunger: u8,
    pub warmth: u8,
    pub personality: Personality,
    pub skills: SkillsView,
    pub inventory: Inventory,
    pub relationships: Vec<Relationship>,
    pub memories: Vec<Memory>,
    pub occupation: Occupation,
    pub goal: Goal,
    pub home: Option<u32>,
    pub settlement: Option<u32>,
    pub x: u16,
    pub y: u16,
    pub path: Vec<Point>,
    pub controller: Controller,
    pub alive: bool,
    pub partner: Option<u32>,
    pub parents: Vec<u32>,
    pub pregnant: bool,
    pub genome: Genome,
    pub faction: Option<Faction>,
    pub grievance: u8,
    pub exiled_until: Option<u64>,
    pub lineage: Vec<u32>,
    pub infected: bool,
    pub dna: Vec<GeneView>,
    pub mark: u8,
    pub gene_policy: PolicyWeights,
    pub culture: PolicyWeights,
    pub body: Body,
    pub known: Vec<Tech>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub house: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub house_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub master: Option<u32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub apprentices: Vec<u32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rivals: Vec<u32>,
}

#[derive(Clone, Debug)]
pub(crate) struct Citizen {
    pub id: u32,
    pub name: String,
    pub sex: Sex,
    pub age_ticks: u64,
    pub health: f32,
    pub energy: f32,
    pub hunger: f32,
    pub warmth: f32,
    pub personality: Personality,
    pub skills: Skills,
    pub inventory: Inventory,
    pub relationships: BTreeMap<u32, i8>,
    pub memories: VecDeque<Memory>,
    pub occupation: Occupation,
    pub goal: Goal,
    pub home: Option<u32>,
    pub settlement: Option<u32>,
    pub x: u16,
    pub y: u16,
    pub path: Vec<(u16, u16)>,
    pub target: Option<(u16, u16)>,
    pub target_citizen: Option<u32>,
    pub work: f32,
    pub work_ticks: u16,
    pub want: u16,
    pub cargo: [u16; 3],
    pub give: Option<(Item, u16)>,
    pub teach_skill: Option<SkillKind>,
    pub controller: Controller,
    pub alive: bool,
    pub partner: Option<u32>,
    pub parents: Vec<u32>,
    pub pregnant_until: Option<u64>,
    pub pregnancy_father: Option<u32>,
    pub last_birth_tick: Option<u64>,
    pub pending: Option<AgentAction>,
    pub last_agent_tick: u64,
    pub agent_auto: bool,
    pub died_tick: Option<u64>,
    pub harm: Harm,
    pub starving_noted: bool,
    pub settler_target: Option<(u16, u16)>,
    pub weights: PolicyWeights,
    pub taught: BTreeMap<u32, u16>,
    pub faction: Option<Faction>,
    pub grievance: f32,
    pub exiled_from: Option<u32>,
    pub exiled_until: Option<u64>,
    pub lineage: Vec<u32>,
    pub infected_until: Option<u64>,
    pub origin: Option<(u32, bool)>,
    pub joined_settlement: Option<u32>,
    pub agent_day: u64,
    pub agent_given: u16,
    pub agent_answers: u8,
    pub agent_breach_day: Option<u64>,
    pub agent_dormant: bool,
    pub agent_outcome: Option<crate::agent::AgentOutcome>,
    pub last_step: (i8, i8),
    pub intent: Option<Intent>,
    pub hunger_alarm: bool,
    pub cold_alarm: bool,
    pub tired_alarm: bool,
    pub hailed_by: Option<u32>,
    pub settler_since: Option<u64>,
    pub dna: Dna,
    pub body: Body,
    pub mark: u8,
    pub gene_weights: PolicyWeights,
    pub culture: PolicyWeights,
    pub band: u8,
    pub known: TechSet,
    pub known_home: Option<u32>,
    pub home_since: u64,
    pub house: Option<u32>,
    pub master: Option<u32>,
}

impl Citizen {
    pub fn remember(&mut self, tick: u64, kind: MemoryKind, text: String) {
        self.record(Memory { tick, kind, text, spoken: None });
    }

    pub fn remember_spoken(&mut self, tick: u64, kind: MemoryKind, text: String, spoken: Spoken) {
        self.record(Memory { tick, kind, text, spoken: Some(spoken) });
    }

    pub(crate) fn scrub_name(&mut self, name: &str, with: &str) {
        for memory in self.memories.iter_mut() {
            crate::events::scrub_spoken(&mut memory.text, &mut memory.spoken, name, with);
        }
    }

    pub fn withdraw_words(&mut self, agent: u32) {
        for memory in self.memories.iter_mut() {
            if let Some(spoken) = memory.spoken.take_if(|spoken| spoken.agent == agent) {
                spoken.withdraw(&mut memory.text);
            }
        }
    }

    fn record(&mut self, memory: Memory) {
        self.memories.push_back(memory);
        while self.memories.len() > MEMORY_CAPACITY {
            self.memories.pop_front();
        }
    }

    pub fn age_years(&self, ticks_per_year: u32) -> u32 {
        (self.age_ticks / u64::from(ticks_per_year.max(1))) as u32
    }

    pub fn is_adult(&self, ticks_per_year: u32) -> bool {
        self.age_years(ticks_per_year) >= ADULT_AGE
    }

    pub fn affinity(&self, other: u32) -> i8 {
        self.relationships.get(&other).copied().unwrap_or(0)
    }

    pub fn adjust_affinity(&mut self, other: u32, delta: i32) {
        if other == self.id {
            return;
        }
        let current = i32::from(self.affinity(other));
        let next = (current + delta).clamp(-100, 100) as i8;
        self.relationships.insert(other, next);
    }

    pub fn is_agent(&self) -> bool {
        matches!(self.controller, Controller::Agent { .. })
    }

    pub fn position(&self) -> (u16, u16) {
        (self.x, self.y)
    }

    pub fn genome(&self) -> Genome {
        Genome::from_parts(&self.personality, self.weights)
    }

    pub fn adopt_culture(&mut self, culture: PolicyWeights) {
        self.culture = culture;
        self.weights = crate::dna::decision_weights(&self.gene_weights, &self.culture);
    }

    pub fn infected(&self, tick: u64) -> bool {
        self.infected_until.is_some_and(|until| until > tick)
    }

    pub fn exiled_from_settlement(&self, settlement: u32, tick: u64) -> bool {
        self.exiled_from == Some(settlement) && self.exiled_until.is_some_and(|until| until > tick)
    }
}

pub(crate) fn chebyshev(a: (u16, u16), b: (u16, u16)) -> i32 {
    let dx = (i32::from(a.0) - i32::from(b.0)).abs();
    let dy = (i32::from(a.1) - i32::from(b.1)).abs();
    dx.max(dy)
}

pub(crate) fn round2(value: f32) -> f32 {
    (value * 100.0).round() / 100.0
}

pub(crate) fn percent(value: f32) -> u8 {
    value.clamp(0.0, 100.0).round() as u8
}

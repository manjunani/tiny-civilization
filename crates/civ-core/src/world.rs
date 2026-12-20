use std::collections::{BTreeMap, VecDeque};

use serde::{Deserialize, Serialize};

use crate::act;
use crate::agent::{self, AgentAction, AgentOutcome, Observation};
use crate::chronicle::{self, Chronicle, ChronicleEntry, EraTracker, Recap};
use crate::contact::{self, ContactMessage};
use crate::cosmos::{self, BodyTable, Cosmos, CosmosView, KardashevView, UniverseParent, UniverseSummary};
use crate::citizen::{
    ADULT_AGE, Citizen, CitizenDetail, Controller, ELDER_AGE, Goal, Harm, Inventory, MemoryKind, Occupation, Personality,
    Point, Relationship, SKILL_KINDS, Sex, SkillKind, Skills, chebyshev, percent, round2,
};
use crate::decide;
use crate::directive::{self, ActiveDirective, Directive, DirectiveState};
use crate::dna::{self, Dna};
use crate::earth::{self, Area, Cradle, EARTH_HEIGHT, EARTH_WIDTH, MapKind, WEATHER_CELLS};
use crate::environment::{self, LocalSeason, Season, Weather};
use crate::events::{Drama, EraSummary, Event, EventKind, EventLog};
use crate::houses::HouseView;
use crate::lore::{self, Lore};
use crate::memorial::{GraveView, RuinView, StoneView};
use crate::prophecy::ProphecyView;
use crate::rivalry::RivalryView;
use crate::wonders::WonderView;
use crate::genealogy::{
    self, AlleleHistory, AlleleQuery, AlleleRow, GeneOverlayEntry, GeneOverlayQuery, Genealogy, GenealogyQuery, GenealogyRecord,
    GenealogyView,
};
use crate::ladder::{self, Ladder};
use crate::machine::{self, EscapeRoute, Machine, MachineView};
use crate::needs;
use crate::net::{self, NetQuestionView, NetStatus, Question, QuestionState};
use crate::pathfind::Pathfinder;
use crate::rng::Rng;
use crate::scenario::{self, ScenarioKind, ScenarioState, ScenarioStatus};
use crate::settlement::{self, Building, BuildingKind, Settlement, SettlementView, settlement_view};
use crate::shocks::{self, ShockState, ShockView};
use crate::social;
use crate::society;
use crate::tech::{self, Era, Tech, Technology};
use crate::terrain::{self, Grid, TerrainView, TileChange, TileKind};
use crate::trace::{TraceQuery, TraceQueryResult, TraceStats, TraceStatsQuery, Tracer};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Mode {
    #[default]
    Freedom,
    Directive,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Config {
    pub seed: u64,
    pub width: u16,
    pub height: u16,
    pub citizens: u16,
    pub ticks_per_year: u32,
    pub mode: Mode,
    pub scenario: Option<ScenarioKind>,
    pub firewall: u8,
    pub map: MapKind,
    pub start: Option<Cradle>,
    pub mutation_per_10k: u16,
    pub auto_eons: bool,
    pub citizen_budget: Option<u16>,
}

impl Default for Config {
    fn default() -> Config {
        Config {
            seed: 42,
            width: 96,
            height: 64,
            citizens: 40,
            ticks_per_year: 720,
            mode: Mode::Freedom,
            scenario: None,
            firewall: 0,
            map: MapKind::Island,
            start: None,
            mutation_per_10k: dna::DEFAULT_MUTATION_PER_10K,
            auto_eons: true,
            citizen_budget: None,
        }
    }
}

impl Config {
    fn sanitized(self) -> Config {
        let mode = if self.scenario.is_some() { Mode::Directive } else { self.mode };
        let (width, height) = match self.map {
            MapKind::Island => (self.width.clamp(32, 256), self.height.clamp(32, 256)),
            MapKind::Earth => (EARTH_WIDTH, EARTH_HEIGHT),
        };
        Config {
            seed: self.seed,
            width,
            height,
            citizens: self.citizens.clamp(1, 200),
            ticks_per_year: self.ticks_per_year.clamp(96, 100_000),
            mode,
            scenario: self.scenario,
            firewall: self.firewall.min(100),
            map: self.map,
            start: self.start,
            mutation_per_10k: self.mutation_per_10k.min(10_000),
            auto_eons: self.auto_eons,
            citizen_budget: self.citizen_budget.map(|budget| budget.max(self.citizens.clamp(1, 200))),
        }
    }

    pub fn directive_mode(self) -> Config {
        Config { mode: Mode::Directive, ..self }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct HeadlessResult {
    pub seed: u64,
    pub max_rung: u8,
    pub escape_tick: Option<u64>,
    pub population: u32,
    pub era: Era,
    pub escape_route: Option<EscapeRoute>,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Counters {
    pub starvation_deaths: u32,
    pub sickness_deaths: u32,
    pub conflict_deaths: u32,
    pub last_conflict_death: Option<u64>,
    pub trades: u32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct MovementStats {
    pub decisions: u64,
    pub citizen_ticks: u64,
    pub steps: u64,
    pub reversals: u64,
}

impl MovementStats {
    pub fn decisions_per_citizen_day(&self) -> f64 {
        self.decisions as f64 * 24.0 / self.citizen_ticks.max(1) as f64
    }

    pub fn reversal_share(&self) -> f64 {
        self.reversals as f64 / self.steps.max(1) as f64
    }

    pub fn reversals_per_citizen_day(&self) -> f64 {
        self.reversals as f64 * 24.0 / self.citizen_ticks.max(1) as f64
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CitizenView {
    pub id: u32,
    pub name: String,
    pub x: u16,
    pub y: u16,
    pub occupation: Occupation,
    pub goal: Goal,
    pub health: u8,
    pub hunger: u8,
    pub energy: u8,
    pub age: u32,
    pub settlement: Option<u32>,
    pub agent: bool,
    pub mark: u8,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub dormant: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub house: Option<u32>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub sick: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Stats {
    pub population: u32,
    pub births: u32,
    pub deaths: u32,
    pub food_total: u32,
    pub houses: u32,
    pub technologies: Vec<Tech>,
    pub agents: u32,
    pub era: Era,
    pub escape_rung: u8,
    pub max_rung: u8,
    pub escape_tick: Option<u64>,
    pub scenario: Option<ScenarioKind>,
    pub scenario_status: Option<ScenarioStatus>,
    pub mode: Mode,
    pub firewall: u8,
    pub handshake_days: u32,
    pub net_answers: u32,
    pub escape_route: Option<EscapeRoute>,
    pub machine: Option<MachineView>,
    #[serde(default)]
    pub dormant_agents: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Frame {
    pub tick: u64,
    pub day: u64,
    pub season: Season,
    pub year: u64,
    pub weather: Weather,
    pub citizens: Vec<CitizenView>,
    pub buildings: Vec<Building>,
    pub settlements: Vec<SettlementView>,
    pub tile_changes: Vec<TileChange>,
    pub stats: Stats,
    pub events: Vec<Event>,
    pub directives: Vec<ActiveDirective>,
    pub shock: Option<ShockView>,
    pub net_questions: Vec<NetQuestionView>,
    #[serde(default)]
    pub net_status: NetStatus,
    pub weather_cells: Vec<Weather>,
    pub local_season: LocalSeason,
    pub sim_version: u32,
    pub contact: Vec<ContactMessage>,
    pub kardashev: KardashevView,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub wonders: Vec<WonderView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub houses: Vec<HouseView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rivalries: Vec<RivalryView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub prophecies: Vec<ProphecyView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub graves: Vec<GraveView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub stones: Vec<StoneView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub ruins: Vec<RuinView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub religions: Vec<crate::faith::ReligionView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub caravans: Vec<crate::commerce::CaravanView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub roads: Vec<[u16; 2]>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub ties: Vec<crate::diplomacy::TieView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub leagues: Vec<crate::diplomacy::LeagueView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub herds: Vec<crate::herds::HerdView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hazards: Vec<crate::disasters::HazardView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub outbreaks: Vec<crate::outbreak::OutbreakView>,
    #[serde(default, skip_serializing_if = "crate::disasters::ClimateView::is_calm")]
    pub climate: crate::disasters::ClimateView,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cradle: Option<crate::herds::CradleView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub institutions: Vec<crate::saga::InstitutionView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub councils: Vec<crate::saga::CouncilView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub writings: Vec<crate::saga::WritingView>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub endings: Vec<crate::endings::EndingView>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub capsule: Option<crate::endings::CapsuleView>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scenario_brief: Option<crate::scenario::ScenarioBrief>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum SkyPower {
    Rain,
    ClearSkies,
    Harvest,
    Blessing,
    Festival,
    Meteor,
}

impl SkyPower {
    pub fn label(self) -> &'static str {
        match self {
            SkyPower::Rain => "rain",
            SkyPower::ClearSkies => "clear skies",
            SkyPower::Harvest => "a harvest from the sky",
            SkyPower::Blessing => "a blessing on the most tired",
            SkyPower::Festival => "a festival",
            SkyPower::Meteor => "a falling star",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum Command {
    DropFood { x: u16, y: u16, amount: u32 },
    SetWeather { weather: Weather },
    Blight { x: u16, y: u16, radius: u16 },
    Bless { citizen: u32 },
    SpawnCitizen { x: u16, y: u16 },
    Meteor { x: u16, y: u16 },
    Directive { settlement: Option<u32>, directive: Directive },
    GrantTech { tech: Tech },
    SetFirewall { value: u8 },
    EnterEons,
    SkyDecided { power: SkyPower, votes: u32, voters: u32 },
    OpenCapsule { capsule: crate::endings::Capsule },
}

pub(crate) struct SpawnSpec {
    pub position: (u16, u16),
    pub age_years: u32,
    pub parents: Vec<u32>,
    pub agent: Option<u32>,
}

const NAME_STARTS: [&str; 24] = [
    "Ka", "Mi", "To", "E", "Ra", "Lo", "Su", "Ba", "Ni", "Fe", "Do", "Ar", "Ve", "Ti", "Ma", "Jo", "Ha", "Li", "Ze", "O",
    "Ny", "Pe", "Ro", "Sa",
];
const NAME_SUFFIXES: [&str; 6] = ["the Younger", "the Third", "the Fourth", "the Fifth", "the Sixth", "the Seventh"];
const NAME_ENDS: [&str; 16] = ["ra", "n", "sa", "li", "m", "th", "ka", "r", "na", "do", "s", "la", "ve", "en", "ia", "ro"];

pub const SIM_VERSION: u32 = 5;
const AGENT_DRAMA: u8 = 15;
pub const FRAME_EVENT_LIMIT: usize = 200;
pub const SNAPSHOT_EVENT_LIMIT: usize = 50;

#[derive(Clone)]
pub struct World {
    pub(crate) config: Config,
    pub(crate) tick: u64,
    pub(crate) rng: Rng,
    pub(crate) grid: Grid,
    pub(crate) citizens: Vec<Citizen>,
    pub(crate) buildings: Vec<Building>,
    pub(crate) building_at: Vec<u32>,
    pub(crate) settlements: Vec<Settlement>,
    pub(crate) events: EventLog,
    pub(crate) tech: Technology,
    pub(crate) season: Season,
    pub(crate) weather: Weather,
    pub(crate) weather_hold: u32,
    pub(crate) agents: BTreeMap<u32, u32>,
    pub(crate) next_citizen_id: u32,
    pub(crate) next_building_id: u32,
    pub(crate) next_settlement_id: u32,
    pub(crate) next_directive_id: u32,
    pub(crate) next_question_id: u32,
    pub(crate) births: u32,
    pub(crate) deaths: u32,
    pub(crate) last_frame_event: u64,
    pub(crate) pathfinder: Pathfinder,
    pub(crate) claims: Vec<u64>,
    pub(crate) used_settlement_names: Vec<String>,
    pub(crate) wanderer_famine_season: Option<u64>,
    pub(crate) directives: Vec<DirectiveState>,
    pub(crate) questions: Vec<QuestionState>,
    pub(crate) explored: Vec<bool>,
    pub(crate) explored_count: usize,
    pub(crate) walkable_total: usize,
    pub(crate) rivalries_today: u32,
    pub(crate) ladder: Ladder,
    pub(crate) shock: Option<ShockState>,
    pub(crate) next_shock_tick: u64,
    pub(crate) scenario: Option<ScenarioState>,
    pub(crate) counters: Counters,
    pub(crate) chronicle: Chronicle,
    pub(crate) era_tracker: EraTracker,
    pub(crate) origin: (u16, u16),
    pub(crate) weather_cells: Vec<Weather>,
    pub(crate) bands: Vec<(u16, u16)>,
    pub(crate) movement: MovementStats,
    pub(crate) election_due: bool,
    pub(crate) trade_due: bool,
    pub(crate) tracer: Tracer,
    pub(crate) genealogy: Genealogy,
    pub(crate) allele_history: VecDeque<AlleleRow>,
    pub(crate) machine: Option<Machine>,
    pub(crate) contact: VecDeque<ContactMessage>,
    pub(crate) next_contact_id: u64,
    pub(crate) last_frame_contact: u64,
    pub(crate) cosmos: Cosmos,
    pub(crate) lore: Lore,
    pub(crate) realm: crate::realm::Realm,
    pub(crate) saga: crate::saga::Saga,
    pub(crate) endings: crate::endings::Endings,
    pub(crate) story: crate::story::StoryState,
}

const TRACE_FOLD_YEARS: u32 = 2;

impl World {
    pub fn new(config: Config) -> World {
        let config = config.sanitized();
        let grid = match config.map {
            MapKind::Island => terrain::generate(config.seed, config.width, config.height),
            MapKind::Earth => terrain::generate_earth(config.seed)
                .unwrap_or_else(|_| terrain::generate(config.seed, config.width, config.height)),
        };
        let earth_map = grid.map == MapKind::Earth;
        let origin = (grid.width / 2, grid.height / 2);
        let count = grid.tiles.len();
        let walkable_total = grid.walkable_count();
        let seed = config.seed;
        let mut world = World {
            rng: Rng::new(config.seed),
            config,
            tick: 0,
            grid,
            citizens: Vec::new(),
            buildings: Vec::new(),
            building_at: vec![0; count],
            settlements: Vec::new(),
            events: EventLog::default(),
            tech: Technology { sailing_enabled: earth_map, ..Technology::default() },
            season: Season::Spring,
            weather: Weather::Clear,
            weather_hold: 0,
            agents: BTreeMap::new(),
            next_citizen_id: 1,
            next_building_id: 1,
            next_settlement_id: 1,
            next_directive_id: 1,
            next_question_id: 1,
            births: 0,
            deaths: 0,
            last_frame_event: 0,
            pathfinder: Pathfinder::default(),
            claims: vec![u64::MAX; count],
            used_settlement_names: Vec::new(),
            wanderer_famine_season: None,
            directives: Vec::new(),
            questions: Vec::new(),
            explored: vec![false; count],
            explored_count: 0,
            walkable_total,
            rivalries_today: 0,
            ladder: Ladder::default(),
            shock: None,
            next_shock_tick: 0,
            scenario: None,
            counters: Counters::default(),
            chronicle: Chronicle::default(),
            era_tracker: EraTracker::new(),
            origin,
            weather_cells: vec![Weather::Clear; WEATHER_CELLS],
            bands: Vec::new(),
            movement: MovementStats::default(),
            election_due: false,
            trade_due: false,
            tracer: Tracer::new(seed),
            genealogy: Genealogy::default(),
            allele_history: VecDeque::new(),
            machine: None,
            contact: VecDeque::new(),
            next_contact_id: 0,
            last_frame_contact: 0,
            cosmos: Cosmos::new(seed),
            lore: Lore::default(),
            realm: crate::realm::Realm::default(),
            saga: crate::saga::Saga::default(),
            endings: crate::endings::Endings::default(),
            story: crate::story::StoryState::default(),
        };
        if earth_map {
            world.populate_earth();
        } else {
            world.populate();
        }
        settlement::assign_occupations(&mut world);
        directive::mark_explored(&mut world);
        shocks::schedule_next(&mut world);
        world.era_tracker.population_peak = world.living_count();
        genealogy::record_alleles(&mut world);
        let text = if earth_map {
            let plan = earth::start_plan(world.config.start, world.config.scenario);
            format!("{} people woke beside {}", world.living_count(), plan.label)
        } else {
            format!("{} people woke in an unnamed land", world.living_count())
        };
        chronicle::record(&mut world, "The beginning".to_string(), text);
        if let Some(kind) = world.config.scenario {
            scenario::setup(&mut world, kind);
        }
        world
    }

    pub fn headless(config: Config, years: u32) -> HeadlessResult {
        let mut world = World::new(config);
        let ticks = u64::from(years) * u64::from(world.config.ticks_per_year);
        while world.tick < ticks && !world.in_eons() {
            world.step_n(24);
            if world.living_count() == 0 {
                break;
            }
        }
        world.headless_result()
    }

    pub fn headless_result(&self) -> HeadlessResult {
        HeadlessResult {
            seed: self.config.seed,
            max_rung: self.ladder.max_rung,
            escape_tick: self.ladder.escape_tick,
            population: self.living_count(),
            era: self.tech.era(),
            escape_route: self.ladder.escape_route,
        }
    }

    pub fn machine(&self) -> Option<MachineView> {
        self.machine.as_ref().map(Machine::view)
    }

    pub fn escape_route(&self) -> Option<EscapeRoute> {
        self.ladder.escape_route
    }

    pub fn contact_since(&self, last_id: u64) -> Vec<ContactMessage> {
        contact::since(self, last_id)
    }

    pub fn chronicle(&self) -> Vec<ChronicleEntry> {
        self.chronicle.entries.iter().cloned().collect()
    }

    pub fn escape_rung(&self) -> u8 {
        self.ladder.rung
    }

    pub fn max_rung(&self) -> u8 {
        self.ladder.max_rung
    }

    pub fn escape_tick(&self) -> Option<u64> {
        self.ladder.escape_tick
    }

    pub fn movement_stats(&self) -> MovementStats {
        self.movement
    }

    pub fn step(&mut self) {
        if self.cosmos.in_eons() {
            return;
        }
        self.tick += 1;
        self.movement.citizen_ticks += u64::from(self.living_count());
        environment::update(self);
        needs::update(self);
        decide::run(self);
        act::run(self);
        social::run(self);
        settlement::run(self);
        directive::update(self);
        tech::run(self);
        tech::daily(self);
        ladder::update(self);
        if self.tick % 24 == 5 {
            machine::update(self);
        }
        if self.tick % 24 == 7 {
            cosmos::step_day(self);
        }
        net::update(self);
        shocks::update(self);
        shocks::recover(self);
        society::update(self);
        lore::update(self);
        crate::realm::update(self);
        scenario::update(self);
        settlement::migration_and_trade(self);
        if self.tick % 24 == 0 {
            self.trace_day();
            self.sync_genealogy();
        }
        if self.tick % u64::from(self.config.ticks_per_year) == 0 {
            genealogy::record_alleles(self);
        }
        if self.tick % 24 == 6 {
            settlement::assign_occupations(self);
        }
        if self.tick % 24 == 11 && self.tick % u64::from(self.config.ticks_per_year) < 24 {
            settlement::send_settlers(self);
        }
        social::population(self);
        chronicle::update(self);
        contact::update(self);
        crate::saga::update(self);
        crate::endings::update(self);
        crate::story::update(self);
    }

    fn trace_day(&mut self) {
        if !self.tracer.enabled {
            return;
        }
        let mut people: Vec<(u32, u32)> = Vec::new();
        for citizen in self.citizens.iter().filter(|c| c.alive) {
            let key = citizen.settlement.unwrap_or(0);
            match people.iter_mut().find(|(settlement, _)| *settlement == key) {
                Some(entry) => entry.1 += 1,
                None => people.push((key, 1)),
            }
        }
        let day = (self.tick / 24) as u32;
        let days_per_year = (self.config.ticks_per_year / 24).max(1);
        let dps = self.days_per_season();
        self.tracer.note_day(day, &people, dps, TRACE_FOLD_YEARS * days_per_year);
        let alive: Vec<u32> = self.citizens.iter().map(|c| c.id).collect();
        self.tracer.forget_missing(|id| alive.binary_search(&id).is_ok());
    }

    fn sync_genealogy(&mut self) {
        for citizen in self.citizens.iter().filter(|c| c.alive) {
            self.genealogy.moved(citizen.id, citizen.settlement);
        }
    }

    pub fn genealogy(&self, query: &GenealogyQuery) -> Option<GenealogyView> {
        genealogy::query(self, query)
    }

    pub fn genealogy_len(&self) -> usize {
        self.genealogy.len()
    }

    pub fn alleles(&self, query: &AlleleQuery) -> AlleleHistory {
        genealogy::allele_history(self, query)
    }

    pub fn gene_overlay(&self, query: &GeneOverlayQuery) -> Result<Vec<GeneOverlayEntry>, String> {
        genealogy::gene_overlay(self, query)
    }

    pub fn set_tracing(&mut self, enabled: bool) {
        self.tracer.enabled = enabled;
    }

    pub fn tracing(&self) -> bool {
        self.tracer.enabled
    }

    pub fn trace_pin(&mut self, citizen: u32) -> Result<(), String> {
        if self.citizen_index(citizen).is_none() {
            return Err(format!("no citizen {citizen}"));
        }
        self.tracer.pin(citizen)
    }

    pub fn trace_unpin(&mut self, citizen: u32) -> bool {
        self.tracer.unpin(citizen)
    }

    pub fn trace_pinned(&self) -> Vec<u32> {
        self.tracer.pinned().to_vec()
    }

    pub fn trace_query(&self, query: &TraceQuery) -> TraceQueryResult {
        self.tracer.query(query, |scope, id| match scope {
            crate::trace::Scope::Colony => self.cosmos.colony(id).map(|colony| colony.name.clone()),
            _ => self.citizen_index(id).map(|index| self.citizens[index].name.clone()),
        })
    }

    pub fn trace_stats(&self, query: &TraceStatsQuery) -> TraceStats {
        self.tracer.stats(query, 24, self.days_per_season())
    }

    pub fn state_hash(&self) -> u64 {
        let mut hash = StateHash::new();
        hash.u64(self.tick);
        hash.u64(self.rng.state());
        hash.u64(u64::from(self.births));
        hash.u64(u64::from(self.deaths));
        for citizen in &self.citizens {
            hash.u64(u64::from(citizen.id));
            hash.u64(u64::from(citizen.alive));
            hash.u64(u64::from(citizen.x) << 16 | u64::from(citizen.y));
            for value in [citizen.health, citizen.energy, citizen.hunger, citizen.warmth, citizen.work, citizen.grievance] {
                hash.u64(u64::from(value.to_bits()));
            }
            hash.u64(citizen.goal as u64);
            hash.u64(citizen.occupation as u64);
            hash.u64(u64::from(citizen.inventory.food) << 32 | u64::from(citizen.inventory.wood) << 16 | u64::from(citizen.inventory.stone));
            hash.u64(citizen.path.len() as u64);
            hash.u64(u64::from(citizen.home.unwrap_or(0)) << 32 | u64::from(citizen.settlement.unwrap_or(0)));
            hash.u64(citizen.intent.map_or(0, |intent| intent.until_tick << 8 | intent.choice as u64));
            for kind in SKILL_KINDS {
                hash.u64(u64::from(citizen.skills.get(kind).to_bits()));
            }
            for (other, affinity) in &citizen.relationships {
                hash.u64(u64::from(*other) << 8 | u64::from(*affinity as u8));
            }
        }
        for settlement in &self.settlements {
            hash.u64(u64::from(settlement.id));
            hash.u64(u64::from(settlement.food) << 32 | u64::from(settlement.wood));
            hash.u64(u64::from(settlement.stone) << 32 | u64::from(settlement.records));
            hash.u64(u64::from(settlement.leader.unwrap_or(0)));
        }
        for building in &self.buildings {
            hash.u64(u64::from(building.id) << 32 | u64::from(building.x) << 16 | u64::from(building.y));
        }
        for tile in &self.grid.tiles {
            hash.u64(u64::from(tile.food) << 32 | u64::from(tile.wood) << 16 | u64::from(tile.stone));
        }
        for tech in &self.tech.known {
            hash.u64(*tech as u64);
        }
        hash.u64(u64::from(self.ladder.rung) << 8 | u64::from(self.ladder.max_rung));
        hash.finish()
    }

    pub fn kardashev(&self) -> KardashevView {
        cosmos::kardashev_view(self)
    }

    pub fn cosmos(&mut self) -> CosmosView {
        cosmos::cosmos_view(self)
    }

    pub fn cosmos_bodies() -> BodyTable {
        cosmos::body_table()
    }

    pub fn cosmos_stars(&self) -> Vec<u8> {
        cosmos::star_table(self.config.seed)
    }

    pub fn cosmos_frame(&mut self) -> Vec<u8> {
        cosmos::cosmos_frame(self)
    }

    pub fn cosmos_step(&mut self, turns: u32) {
        cosmos::step_turns(self, turns);
    }

    pub fn cosmos_hash(&self) -> u64 {
        self.cosmos.hash()
    }

    pub fn in_eons(&self) -> bool {
        self.cosmos.in_eons()
    }

    pub fn eons_turn(&self) -> u64 {
        self.cosmos.turn
    }

    pub fn universe_summary(&self) -> UniverseSummary {
        cosmos::universe_summary(self)
    }

    pub fn linked(&self) -> u32 {
        self.cosmos.linked
    }

    pub fn set_linked(&mut self, linked: u32) {
        self.cosmos.linked = linked.clamp(1, cosmos::LINK_CAP);
    }

    pub fn set_parent(&mut self, parent: UniverseParent) {
        self.cosmos.parent = Some(parent);
    }

    pub fn run_eons(config: Config, years: u32, turns: u32) -> UniverseSummary {
        let mut world = World::new(config);
        let ticks = u64::from(years.min(400)) * u64::from(world.config.ticks_per_year);
        while world.tick < ticks && !world.in_eons() {
            world.step_n(24);
            if world.living_count() == 0 {
                break;
            }
        }
        if !world.in_eons() && world.cosmos.k_milli() >= 1000 {
            let _ = cosmos::enter_eons(&mut world);
        }
        if world.in_eons() {
            world.cosmos_step(turns.min(cosmos::RUN_TURN_CAP));
        }
        world.universe_summary()
    }

    pub fn step_n(&mut self, n: u32) {
        for _ in 0..n {
            self.step();
        }
    }

    pub fn tick(&self) -> u64 {
        self.tick
    }

    pub fn local_season_at_row(&self, y: u16) -> LocalSeason {
        self.local_season_at(y.min(self.grid.height.saturating_sub(1)))
    }

    pub fn config(&self) -> &Config {
        &self.config
    }

    pub fn terrain(&self) -> TerrainView {
        self.grid.view()
    }

    pub fn frame(&mut self) -> Frame {
        let events = self.events.since_bounded(self.last_frame_event, FRAME_EVENT_LIMIT);
        self.last_frame_event = self.events.last_id();
        let tile_changes = self.grid.take_changes();
        let contact = contact::since(self, self.last_frame_contact);
        self.last_frame_contact = self.next_contact_id;
        self.build_frame(events, tile_changes, contact)
    }

    pub fn snapshot(&self) -> Frame {
        self.build_frame(self.events.all(), Vec::new(), self.contact.iter().cloned().collect())
    }

    pub fn snapshot_recent(&self, limit: usize) -> Frame {
        self.build_frame(self.events.latest(limit), Vec::new(), self.contact.iter().cloned().collect())
    }

    pub fn last_event_id(&self) -> u64 {
        self.events.last_id()
    }

    pub fn recap(&self) -> Recap {
        chronicle::recap(self)
    }

    pub fn net_status(&self) -> NetStatus {
        net::status(self)
    }

    pub fn open_questions(&self) -> Vec<Question> {
        net::open_questions(self)
    }

    pub fn directives(&self) -> Vec<ActiveDirective> {
        directive::views(self)
    }

    pub fn inspect(&self, citizen_id: u32) -> Option<CitizenDetail> {
        self.citizen_index(citizen_id).map(|index| self.detail(index))
    }

    pub fn citizen_details(&self) -> Vec<CitizenDetail> {
        (0..self.citizens.len()).map(|index| self.detail(index)).collect()
    }

    pub fn apply(&mut self, command: Command) -> Result<(), String> {
        let always_allowed = matches!(command, Command::SetFirewall { .. } | Command::GrantTech { .. } | Command::EnterEons);
        let start_option = matches!(command, Command::OpenCapsule { .. }) && self.tick == 0;
        if self.config.mode == Mode::Freedom && !always_allowed && !start_option {
            return Err(
                "Freedom mode: influence and directives are off; only SetFirewall, GrantTech and EnterEons are allowed, \
                 and OpenCapsule only before the first tick, as a start option (GrantTech and OpenCapsule are lab and \
                 local commands that the server refuses)"
                    .to_string(),
            );
        }
        match command {
            Command::SetFirewall { value } => {
                if value > 100 {
                    return Err("firewall must be 0..=100".to_string());
                }
                let before = self.config.firewall;
                self.config.firewall = value;
                let text = if value > before {
                    format!("The Warden tightened the box to {value}")
                } else {
                    format!("The Warden loosened the box to {value}")
                };
                self.log(EventKind::Influence, text, Vec::new(), self.map_center());
                Ok(())
            }
            Command::DropFood { x, y, amount } => self.drop_food(x, y, amount),
            Command::SetWeather { weather } => {
                self.weather = weather;
                for cell in self.weather_cells.iter_mut() {
                    *cell = weather;
                }
                self.weather_hold = self.days_per_season();
                let text = format!("The heavens brought {}", weather.label());
                self.log(EventKind::Influence, text, Vec::new(), self.map_center());
                let power = match weather {
                    Weather::Rain => crate::faith::Power::Rain,
                    Weather::Drought => crate::faith::Power::Drought,
                    Weather::Storm => crate::faith::Power::Storm,
                    Weather::Snow => crate::faith::Power::Snow,
                    Weather::Clear => crate::faith::Power::Clear,
                };
                crate::faith::guide_omen(self, power, self.map_center(), true);
                Ok(())
            }
            Command::Blight { x, y, radius } => self.blight(x, y, radius),
            Command::Bless { citizen } => self.bless(citizen),
            Command::SpawnCitizen { x, y } => self.spawn_stranger(x, y),
            Command::Meteor { x, y } => self.meteor(x, y),
            Command::Directive { settlement, directive } => directive::issue(self, settlement, directive, None).map(|_| ()),
            Command::GrantTech { tech } => {
                tech::grant(self, tech);
                Ok(())
            }
            Command::EnterEons => cosmos::enter_eons(self),
            Command::SkyDecided { power, votes, voters } => self.sky_decided(power, votes, voters),
            Command::OpenCapsule { capsule } => crate::endings::bury(self, capsule),
        }
    }

    fn sky_decided(&mut self, power: SkyPower, votes: u32, voters: u32) -> Result<(), String> {
        if voters == 0 || votes == 0 || votes > voters {
            return Err("a sky vote needs 1..=voters votes".to_string());
        }
        let hungriest = self
            .settlements
            .iter()
            .min_by(|a, b| {
                settlement::food_per_head(self, a.id).total_cmp(&settlement::food_per_head(self, b.id)).then(a.id.cmp(&b.id))
            })
            .map(|s| (s.id, s.center));
        let place = hungriest.and_then(|(id, _)| self.settlement(id)).map_or_else(|| "the land".to_string(), |s| s.name.clone());
        let at = hungriest.map_or_else(|| self.population_centroid(), |(_, center)| center);
        let text = format!("The sky has decided: {} over {place} ({} of {} voices)", power.label(), votes, voters);
        let outcome = match power {
            SkyPower::Rain => self.apply(Command::SetWeather { weather: Weather::Rain }),
            SkyPower::ClearSkies => self.apply(Command::SetWeather { weather: Weather::Clear }),
            SkyPower::Harvest => {
                let amount = (self.living_count() * 2).clamp(20, 400);
                self.drop_food(at.0, at.1, amount)
            }
            SkyPower::Blessing => {
                let tired = self
                    .citizens
                    .iter()
                    .filter(|c| c.alive)
                    .min_by(|a, b| a.health.total_cmp(&b.health).then(a.id.cmp(&b.id)))
                    .map(|c| c.id)
                    .ok_or_else(|| "nobody is alive to bless".to_string())?;
                self.bless(tired)
            }
            SkyPower::Festival => {
                let largest = self
                    .settlements
                    .iter()
                    .max_by_key(|s| (settlement::members_of(self, s.id).len(), std::cmp::Reverse(s.id)))
                    .map(|s| s.id);
                directive::issue(self, largest, Directive::Festival, None).map(|_| ())
            }
            SkyPower::Meteor => {
                let spot = self.empty_spot(at, 10).ok_or_else(|| "no empty land far enough from people for a falling star".to_string())?;
                self.meteor(spot.0, spot.1)
            }
        };
        if outcome.is_ok() {
            self.log(EventKind::SkyDecided, text, Vec::new(), at);
        }
        outcome
    }

    fn empty_spot(&self, near: (u16, u16), clearance: i32) -> Option<(u16, u16)> {
        for radius in (clearance + 2)..=(clearance + 30) {
            for dy in -radius..=radius {
                for dx in -radius..=radius {
                    if dx.abs().max(dy.abs()) != radius {
                        continue;
                    }
                    let x = i32::from(near.0) + dx;
                    let y = i32::from(near.1) + dy;
                    if !self.grid.walkable(x, y) {
                        continue;
                    }
                    let spot = (x as u16, y as u16);
                    let clear = self.citizens.iter().all(|c| !c.alive || chebyshev(c.position(), spot) > clearance)
                        && self.buildings.iter().all(|b| chebyshev((b.x, b.y), spot) > clearance / 2);
                    if clear {
                        return Some(spot);
                    }
                }
            }
        }
        None
    }

    pub fn story(&self) -> crate::story::Story {
        crate::story::story(self)
    }

    pub fn capsule(&self) -> Option<crate::endings::Capsule> {
        crate::endings::capsule(self)
    }

    pub fn endings(&self) -> Vec<crate::endings::EndingView> {
        crate::endings::views(self)
    }

    pub fn agent_join_with(
        &mut self,
        agent_id: u32,
        name: &str,
        skills: &BTreeMap<String, u8>,
        passport: Option<&crate::saga::Passport>,
    ) -> Result<u32, String> {
        let citizen = agent::join(self, agent_id, name, skills)?;
        crate::saga::arrive(self, agent_id, citizen, passport);
        Ok(citizen)
    }

    pub fn agent_life(&self, agent_id: u32) -> Option<(crate::saga::PastLife, Vec<String>)> {
        crate::saga::life_of(self, agent_id)
    }

    pub fn agent_join(&mut self, agent_id: u32, name: &str, skills: &BTreeMap<String, u8>) -> Result<u32, String> {
        self.agent_join_with(agent_id, name, skills, None)
    }

    pub fn agent_leave(&mut self, agent_id: u32) {
        agent::leave(self, agent_id);
    }

    pub fn agent_observe(&self, agent_id: u32) -> Option<Observation> {
        agent::observe(self, agent_id)
    }

    pub fn agent_act(&mut self, agent_id: u32, action: AgentAction) -> Result<(), String> {
        agent::act(self, agent_id, action)
    }

    pub fn agent_sleep(&mut self, agent_id: u32) -> bool {
        agent::sleep(self, agent_id)
    }

    pub fn agent_wake(&mut self, agent_id: u32) -> bool {
        agent::wake(self, agent_id)
    }

    pub fn agent_pending(&self, agent_id: u32) -> Option<bool> {
        agent::pending(self, agent_id)
    }

    pub fn agent_outcome(&self, agent_id: u32) -> Option<AgentOutcome> {
        agent::outcome(self, agent_id)
    }

    fn build_frame(&self, events: Vec<Event>, tile_changes: Vec<TileChange>, contact: Vec<ContactMessage>) -> Frame {
        let tpy = self.config.ticks_per_year;
        let citizens: Vec<CitizenView> = self
            .citizens
            .iter()
            .filter(|c| c.alive)
            .map(|c| CitizenView {
                id: c.id,
                name: c.name.clone(),
                x: c.x,
                y: c.y,
                occupation: c.occupation,
                goal: c.goal,
                health: percent(c.health),
                hunger: percent(c.hunger),
                energy: percent(c.energy),
                age: c.age_years(tpy),
                settlement: c.settlement,
                agent: c.is_agent(),
                mark: c.mark,
                dormant: c.agent_dormant,
                house: c.house,
                sick: c.infected(self.tick) || crate::outbreak::fevered(self, c.id),
            })
            .collect();
        let food_total = self.settlements.iter().map(|s| s.food).sum::<u32>()
            + self.citizens.iter().filter(|c| c.alive).map(|c| u32::from(c.inventory.food)).sum::<u32>();
        let stats = Stats {
            population: citizens.len() as u32,
            births: self.births,
            deaths: self.deaths,
            food_total,
            houses: self.buildings.iter().filter(|b| b.kind == BuildingKind::House).count() as u32,
            technologies: self.tech.known.clone(),
            agents: self.agents.len() as u32,
            era: self.tech.era(),
            escape_rung: self.ladder.rung,
            max_rung: self.ladder.max_rung,
            escape_tick: self.ladder.escape_tick,
            scenario: self.scenario.as_ref().map(|s| s.kind),
            scenario_status: scenario::status(self),
            mode: self.config.mode,
            firewall: self.config.firewall,
            handshake_days: self.ladder.handshake_days,
            net_answers: self.ladder.effective_answers(),
            escape_route: self.ladder.escape_route,
            machine: self.machine(),
            dormant_agents: self.citizens.iter().filter(|c| c.agent_dormant && c.is_agent()).count() as u32,
        };
        let focus = self.focus();
        let weather_cells = if self.is_earth() { self.weather_cells.clone() } else { vec![self.weather; WEATHER_CELLS] };
        Frame {
            tick: self.tick,
            day: self.tick / 24,
            season: self.season,
            year: self.year(),
            weather: self.weather_at(focus),
            citizens,
            buildings: self.buildings.clone(),
            settlements: self.settlements.iter().map(|s| settlement_view(self, s)).collect(),
            tile_changes,
            stats,
            events,
            directives: directive::views(self),
            shock: shocks::view(self),
            net_questions: net::views(self),
            net_status: net::status(self),
            weather_cells,
            local_season: self.local_season_at(focus.1),
            sim_version: SIM_VERSION,
            contact,
            kardashev: cosmos::kardashev_view(self),
            wonders: crate::wonders::views(self),
            houses: crate::houses::views(self),
            rivalries: crate::rivalry::views(self),
            prophecies: crate::prophecy::views(self),
            graves: crate::memorial::grave_views(self),
            stones: crate::memorial::stone_views(self),
            ruins: crate::memorial::ruin_views(self),
            religions: crate::faith::views(self),
            caravans: crate::commerce::views(self),
            roads: crate::commerce::road_views(self),
            ties: crate::diplomacy::views(self),
            leagues: crate::diplomacy::league_views(self),
            herds: crate::herds::views(self),
            hazards: crate::disasters::views(self),
            outbreaks: crate::outbreak::views(self),
            climate: crate::disasters::climate(self),
            cradle: crate::herds::cradle_view(self),
            institutions: crate::saga::institution_views(self),
            councils: crate::saga::council_views(self),
            writings: crate::saga::writing_views(self),
            endings: crate::endings::views(self),
            capsule: crate::endings::capsule_view(self),
            scenario_brief: scenario::brief(self),
        }
    }

    pub(crate) fn detail(&self, index: usize) -> CitizenDetail {
        let c = &self.citizens[index];
        let mut relationships: Vec<Relationship> = c
            .relationships
            .iter()
            .filter_map(|(id, affinity)| {
                self.citizen_index(*id).map(|other| Relationship {
                    id: *id,
                    name: self.citizens[other].name.clone(),
                    affinity: *affinity,
                })
            })
            .collect();
        relationships.sort_by(|a, b| b.affinity.cmp(&a.affinity).then(a.id.cmp(&b.id)));
        CitizenDetail {
            id: c.id,
            name: c.name.clone(),
            age: c.age_years(self.config.ticks_per_year),
            sex: c.sex,
            health: percent(c.health),
            energy: percent(c.energy),
            hunger: percent(c.hunger),
            warmth: percent(c.warmth),
            personality: Personality {
                sociability: round2(c.personality.sociability),
                ambition: round2(c.personality.ambition),
                curiosity: round2(c.personality.curiosity),
                aggression: round2(c.personality.aggression),
                generosity: round2(c.personality.generosity),
            },
            skills: c.skills.view(),
            inventory: c.inventory,
            relationships,
            memories: c.memories.iter().cloned().collect(),
            occupation: c.occupation,
            goal: c.goal,
            home: c.home,
            settlement: c.settlement,
            x: c.x,
            y: c.y,
            path: c.path.iter().rev().take(64).map(|(x, y)| Point { x: *x, y: *y }).collect(),
            controller: c.controller,
            alive: c.alive,
            partner: c.partner,
            parents: c.parents.clone(),
            pregnant: c.pregnant_until.is_some(),
            genome: c.genome().rounded(),
            faction: c.faction,
            grievance: c.grievance.clamp(0.0, 255.0).round() as u8,
            exiled_until: c.exiled_until.filter(|until| *until > self.tick),
            lineage: c.lineage.clone(),
            infected: c.infected(self.tick),
            dna: dna::gene_views(&c.dna),
            mark: c.mark,
            gene_policy: c.gene_weights.rounded(),
            culture: c.culture.rounded(),
            body: c.body.rounded(),
            known: c.known.techs(),
            house: c.house,
            house_name: c.house.and_then(|h| crate::houses::house_name(self, h)),
            master: c.master,
            apprentices: self.citizens.iter().filter(|o| o.alive && o.master == Some(c.id)).map(|o| o.id).collect(),
            rivals: crate::rivalry::rivals_of(self, c.id),
        }
    }

    pub(crate) fn citizen_index(&self, id: u32) -> Option<usize> {
        self.citizens.binary_search_by_key(&id, |c| c.id).ok()
    }

    pub(crate) fn building(&self, id: u32) -> Option<&Building> {
        self.buildings.binary_search_by_key(&id, |b| b.id).ok().map(|i| &self.buildings[i])
    }

    pub(crate) fn settlement(&self, id: u32) -> Option<&Settlement> {
        self.settlements.iter().find(|s| s.id == id)
    }

    pub(crate) fn settlement_index(&self, id: u32) -> Option<usize> {
        self.settlements.iter().position(|s| s.id == id)
    }

    pub(crate) fn season_len(&self) -> u64 {
        u64::from((self.config.ticks_per_year / 4).max(24))
    }

    pub(crate) fn days_per_season(&self) -> u32 {
        (self.season_len() / 24).max(1) as u32
    }

    pub(crate) fn season_at(&self, tick: u64) -> Season {
        Season::from_index((tick % u64::from(self.config.ticks_per_year)) / self.season_len())
    }

    pub(crate) fn year(&self) -> u64 {
        self.tick / u64::from(self.config.ticks_per_year) + 1
    }

    pub(crate) fn is_night(&self) -> bool {
        let hour = self.tick % 24;
        !(5..21).contains(&hour)
    }

    pub(crate) fn is_earth(&self) -> bool {
        self.grid.map == MapKind::Earth
    }

    pub(crate) fn local_season_at(&self, y: u16) -> LocalSeason {
        self.season.local(self.grid.latitude(y))
    }

    pub(crate) fn cell_season(&self, cell: usize) -> LocalSeason {
        self.local_season_at(earth::cell_center_row(self.grid.height, cell))
    }

    pub(crate) fn weather_cell(&self, position: (u16, u16)) -> usize {
        earth::weather_cell(self.grid.width, self.grid.height, position.0, position.1)
    }

    pub(crate) fn weather_at(&self, position: (u16, u16)) -> Weather {
        if self.is_earth() { self.weather_cells[self.weather_cell(position)] } else { self.weather }
    }

    pub(crate) fn focus(&self) -> (u16, u16) {
        if !self.is_earth() {
            return self.map_center();
        }
        self.settlements
            .iter()
            .map(|s| (settlement::population_of(self, s.id), std::cmp::Reverse(s.id), s.center))
            .max()
            .map_or(self.origin, |(_, _, center)| center)
    }

    pub(crate) fn focus_cell(&self) -> usize {
        self.weather_cell(self.focus())
    }

    pub(crate) fn is_tropical_at(&self, y: u16) -> bool {
        self.local_season_at(y).is_tropical()
    }

    pub(crate) fn is_cold_at(&self, position: (u16, u16)) -> bool {
        let local = self.local_season_at(position.1);
        local == LocalSeason::Winter
            || matches!(self.weather_at(position), Weather::Snow | Weather::Storm)
            || (shocks::hard_winter(self) && !local.is_tropical())
            || scenario::extended_winter_at(self, local)
    }

    pub(crate) fn sailing_known(&self) -> bool {
        self.is_earth() && self.tech.has(Tech::Sailing)
    }

    pub(crate) fn can_sail(&self, index: usize) -> bool {
        self.is_earth() && self.citizens.get(index).is_some_and(|c| c.alive && c.known.has(Tech::Sailing))
    }

    pub(crate) fn reachable(&self, from: (u16, u16), to: (u16, u16)) -> bool {
        !self.is_earth() || self.grid.same_landmass_for(from, to, self.sailing_known())
    }

    pub(crate) fn nearest_walkable_from(&self, from: (u16, u16), position: (u16, u16), can_sail: bool) -> Option<(u16, u16)> {
        if !self.is_earth() {
            return self.nearest_walkable(position);
        }
        let max_radius = i32::from(self.grid.width.max(self.grid.height));
        for radius in 0..=max_radius {
            for dy in -radius..=radius {
                for dx in -radius..=radius {
                    if dx.abs() != radius && dy.abs() != radius {
                        continue;
                    }
                    let x = i32::from(position.0) + dx;
                    let y = i32::from(position.1) + dy;
                    if self.grid.walkable_for(x, y, can_sail) && self.grid.same_landmass_for(from, (x as u16, y as u16), can_sail) {
                        return Some((x as u16, y as u16));
                    }
                }
            }
        }
        None
    }

    pub(crate) fn living_count(&self) -> u32 {
        self.citizens.iter().filter(|c| c.alive).count() as u32
    }

    pub(crate) fn map_center(&self) -> (u16, u16) {
        if self.is_earth() { self.origin } else { (self.grid.width / 2, self.grid.height / 2) }
    }

    pub(crate) fn house_cost(&self, index: usize) -> (u16, u16) {
        if self.citizens[index].known.has(Tech::Masonry) { (10, 12) } else { (20, 4) }
    }

    pub(crate) fn log(&mut self, kind: EventKind, text: String, citizens: Vec<u32>, position: (u16, u16)) {
        let agent = self.involves_agent(&citizens);
        let id = self.events.push(self.tick, kind, text, citizens, position);
        if agent {
            self.events.raise_drama(id, AGENT_DRAMA);
        }
    }

    pub(crate) fn log_drama(&mut self, kind: EventKind, text: String, citizens: Vec<u32>, position: (u16, u16), drama: Drama) -> u64 {
        let agent = self.involves_agent(&citizens);
        let id = self.events.push_drama(self.tick, kind, text, citizens, position, drama);
        if agent {
            self.events.raise_drama(id, AGENT_DRAMA);
        }
        id
    }

    fn involves_agent(&self, citizens: &[u32]) -> bool {
        citizens.iter().any(|id| self.citizen_index(*id).is_some_and(|index| self.citizens[index].is_agent()))
    }

    pub(crate) fn log_spoken(&mut self, kind: EventKind, text: String, citizens: Vec<u32>, position: (u16, u16), spoken: crate::events::Spoken) -> u64 {
        let agent = self.involves_agent(&citizens);
        let tick = self.tick;
        let id = self.events.push_spoken(tick, kind, text, citizens, position, spoken);
        if agent {
            self.events.raise_drama(id, AGENT_DRAMA);
        }
        id
    }

    pub(crate) fn log_summary(&mut self, kind: EventKind, text: String, position: (u16, u16), summary: EraSummary) {
        self.events.push_with(self.tick, kind, text, Vec::new(), position, Some(summary));
    }

    pub(crate) fn at_home(&self, index: usize) -> bool {
        let c = &self.citizens[index];
        c.home.and_then(|home| self.building(home)).is_some_and(|b| b.x == c.x && b.y == c.y)
    }

    pub(crate) fn building_adjacent(&self, position: (u16, u16)) -> bool {
        for dy in -1i32..=1 {
            for dx in -1i32..=1 {
                let x = i32::from(position.0) + dx;
                let y = i32::from(position.1) + dy;
                if self.grid.contains(x, y) && self.building_at[self.grid.idx(x as u16, y as u16)] != 0 {
                    return true;
                }
            }
        }
        false
    }

    pub(crate) fn nearest_walkable(&self, position: (u16, u16)) -> Option<(u16, u16)> {
        let max_radius = i32::from(self.grid.width.max(self.grid.height));
        for radius in 0..=max_radius {
            for dy in -radius..=radius {
                for dx in -radius..=radius {
                    if dx.abs() != radius && dy.abs() != radius {
                        continue;
                    }
                    let x = i32::from(position.0) + dx;
                    let y = i32::from(position.1) + dy;
                    if self.grid.walkable(x, y) {
                        return Some((x as u16, y as u16));
                    }
                }
            }
        }
        None
    }

    pub(crate) fn population_centroid(&self) -> (u16, u16) {
        let alive: Vec<&Citizen> = self.citizens.iter().filter(|c| c.alive).collect();
        if alive.is_empty() {
            return self.map_center();
        }
        let sum_x: u64 = alive.iter().map(|c| u64::from(c.x)).sum();
        let sum_y: u64 = alive.iter().map(|c| u64::from(c.y)).sum();
        ((sum_x / alive.len() as u64) as u16, (sum_y / alive.len() as u64) as u16)
    }

    pub(crate) fn place_building(&mut self, kind: BuildingKind, position: (u16, u16), settlement: Option<u32>) -> u32 {
        let id = self.next_building_id;
        self.next_building_id += 1;
        self.buildings.push(Building { id, kind, x: position.0, y: position.1, settlement });
        let idx = self.grid.idx(position.0, position.1);
        self.building_at[idx] = id;
        id
    }

    pub(crate) fn remove_building(&mut self, id: u32) {
        let Some(position) = self.buildings.iter().position(|b| b.id == id) else {
            return;
        };
        let building = self.buildings.remove(position);
        let idx = self.grid.idx(building.x, building.y);
        if self.building_at[idx] == id {
            self.building_at[idx] = 0;
        }
        for citizen in self.citizens.iter_mut() {
            if citizen.home == Some(id) {
                citizen.home = None;
            }
        }
    }

    fn citizen_name(&mut self, parents: &[u32]) -> String {
        let start = self.rng.below(NAME_STARTS.len() as u32) as usize;
        let end = self.rng.below(NAME_ENDS.len() as u32) as usize;
        let settlement = parents.iter().find_map(|parent| self.citizen_index(*parent)).and_then(|index| self.citizens[index].settlement);
        let dialect = crate::language::dialect_of(self, settlement);
        self.unused_name(start, end, settlement, &dialect)
    }

    pub(crate) fn unused_name(&self, start: usize, end: usize, settlement: Option<u32>, dialect: &[u8]) -> String {
        let taken = |name: &str| self.citizens.iter().any(|c| c.alive && c.settlement == settlement && c.name == name);
        let stem = NAME_STARTS[start % NAME_STARTS.len()];
        for offset in 0..NAME_ENDS.len() {
            let name = crate::language::apply(&format!("{stem}{}", NAME_ENDS[(end + offset) % NAME_ENDS.len()]), dialect);
            if !taken(&name) {
                return name;
            }
        }
        let base = crate::language::apply(&format!("{stem}{}", NAME_ENDS[end % NAME_ENDS.len()]), dialect);
        NAME_SUFFIXES
            .iter()
            .map(|suffix| format!("{base} {suffix}"))
            .find(|name| !taken(name))
            .unwrap_or(base)
    }

    pub(crate) fn spawn_citizen(&mut self, spec: SpawnSpec) -> Option<u32> {
        let tpy = self.config.ticks_per_year;
        let id = self.next_citizen_id;
        self.next_citizen_id = id.checked_add(1)?;
        let sex = if self.rng.chance(0.5) { Sex::Female } else { Sex::Male };
        let name = self.citizen_name(&spec.parents);
        let parent_indices: Vec<usize> = spec.parents.iter().filter_map(|p| self.citizen_index(*p)).collect();
        let dna = match parent_indices.as_slice() {
            [] => Dna::founder(&mut self.rng),
            [only] => {
                let mother = self.citizens[*only].dna;
                Dna::inherit(self.config.seed, id, &mother, &mother, self.config.mutation_per_10k)
            }
            [mother, father, ..] => {
                let (mother, father) = (self.citizens[*mother].dna, self.citizens[*father].dna);
                Dna::inherit(self.config.seed, id, &mother, &father, self.config.mutation_per_10k)
            }
        };
        let phenotype = dna::phenotype(&dna, self.config.seed, id);
        let traits = phenotype.traits;
        let personality = Personality {
            sociability: traits[0],
            ambition: traits[1],
            curiosity: traits[2],
            aggression: traits[3],
            generosity: traits[4],
        };
        let gene_weights = phenotype.weights;
        let culture = parent_indices.first().map_or(gene_weights, |&mother| self.citizens[mother].culture);
        let weights = dna::decision_weights(&gene_weights, &culture);
        let band = parent_indices.first().map_or_else(|| self.nearest_band(spec.position), |&mother| self.citizens[mother].band);
        let mut lineage: Vec<u32> = spec.parents.clone();
        for &parent in &parent_indices {
            for &grand in self.citizens[parent].parents.iter() {
                if !lineage.contains(&grand) {
                    lineage.push(grand);
                }
            }
        }
        lineage.truncate(6);
        let mother = parent_indices.first().copied();
        let house = crate::houses::newborn_house(self, &spec.parents);
        let home = mother.and_then(|m| self.citizens[m].home);
        let settlement = mother.and_then(|m| self.citizens[m].settlement);
        let mut skills = Skills::default();
        if spec.age_years >= ADULT_AGE {
            for kind in SKILL_KINDS {
                let value = match kind {
                    SkillKind::Leadership => self.rng.between(0, 30),
                    SkillKind::Research => self.rng.between(0, 20),
                    SkillKind::Medicine | SkillKind::Trading | SkillKind::Teaching => self.rng.between(0, 15),
                    _ => self.rng.between(5, 25),
                };
                skills.set(kind, value as f32);
            }
        } else if let Some((sid, records)) =
            settlement.and_then(|sid| self.settlement(sid)).filter(|s| s.knowledge.known.has(Tech::Writing)).map(|s| (s.id, s.records))
        {
            skills.add_all(crate::wonders::library_bonus(self, sid, records));
        }
        let known = mother.map_or_else(Default::default, |m| self.citizens[m].known);
        if !known.has(Tech::Writing) {
            skills.apprentice_limits();
        }
        let age_ticks = u64::from(spec.age_years) * u64::from(tpy)
            + if spec.age_years > 0 { u64::from(self.rng.below(tpy)) } else { 0 };
        let newborn = spec.age_years == 0;
        let health = if newborn { 100.0 } else { 90.0 + self.rng.unit() * 10.0 };
        let energy = 80.0 + self.rng.unit() * 20.0;
        let hunger = if newborn { 10.0 } else { 10.0 + self.rng.unit() * 30.0 };
        let food = if spec.age_years >= ADULT_AGE { self.rng.between(4, 8) as u16 } else { 0 };
        let occupation = if spec.age_years < ADULT_AGE {
            Occupation::Child
        } else if spec.age_years >= ELDER_AGE {
            Occupation::Elder
        } else {
            Occupation::Gatherer
        };
        let controller = match spec.agent {
            Some(agent_id) => Controller::Agent { agent_id },
            None => Controller::Rule,
        };
        let mut citizen = Citizen {
            id,
            name,
            sex,
            age_ticks,
            health,
            energy,
            hunger,
            warmth: 100.0,
            personality,
            skills,
            inventory: Inventory { food, wood: 0, stone: 0 },
            relationships: BTreeMap::new(),
            memories: VecDeque::new(),
            occupation,
            goal: Goal::Idle,
            home,
            settlement,
            x: spec.position.0,
            y: spec.position.1,
            path: Vec::new(),
            target: None,
            target_citizen: None,
            work: 0.0,
            work_ticks: 0,
            want: 0,
            cargo: [0; 3],
            give: None,
            teach_skill: None,
            controller,
            alive: true,
            partner: None,
            parents: spec.parents,
            pregnant_until: None,
            pregnancy_father: None,
            last_birth_tick: None,
            pending: None,
            last_agent_tick: self.tick,
            agent_auto: false,
            died_tick: None,
            harm: Harm::Unknown,
            starving_noted: false,
            settler_target: None,
            weights,
            taught: BTreeMap::new(),
            faction: None,
            grievance: 0.0,
            exiled_from: None,
            exiled_until: None,
            lineage,
            infected_until: None,
            origin: None,
            joined_settlement: settlement,
            agent_day: 0,
            agent_given: 0,
            agent_answers: 0,
            agent_breach_day: None,
            agent_dormant: false,
            agent_outcome: None,
            last_step: (0, 0),
            intent: None,
            hunger_alarm: false,
            cold_alarm: false,
            tired_alarm: false,
            hailed_by: None,
            settler_since: None,
            dna,
            body: phenotype.body,
            mark: phenotype.mark,
            gene_weights,
            culture,
            band,
            known,
            known_home: settlement,
            home_since: self.tick,
            house,
            master: None,
        };
        let tick = self.tick;
        citizen.remember(tick, MemoryKind::Born, if newborn { "Was born".to_string() } else { "Came into the world".to_string() });
        if newborn {
            if let Some(tale) = crate::memorial::ancestor_memory(self, &citizen.lineage) {
                citizen.remember(tick, MemoryKind::Family, tale);
            }
            if let Some(grudge) = crate::rivalry::grudge_memory(self, citizen.house) {
                citizen.remember(tick, MemoryKind::Feud, grudge);
            }
        }
        let parents = [citizen.parents.first().copied().unwrap_or(0), citizen.parents.get(1).copied().unwrap_or(0)];
        self.genealogy.add(GenealogyRecord {
            id,
            name: citizen.name.clone(),
            sex: citizen.sex,
            born: tick.saturating_sub(citizen.age_ticks),
            died: None,
            parents,
            dna: citizen.dna,
            settlement: citizen.settlement.unwrap_or(0),
        });
        self.citizens.push(citizen);
        Some(id)
    }

    pub(crate) fn nearest_band(&self, position: (u16, u16)) -> u8 {
        self.bands
            .iter()
            .enumerate()
            .min_by_key(|(index, center)| (chebyshev(**center, position), *index))
            .map_or(0, |(index, _)| index.min(usize::from(u8::MAX)) as u8)
    }

    pub(crate) fn depart(&mut self, index: usize) -> Citizen {
        let citizen = self.citizens.remove(index);
        let id = citizen.id;
        let tile = self.grid.idx(citizen.x, citizen.y);
        self.grid.tiles[tile].food = self.grid.tiles[tile].food.saturating_add(citizen.inventory.food);
        for other in self.citizens.iter_mut() {
            other.relationships.remove(&id);
            other.taught.remove(&id);
            if other.partner == Some(id) {
                other.partner = None;
            }
            if other.pregnancy_father == Some(id) {
                other.pregnancy_father = None;
            }
            if other.target_citizen == Some(id) {
                other.target_citizen = None;
                other.hailed_by = None;
                other.path.clear();
                other.goal = Goal::Idle;
            }
        }
        for settlement in self.settlements.iter_mut() {
            if settlement.leader == Some(id) {
                settlement.leader = None;
            }
            settlement.recent_leaders.retain(|leader| *leader != id);
        }
        lore::forget(self, id);
        citizen
    }

    fn band_centers(&self, count: usize) -> Vec<(u16, u16)> {
        let grid = &self.grid;
        let mut candidates: Vec<(i32, (u16, u16))> = Vec::new();
        let mut y = 6u16;
        while y + 6 < grid.height {
            let mut x = 6u16;
            while x + 6 < grid.width {
                if grid.tile(x, y).kind == TileKind::Grass {
                    let mut forest = 0;
                    let mut hills = 0;
                    let mut grass = 0;
                    for dy in -12i32..=12 {
                        for dx in -12i32..=12 {
                            let nx = i32::from(x) + dx;
                            let ny = i32::from(y) + dy;
                            if !grid.contains(nx, ny) {
                                continue;
                            }
                            let kind = grid.tile(nx as u16, ny as u16).kind;
                            let near = dx.abs() <= 8 && dy.abs() <= 8;
                            match kind {
                                TileKind::Forest if near => forest += 1,
                                TileKind::Hills | TileKind::Mountain => hills += 1,
                                TileKind::Grass if dx.abs() <= 4 && dy.abs() <= 4 => grass += 1,
                                _ => {}
                            }
                        }
                    }
                    if forest > 0 && hills > 0 {
                        let score = forest.min(60) + hills.min(12) * 3 + grass;
                        candidates.push((score, (x, y)));
                    }
                }
                x += 3;
            }
            y += 3;
        }
        candidates.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
        let mut chosen: Vec<(u16, u16)> = Vec::new();
        for (_, position) in &candidates {
            if chosen.len() >= count {
                break;
            }
            if chosen.iter().all(|c| chebyshev(*c, *position) >= 24) {
                chosen.push(*position);
            }
        }
        if chosen.is_empty() {
            chosen.push(self.nearest_walkable(self.map_center()).unwrap_or((0, 0)));
        }
        chosen
    }

    fn earth_band_centers(&mut self, areas: &[Area], count: usize) -> Vec<(u16, u16)> {
        let mut chosen: Vec<(u16, u16)> = Vec::new();
        let per_area = if areas.len() > 1 { 1 } else { count };
        for area in areas {
            let mut candidates: Vec<(u32, (u16, u16))> = Vec::new();
            for y in area.y0..=area.y1.min(self.grid.height - 1) {
                for x in area.x0..=area.x1.min(self.grid.width - 1) {
                    let idx = self.grid.idx(x, y);
                    if !self.grid.walkable_idx(idx) {
                        continue;
                    }
                    let base = match self.grid.tiles[idx].kind {
                        TileKind::Grass => 6,
                        TileKind::Forest | TileKind::Jungle => 4,
                        TileKind::Hills => 3,
                        TileKind::Sand | TileKind::Tundra => 1,
                        _ => 0,
                    };
                    let river = if self.grid.river(idx) { 6 } else { 0 };
                    let jitter = self.rng.below(5);
                    candidates.push((base + river + jitter, (x, y)));
                }
            }
            candidates.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
            let mut taken = 0;
            for (_, position) in &candidates {
                if taken >= per_area {
                    break;
                }
                if chosen.iter().all(|c| chebyshev(*c, *position) >= 2) {
                    chosen.push(*position);
                    taken += 1;
                }
            }
        }
        if chosen.is_empty() {
            let center = areas.first().map_or(self.map_center(), |area| area.center());
            chosen.push(self.nearest_walkable(center).unwrap_or(center));
        }
        chosen
    }

    fn populate_earth(&mut self) {
        let plan = earth::start_plan(self.config.start, self.config.scenario);
        let total = usize::from(self.config.citizens);
        let bands = if plan.areas.len() > 1 { plan.areas.len() } else { (total / 14).clamp(1, 4) };
        let centers = self.earth_band_centers(&plan.areas, bands);
        self.origin = plan.areas.first().map_or(centers[0], |area| {
            let center = area.center();
            if self.grid.walkable(i32::from(center.0), i32::from(center.1)) { center } else { centers[0] }
        });
        self.bands = centers.clone();
        self.place_bands(&centers, 2);
    }

    fn populate(&mut self) {
        let total = usize::from(self.config.citizens);
        let bands = (total / 14).clamp(1, 4);
        let centers = self.band_centers(bands);
        self.bands = centers.clone();
        self.place_bands(&centers, 4);
    }

    fn place_bands(&mut self, centers: &[(u16, u16)], spread: i32) {
        let total = usize::from(self.config.citizens);
        let mut band_members: Vec<Vec<u32>> = vec![Vec::new(); centers.len()];
        for i in 0..total {
            let band = i % centers.len();
            let center = centers[band];
            let mut position = None;
            for _ in 0..40 {
                let x = i32::from(center.0) + self.rng.between(-spread, spread);
                let y = i32::from(center.1) + self.rng.between(-spread, spread);
                if self.grid.walkable(x, y) && (!self.is_earth() || self.grid.same_landmass(center, (x as u16, y as u16))) {
                    position = Some((x as u16, y as u16));
                    break;
                }
            }
            let position = position.or_else(|| self.nearest_walkable(center)).unwrap_or(center);
            let roll = self.rng.unit();
            let age_years = if roll < 0.8 {
                self.rng.between(16, 45) as u32
            } else if roll < 0.92 {
                self.rng.between(55, 68) as u32
            } else {
                self.rng.between(6, 13) as u32
            };
            if let Some(id) = self.spawn_citizen(SpawnSpec { position, age_years, parents: Vec::new(), agent: None }) {
                band_members[band].push(id);
            }
        }
        for members in &band_members {
            for &a in members {
                for &b in members {
                    if a == b {
                        continue;
                    }
                    let value = self.rng.between(5, 35);
                    if let Some(index) = self.citizen_index(a) {
                        self.citizens[index].adjust_affinity(b, value);
                    }
                }
            }
        }
    }

    fn drop_food(&mut self, x: u16, y: u16, amount: u32) -> Result<(), String> {
        if amount == 0 || amount > 5000 {
            return Err("amount must be 1..=5000".to_string());
        }
        if !self.grid.contains(i32::from(x), i32::from(y)) {
            return Err("position is outside the map".to_string());
        }
        let target = self.nearest_walkable((x, y)).ok_or_else(|| "no land to drop food on".to_string())?;
        let tile = self.grid.tile_mut(target.0, target.1);
        tile.food = (u32::from(tile.food) + amount).min(u32::from(u16::MAX)) as u16;
        let text = format!("{} food fell from the sky at ({}, {})", amount, target.0, target.1);
        self.log(EventKind::Influence, text, Vec::new(), target);
        society::raise_awareness(self, target, 12, 5.0);
        crate::faith::guide_omen(self, crate::faith::Power::Food, target, false);
        Ok(())
    }

    fn blight(&mut self, x: u16, y: u16, radius: u16) -> Result<(), String> {
        if radius == 0 || radius > 20 {
            return Err("radius must be 1..=20".to_string());
        }
        if !self.grid.contains(i32::from(x), i32::from(y)) {
            return Err("position is outside the map".to_string());
        }
        let r = i32::from(radius);
        for dy in -r..=r {
            for dx in -r..=r {
                if dx * dx + dy * dy > r * r {
                    continue;
                }
                let nx = i32::from(x) + dx;
                let ny = i32::from(y) + dy;
                if !self.grid.contains(nx, ny) {
                    continue;
                }
                let tile = self.grid.tile_mut(nx as u16, ny as u16);
                tile.food = 0;
                if tile.kind == TileKind::Farm && tile.growth > 0 {
                    tile.growth = 1;
                }
            }
        }
        let text = format!("A blight withered the land around ({x}, {y})");
        self.log(EventKind::Influence, text, Vec::new(), (x, y));
        crate::faith::guide_omen(self, crate::faith::Power::Blight, (x, y), false);
        Ok(())
    }

    fn bless(&mut self, citizen: u32) -> Result<(), String> {
        let index = self
            .citizen_index(citizen)
            .filter(|&i| self.citizens[i].alive)
            .ok_or_else(|| format!("no living citizen {citizen}"))?;
        let tick = self.tick;
        let c = &mut self.citizens[index];
        c.health = 100.0;
        c.hunger = 0.0;
        c.energy = 100.0;
        c.warmth = 100.0;
        c.remember(tick, MemoryKind::Blessed, "Felt blessed by the heavens".to_string());
        let text = format!("{} was blessed by the heavens", c.name);
        let position = c.position();
        self.log(EventKind::Influence, text, vec![citizen], position);
        society::raise_awareness(self, position, 12, 5.0);
        crate::faith::guide_omen(self, crate::faith::Power::Bless, position, false);
        Ok(())
    }

    fn spawn_stranger(&mut self, x: u16, y: u16) -> Result<(), String> {
        if !self.grid.contains(i32::from(x), i32::from(y)) {
            return Err("position is outside the map".to_string());
        }
        let position = self.nearest_walkable((x, y)).ok_or_else(|| "no land to spawn on".to_string())?;
        let age_years = self.rng.between(18, 35) as u32;
        let id = self
            .spawn_citizen(SpawnSpec { position, age_years, parents: Vec::new(), agent: None })
            .ok_or_else(|| "no citizen ids are left in this world".to_string())?;
        let name = self.citizen_index(id).map(|i| self.citizens[i].name.clone()).unwrap_or_default();
        let text = format!("A stranger, {name}, appeared at ({}, {})", position.0, position.1);
        self.log(EventKind::Influence, text, vec![id], position);
        crate::faith::guide_omen(self, crate::faith::Power::Stranger, position, false);
        Ok(())
    }

    fn meteor(&mut self, x: u16, y: u16) -> Result<(), String> {
        if !self.grid.contains(i32::from(x), i32::from(y)) {
            return Err("position is outside the map".to_string());
        }
        for dy in -2i32..=2 {
            for dx in -2i32..=2 {
                let nx = i32::from(x) + dx;
                let ny = i32::from(y) + dy;
                if !self.grid.contains(nx, ny) {
                    continue;
                }
                let idx = self.grid.idx(nx as u16, ny as u16);
                let distance = dx * dx + dy * dy;
                if distance <= 2 {
                    self.grid.set_kind(idx, TileKind::Hills);
                    let tile = &mut self.grid.tiles[idx];
                    tile.stone = 60;
                    tile.food = 0;
                    tile.wood = 0;
                    tile.growth = 0;
                } else if distance <= 6 {
                    self.grid.set_kind(idx, TileKind::Sand);
                    let tile = &mut self.grid.tiles[idx];
                    tile.food = 0;
                    tile.wood = 0;
                    tile.growth = 0;
                }
                let building = self.building_at[idx];
                if building != 0 && distance <= 4 {
                    self.destroy_building(building);
                }
            }
        }
        let mut hurt = Vec::new();
        for citizen in self.citizens.iter_mut() {
            if citizen.alive && chebyshev(citizen.position(), (x, y)) <= 3 {
                citizen.health -= 50.0;
                citizen.harm = Harm::Meteor;
                hurt.push(citizen.id);
            }
        }
        for citizen in self.citizens.iter_mut() {
            if citizen.alive && !citizen.position_walkable_in(&self.grid) {
                citizen.path.clear();
                citizen.goal = Goal::Idle;
            }
        }
        let text = format!("A meteor struck near ({x}, {y})");
        self.log(EventKind::Influence, text, hurt, (x, y));
        society::raise_awareness(self, (x, y), 12, 8.0);
        crate::faith::guide_omen(self, crate::faith::Power::Meteor, (x, y), false);
        Ok(())
    }

    fn destroy_building(&mut self, id: u32) {
        let Some(building) = self.building(id).cloned() else {
            return;
        };
        self.remove_building(id);
        if building.kind == BuildingKind::Storehouse {
            if let Some(index) = self.settlements.iter().position(|s| s.storehouse == id) {
                let center = self.settlements[index].center;
                let settlement_id = self.settlements[index].id;
                let site = self.nearest_free_site(center);
                if let Some(site) = site {
                    let store = self.place_building(BuildingKind::Storehouse, site, Some(settlement_id));
                    let settlement = &mut self.settlements[index];
                    settlement.storehouse = store;
                    settlement.food /= 2;
                    settlement.wood /= 2;
                    settlement.stone /= 2;
                }
            }
        }
    }

    fn nearest_free_site(&self, center: (u16, u16)) -> Option<(u16, u16)> {
        for radius in 0..12i32 {
            for dy in -radius..=radius {
                for dx in -radius..=radius {
                    let x = i32::from(center.0) + dx;
                    let y = i32::from(center.1) + dy;
                    if self.grid.walkable(x, y) {
                        let idx = self.grid.idx(x as u16, y as u16);
                        if self.building_at[idx] == 0 && !matches!(self.grid.tiles[idx].kind, TileKind::Farm | TileKind::Shallows) {
                            return Some((x as u16, y as u16));
                        }
                    }
                }
            }
        }
        None
    }
}

struct StateHash(u64);

impl StateHash {
    fn new() -> StateHash {
        StateHash(0xcbf2_9ce4_8422_2325)
    }

    fn u64(&mut self, value: u64) {
        self.0 = crate::rng::hash3(self.0, value, 0x5354_4154_4548_4153);
    }

    fn finish(&self) -> u64 {
        self.0
    }
}

impl Citizen {
    fn position_walkable_in(&self, grid: &Grid) -> bool {
        grid.walkable(i32::from(self.x), i32::from(self.y))
    }
}

impl Command {
    pub fn from_json(text: &str) -> Result<Command, String> {
        serde_json::from_str(text).map_err(|error| error.to_string())
    }
}

impl AgentAction {
    pub fn from_json(text: &str) -> Result<AgentAction, String> {
        serde_json::from_str(text).map_err(|error| error.to_string())
    }
}

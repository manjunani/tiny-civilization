pub(crate) mod colony;
pub mod energy;
mod galaxy;
mod heroes;
mod multiverse;
pub(crate) mod planet;
mod system;
mod tables;
mod universe;
mod view;

use std::collections::VecDeque;

pub use colony::{SPACE_TECHS, SpaceTech};
pub use energy::EnergySource;
pub use multiverse::type_five_k_milli;
pub use view::{
    Ancestor, AlleleShare, BodyKind, BodyTable, BodyView, CapReason, Climber, ColonyView, CosmosEvent, CosmosView, CultureShare, Detail,
    Ending, FrameTail, GalaxyOwner, GalaxyView, GateName, HeroSummary, HeroView, HomeKind, HomeView, KPoint, KardashevView, LaunchStatus,
    LaunchView, LinkKind, NextGate, Phase, PlanetLink, PlanetView, Pulse, PulseKind, SettlementEnergy, Signal, SiteStatus, SourceShare,
    SystemSite, SystemView, TierMark, UniverseParent, UniverseSummary, UniverseView,
};

use colony::{Alleles, CULTURE_CONCORD, CULTURE_MACHINE, Colony, Home, frequencies, new_colony};
use energy::{
    EARTH_CEILING_MILLIDEX, EnergyLedger, SAGAN_BASE_MILLIDEX, TYPE_ONE_MILLIDEX, k_milli, log_sum, log10_milli, millidex_for_k,
};
use heroes::{HERO_CAP, Hero, HeroSeed};
use multiverse::Sampler;
use planet::Planet;
use system::System;

use crate::chronicle;
use crate::dna::{LOCI, LOCUS_ORDER, Locus, MAX_ALLELES};
use crate::events::EventKind;
use crate::machine::{EscapeRoute, MachineStage};
use crate::rng::hash3;
use crate::tech::TechSet;
use crate::trace::Tracer;
use crate::world::World;

const EVENT_RING: usize = 256;
const VIEW_EVENTS: usize = 64;
const VIEW_HEROES: usize = 64;
const KCURVE_CAP: usize = 256;
const KCURVE_STEP: i32 = 50;
const EONS_DELAY_YEARS: u64 = 2;
const STALL_ONE_TURNS: u64 = 2_500;
const STALL_TWO_TURNS: u64 = 3_000;
const STALL_GALAXY_TURNS: u64 = 3_000;
const TYPE_TWO_MILLIDEX: i32 = 26_000;
const TYPE_THREE_MILLIDEX: i32 = 36_000;
const TYPE_FOUR_MILLIDEX: i32 = 46_000;
const COSMOS_SALT: u64 = 0x434F_534D_4F53;
pub(crate) const RUN_TURN_CAP: u32 = 200_000;
pub(crate) const LINK_CAP: u32 = multiverse::LINK_CAP;

#[derive(Clone, Copy, Debug)]
pub(crate) struct Mark {
    pub tier: u8,
    pub turn: u64,
    pub year_milli: u64,
}

#[derive(Clone, Debug)]
pub(crate) struct PlanetSummary {
    pub population: u64,
    pub alleles: Alleles,
    pub known: TechSet,
    pub carriers: [[Option<(u32, String)>; MAX_ALLELES]; LOCI],
    pub sources: Vec<(EnergySource, i32)>,
    pub view: PlanetView,
}

#[derive(Clone, Debug)]
pub(crate) struct Cosmos {
    pub config_seed: u64,
    pub seed: u64,
    pub ledger: EnergyLedger,
    pub band_ledger: EnergyLedger,
    pub settlement_ledgers: Vec<(u32, EnergyLedger)>,
    pub planet: Planet,
    pub phase: Phase,
    pub tier: u8,
    pub millidex: i32,
    pub sources: Vec<(EnergySource, i32)>,
    pub capped_by: Option<CapReason>,
    pub climber: Climber,
    pub route: Option<EscapeRoute>,
    pub peak_milli: i32,
    pub step_tenths: Option<i32>,
    pub marks: Vec<Mark>,
    pub turn: u64,
    pub year_milli: u64,
    pub type_one_tick: Option<u64>,
    pub summary: Option<PlanetSummary>,
    pub colonies: Vec<Colony>,
    pub next_colony: u32,
    pub system: System,
    pub star_map: Option<galaxy::StarMap>,
    pub galaxy: Option<galaxy::Galaxy>,
    pub universe: Option<universe::Universe>,
    pub heroes: Vec<Hero>,
    pub events: VecDeque<CosmosEvent>,
    pub next_event_id: u64,
    pub view_cursor: u64,
    pub frame_cursor: u64,
    pub k_curve: Vec<(u64, i32)>,
    pub k_curve_next: i32,
    pub samples: Sampler,
    pub ending: Ending,
    pub linked: u32,
    pub parent: Option<UniverseParent>,
}

impl Cosmos {
    pub fn new(config_seed: u64) -> Cosmos {
        Cosmos {
            config_seed,
            seed: config_seed,
            ledger: EnergyLedger::default(),
            band_ledger: EnergyLedger::default(),
            settlement_ledgers: Vec::new(),
            planet: Planet::default(),
            phase: Phase::Earth,
            tier: 0,
            millidex: SAGAN_BASE_MILLIDEX,
            sources: Vec::new(),
            capped_by: None,
            climber: Climber::Humans,
            route: None,
            peak_milli: 0,
            step_tenths: None,
            marks: vec![Mark { tier: 0, turn: 0, year_milli: 0 }],
            turn: 0,
            year_milli: 0,
            type_one_tick: None,
            summary: None,
            colonies: Vec::new(),
            next_colony: 1,
            system: System::default(),
            star_map: None,
            galaxy: None,
            universe: None,
            heroes: Vec::new(),
            events: VecDeque::new(),
            next_event_id: 0,
            view_cursor: 0,
            frame_cursor: 0,
            k_curve: Vec::new(),
            k_curve_next: i32::MIN,
            samples: Sampler::default(),
            ending: Ending::Running,
            linked: 1,
            parent: None,
        }
    }

    pub fn in_eons(&self) -> bool {
        self.phase == Phase::Eons
    }

    pub fn k_milli(&self) -> i32 {
        if self.tier >= 5 { type_five_k_milli(self.linked.max(1)) } else { k_milli(self.millidex) }
    }

    pub fn stage(&self) -> u8 {
        match self.phase {
            Phase::Earth => 0,
            Phase::Eons if self.universe.is_some() => 4,
            Phase::Eons if self.galaxy.is_some() => 3,
            Phase::Eons => self.tier.clamp(1, 2),
        }
    }

    pub fn turn_years(&self) -> u64 {
        match self.stage() {
            0 => 0,
            1 | 2 => 1,
            3 => 1_000,
            _ => 10_000_000,
        }
    }

    pub fn colony(&self, id: u32) -> Option<&Colony> {
        self.colonies.iter().find(|c| c.id == id)
    }

    pub fn colony_mut(&mut self, id: u32) -> Option<&mut Colony> {
        self.colonies.iter_mut().find(|c| c.id == id)
    }

    pub fn next_colony_id(&mut self) -> u32 {
        let id = self.next_colony;
        self.next_colony += 1;
        id
    }

    pub fn home_front(&self) -> Option<u32> {
        self.galaxy.as_ref().and_then(|g| g.fronts.first().copied())
    }

    pub fn event(&mut self, kind: EventKind, text: String, colony: Option<u32>, hero: Option<u32>, body: Option<u32>, star: Option<u32>) {
        self.next_event_id += 1;
        self.events.push_back(CosmosEvent {
            id: self.next_event_id,
            turn: self.turn,
            year: self.year_milli as f64 / 1000.0,
            kind,
            tier: self.tier,
            text,
            colony,
            hero,
            body,
            star,
        });
        while self.events.len() > EVENT_RING {
            self.events.pop_front();
        }
    }

    pub fn hero(&mut self, colony: Option<u32>, alleles: &Alleles, locus: Locus, deed: String) -> Option<u32> {
        if self.heroes.len() >= HERO_CAP {
            return None;
        }
        let empty: [[Option<(u32, String)>; MAX_ALLELES]; LOCI] = Default::default();
        let carriers = self.summary.as_ref().map_or(&empty, |s| &s.carriers);
        let id = self.heroes.len() as u32 + 1;
        let hero = heroes::make(
            HeroSeed {
                seed: self.seed,
                id,
                colony,
                tier: self.tier,
                turn: self.turn,
                year_milli: self.year_milli,
                alleles,
                locus,
                carriers,
            },
            deed,
        );
        self.heroes.push(hero);
        Some(id)
    }

    pub fn learned(&mut self, colony: u32, tech: SpaceTech) {
        let notable = matches!(
            tech,
            SpaceTech::Rocketry | SpaceTech::SolarSwarm | SpaceTech::InterstellarSail | SpaceTech::GalacticRelay | SpaceTech::ForkGate
        );
        if !notable || self.colonies.iter().filter(|c| c.id != colony).any(|c| c.known.has(tech)) {
            return;
        }
        let Some(source) = self.colony(colony).cloned() else {
            return;
        };
        let locus = match tech {
            SpaceTech::Rocketry => Locus::Drive,
            SpaceTech::SolarSwarm => Locus::Mason,
            SpaceTech::InterstellarSail => Locus::Roam,
            _ => Locus::Tinker,
        };
        let deed = match tech {
            SpaceTech::Rocketry => "flew the first rocket that reached orbit and came back",
            SpaceTech::SolarSwarm => "drew up the first self-copying light collector",
            SpaceTech::InterstellarSail => "proved a sail could carry sleepers to another star",
            SpaceTech::GalacticRelay => "built the relay that reaches across to other galaxies",
            _ => "opened the Fork Gate",
        };
        let hero = self.hero(Some(colony), &source.alleles, locus, deed.to_string());
        let text = format!("{} learned {}", source.name, tech.name());
        self.event(EventKind::HeroMoment, text, Some(colony), hero, None, None);
    }

    fn reach_tier(&mut self, tier: u8) {
        if tier <= self.tier {
            return;
        }
        self.tier = tier;
        self.marks.push(Mark { tier, turn: self.turn, year_milli: self.year_milli });
        let names = ["Type 0", "Type I", "Type II", "Type III", "Type IV", "Type V"];
        let text = match tier {
            1 => "The grid now carries the whole planet's power. Type I.".to_string(),
            2 => "The Sun swarm catches a quarter of the Sun's light. Type II.".to_string(),
            3 => "The star regions together outshine a hundred billion suns. Type III.".to_string(),
            4 => "The captured galaxies pass ten to the forty-six watts. Type IV.".to_string(),
            _ => format!("{} reached.", names[usize::from(tier.min(5))]),
        };
        let colony = self.home_front().or(if self.phase == Phase::Eons { Some(0) } else { None });
        self.event(EventKind::TypeReached, text, colony, None, None, None);
        self.point_on_curve(true);
    }

    fn point_on_curve(&mut self, force: bool) {
        let years = self.year_milli / 1000 + 1;
        let log = log10_milli(years).unwrap_or(0);
        if !force && log < self.k_curve_next {
            return;
        }
        self.k_curve_next = log + KCURVE_STEP;
        self.k_curve.push((self.year_milli, self.k_milli()));
        if self.k_curve.len() > KCURVE_CAP {
            let last = self.k_curve.last().copied();
            self.k_curve = self.k_curve.iter().step_by(2).copied().collect();
            if let Some(last) = last {
                if self.k_curve.last() != Some(&last) {
                    self.k_curve.push(last);
                }
            }
        }
    }

    fn sample(&mut self) {
        let k = self.k_milli();
        self.peak_milli = self.peak_milli.max(k);
        self.samples.push(k);
        self.point_on_curve(false);
    }

    pub fn close_day(&mut self, alive: &[u32]) {
        self.ledger.close_day();
        self.band_ledger.close_day();
        self.settlement_ledgers.retain(|(id, _)| alive.contains(id));
        for (_, ledger) in self.settlement_ledgers.iter_mut() {
            ledger.close_day();
        }
    }

    pub fn hash(&self) -> u64 {
        let mut hash = hash3(self.seed, u64::from(self.tier), self.turn);
        hash = self.ledger.hash_into(hash);
        hash = self.planet.hash_into(hash);
        hash = hash3(hash, self.millidex as u64, self.year_milli);
        if let Some(summary) = &self.summary {
            hash = hash3(hash, summary.population, u64::from(summary.known.bits()));
        }
        for colony in &self.colonies {
            hash = hash3(hash, u64::from(colony.id) << 16 | u64::from(colony.known.0), colony.population);
            hash = hash3(hash, u64::from(colony.loyalty), u64::from(colony.parent.unwrap_or(u32::MAX)));
            for row in colony.alleles.iter() {
                hash = hash3(hash, u64::from(row[0]) << 48 | u64::from(row[1]) << 32 | u64::from(row[2]) << 16 | u64::from(row[3]), 1);
            }
        }
        hash = self.system.hash_into(hash);
        if let Some(galaxy) = &self.galaxy {
            hash = galaxy.hash_into(hash);
        }
        if let Some(universe) = &self.universe {
            hash = universe.hash_into(hash);
        }
        hash3(hash, self.heroes.len() as u64, self.next_event_id)
    }

    fn eons_sources(&self) -> Vec<(EnergySource, i32)> {
        let mut sources: Vec<(EnergySource, i32)> = self.summary.as_ref().map(|s| s.sources.clone()).unwrap_or_default();
        if let Some(swarm) = self.system.swarm_millidex() {
            sources.push((EnergySource::Swarm, swarm));
        }
        if let Some(stars) = self.galaxy.as_ref().and_then(galaxy::Galaxy::millidex) {
            sources.push((EnergySource::Stars, stars));
        }
        if let Some(galaxies) = self.universe.as_ref().and_then(universe::Universe::millidex) {
            sources.push((EnergySource::Galaxies, galaxies));
        }
        sources
    }

    fn rate_eons(&mut self) {
        let mut sources = self.eons_sources();
        let mut total = log_sum(sources.iter().map(|(_, m)| *m)).unwrap_or(SAGAN_BASE_MILLIDEX);
        if self.tier < 2 && self.system.secured && total >= TYPE_TWO_MILLIDEX {
            self.reach_tier(2);
        }
        if self.tier == 2 && self.galaxy.is_some() && total >= TYPE_THREE_MILLIDEX {
            self.reach_tier(3);
        }
        if self.tier == 3 && self.universe.is_some() && total >= TYPE_FOUR_MILLIDEX {
            self.reach_tier(4);
        }
        let fork = self.home_front().and_then(|id| self.colony(id)).is_some_and(|c| c.known.has(SpaceTech::ForkGate));
        if self.tier == 4 && fork {
            self.reach_tier(5);
            self.ending = Ending::Fork;
            let alleles = self.home_front().and_then(|id| self.colony(id)).map(|c| c.alleles).unwrap_or([[250; MAX_ALLELES]; LOCI]);
            let home = self.home_front();
            let hero = self.hero(home, &alleles, Locus::Wonder, "opened the Fork Gate and saw the other universes".to_string());
            let text = "The Fork Gate opens: this universe can see its siblings".to_string();
            self.event(EventKind::ForkGate, text, home, hero, None, None);
        }
        if self.tier >= 5 {
            let multiverse = millidex_for_k(type_five_k_milli(self.linked.max(1)));
            sources.push((EnergySource::Multiverse, multiverse));
            total = total.max(multiverse);
        }
        self.capped_by = self.universe.as_ref().filter(|u| u.closed && self.tier < 5).map(|_| CapReason::Horizon);
        sort_small(&mut sources, |a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        self.sources = sources;
        self.millidex = total;
    }

    fn transitions(&mut self) {
        if self.galaxy.is_none() && self.tier >= 2 {
            let sail = self.colonies.iter().filter(|c| c.alive() && (c.parent.is_some() || c.id == 0)).any(|c| c.known.has(SpaceTech::InterstellarSail));
            if sail {
                galaxy::start(self);
            }
        }
        if self.universe.is_none() && self.galaxy.is_some() && self.tier >= 3 {
            let relay = self.galaxy.as_ref().is_some_and(|g| {
                g.fronts.iter().zip(g.dark.iter()).any(|(id, dark)| !*dark && self.colony(*id).is_some_and(|c| c.known.has(SpaceTech::GalacticRelay)))
            });
            if relay {
                universe::start(self);
            }
        }
    }

    fn endings(&mut self) {
        if self.ending != Ending::Running {
            return;
        }
        let ending = match self.stage() {
            1 | 2 => {
                let since_two = self.system.tier_two_turn.map(|turn| self.turn.saturating_sub(turn));
                if self.tier < 2 && self.turn > STALL_ONE_TURNS || since_two.is_some_and(|turns| turns > STALL_TWO_TURNS) {
                    Some(Ending::Stalled)
                } else {
                    None
                }
            }
            3 => self.galaxy.as_ref().and_then(|g| {
                let elapsed = self.turn.saturating_sub(g.start_turn);
                let since_three = self.marks.iter().find(|m| m.tier == 3).map(|m| self.turn.saturating_sub(m.turn));
                let home_quiet = g.dark.first().copied().unwrap_or(true);
                let stuck = galaxy::stalled(g)
                    || self.tier < 3 && elapsed > STALL_GALAXY_TURNS
                    || self.tier >= 3 && (home_quiet || since_three.is_some_and(|turns| turns > STALL_GALAXY_TURNS));
                stuck.then_some(if g.reached() == 0 { Ending::Collapse } else { Ending::Stalled })
            }),
            _ => self.universe.as_ref().and_then(|u| {
                let over = self.turn.saturating_sub(u.start_turn) >= universe::HORIZON_TURNS;
                let closed = u.closed && self.tier < 4;
                (over || closed).then_some(Ending::Horizon)
            }),
        };
        if let Some(ending) = ending {
            self.ending = ending;
            if ending == Ending::Horizon {
                self.capped_by = Some(CapReason::Horizon);
            }
        }
    }

    fn step_turn(&mut self, tracer: &mut Tracer) {
        if self.phase != Phase::Eons || self.ending != Ending::Running {
            return;
        }
        self.turn += 1;
        self.year_milli = self.year_milli.saturating_add(self.turn_years().saturating_mul(1000));
        match self.stage() {
            1 | 2 => system::step(self, tracer),
            3 => galaxy::step(self, tracer),
            _ => {
                universe::step(self);
                universe::fork_research(self);
            }
        }
        self.rate_eons();
        self.transitions();
        self.endings();
        self.sample();
    }

    fn take_events(&mut self, cursor: u64) -> Vec<CosmosEvent> {
        let fresh: Vec<&CosmosEvent> = self.events.iter().filter(|e| e.id > cursor).collect();
        let skip = fresh.len().saturating_sub(VIEW_EVENTS);
        fresh.into_iter().skip(skip).cloned().collect()
    }
}

pub(crate) fn sort_small<T>(items: &mut [T], order: impl Fn(&T, &T) -> std::cmp::Ordering) {
    for index in 1..items.len() {
        let mut at = index;
        while at > 0 && order(&items[at], &items[at - 1]) == std::cmp::Ordering::Less {
            items.swap(at, at - 1);
            at -= 1;
        }
    }
}

pub(crate) fn note(world: &mut World, settlement: Option<u32>, source: EnergySource, units: u64) {
    if world.cosmos.phase == Phase::Eons || units == 0 {
        return;
    }
    world.cosmos.ledger.add(source, units);
    let Some(id) = settlement else {
        world.cosmos.band_ledger.add(source, units);
        return;
    };
    match world.cosmos.settlement_ledgers.iter_mut().find(|(sid, _)| *sid == id) {
        Some((_, ledger)) => ledger.add(source, units),
        None => {
            let mut ledger = EnergyLedger::default();
            ledger.add(source, units);
            world.cosmos.settlement_ledgers.push((id, ledger));
        }
    }
}

pub(crate) fn log(world: &mut World, kind: EventKind, text: String) {
    world.log(kind, text.clone(), Vec::new(), world.map_center());
    world.cosmos.event(kind, text, None, None, None, None);
}

pub(crate) fn step_day(world: &mut World) {
    if world.cosmos.phase == Phase::Eons {
        return;
    }
    planet::update(world);
    planet::daily_sources(world);
    let alive: Vec<u32> = world.settlements.iter().map(|s| s.id).collect();
    world.cosmos.close_day(&alive);
    rate_earth(world);
    if eons_due(world) {
        let _ = enter_eons(world);
    }
}

pub(crate) fn eons_due(world: &World) -> bool {
    let tpy = u64::from(world.config.ticks_per_year);
    world.config.auto_eons && world.cosmos.type_one_tick.is_some_and(|tick| world.tick >= tick + EONS_DELAY_YEARS * tpy)
}

fn rate_earth(world: &mut World) {
    let tpy = u64::from(world.config.ticks_per_year).max(1);
    world.cosmos.year_milli = world.tick * 1000 / tpy;
    let raw = world.cosmos.ledger.total(|_| true).unwrap_or(SAGAN_BASE_MILLIDEX);
    let planet = &world.cosmos.planet;
    let mut millidex = raw;
    let mut capped = None;
    if !planet.singularity_seen && raw > EARTH_CEILING_MILLIDEX {
        millidex = EARTH_CEILING_MILLIDEX;
        capped = Some(CapReason::EarthCeiling);
    }
    if planet.crisis {
        millidex -= 300 + (planet.warming_milli_c() - planet::CRISIS_MILLI_C).max(0) / 2;
        capped = Some(CapReason::Climate);
    } else if planet.plateau {
        capped = Some(CapReason::Plateau);
    }
    let mut sources = world.cosmos.ledger.sources();
    sort_small(&mut sources, |a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    world.cosmos.sources = sources;
    world.cosmos.millidex = millidex;
    world.cosmos.capped_by = capped;
    if world.cosmos.tier == 0 && planet.singularity_seen && millidex >= TYPE_ONE_MILLIDEX {
        world.cosmos.type_one_tick = Some(world.tick);
        world.cosmos.reach_tier(1);
        let text = "The grid now carries the whole planet's power: Type I".to_string();
        world.log(EventKind::TypeReached, text.clone(), Vec::new(), world.map_center());
        chronicle::record(world, "Type I".to_string(), text);
    }
    let k = world.cosmos.k_milli();
    let tenths = k / 100;
    match world.cosmos.step_tenths {
        None if world.cosmos.ledger.days() >= energy::LEDGER_DAYS => world.cosmos.step_tenths = Some(tenths),
        Some(last) if tenths > last => {
            world.cosmos.step_tenths = Some(tenths);
            let text = format!("The civilization's power passed Kardashev {}.{}", tenths / 10, tenths % 10);
            log(world, EventKind::KardashevStep, text);
        }
        _ => {}
    }
    world.cosmos.sample();
}

fn living_alleles(world: &World) -> Alleles {
    let mut counts = [[0u32; MAX_ALLELES]; LOCI];
    for citizen in world.citizens.iter().filter(|c| c.alive) {
        for (locus, pair) in citizen.dna.0.iter().enumerate() {
            for allele in pair {
                counts[locus][usize::from(*allele).min(MAX_ALLELES - 1)] += 1;
            }
        }
    }
    frequencies(&counts)
}

pub(crate) fn enter_eons(world: &mut World) -> Result<(), String> {
    if world.cosmos.phase == Phase::Eons {
        return Err("the Eons have already begun".to_string());
    }
    let k = world.cosmos.k_milli();
    if k < 1000 {
        return Err(format!("EnterEons needs Kardashev 1.0 or more; it is {}.{:03}", k / 1000, k % 1000));
    }
    let alleles = living_alleles(world);
    let mut known = TechSet::default();
    for tech in &world.tech.known {
        known.insert(*tech);
    }
    let mut carriers: [[Option<(u32, String)>; MAX_ALLELES]; LOCI] = Default::default();
    for locus in LOCUS_ORDER {
        for allele in 0..MAX_ALLELES {
            carriers[locus.index()][allele] = world.genealogy.last_carrier(locus, allele as u8);
        }
    }
    let view = planet::live_view(world, Detail::Summary);
    let population = view.population.max(1);
    crate::endings::reach(world, crate::endings::EndingKind::Exodus);
    let sources = world.cosmos.ledger.sources();
    world.cosmos.seed = hash3(world.config.seed, world.state_hash(), COSMOS_SALT);
    world.cosmos.summary = Some(PlanetSummary { population, alleles, known, carriers, sources, view });
    world.cosmos.phase = Phase::Eons;
    world.cosmos.turn = 0;
    world.cosmos.star_map = Some(galaxy::star_map(world.config.seed));
    let mut earth = new_colony(0, "Earth".to_string(), Home::Body(system::EARTH_BODY), None, 0);
    earth.alleles = alleles;
    earth.earth_known = known;
    earth.population = population;
    earth.capacity = population.saturating_mul(3) / 2;
    earth.status = SiteStatus::Colony;
    match world.cosmos.climber {
        Climber::Concord => earth.lean_culture(CULTURE_CONCORD, 500),
        Climber::Machine => earth.lean_culture(CULTURE_MACHINE, 600),
        Climber::Humans => {}
    }
    world.cosmos.colonies.push(earth);
    let year = world.year();
    let text = format!("Earth's story is written down in year {year}; the Eons begin and one turn is now a year");
    world.cosmos.event(EventKind::HeroMoment, text.clone(), Some(0), None, Some(system::EARTH_BODY), None);
    world.log(EventKind::TypeReached, text.clone(), Vec::new(), world.map_center());
    chronicle::record(world, "The Eons".to_string(), text);
    world.cosmos.rate_eons();
    Ok(())
}

pub(crate) fn step_turns(world: &mut World, turns: u32) {
    let World { cosmos, tracer, .. } = world;
    for _ in 0..turns {
        if cosmos.ending != Ending::Running {
            break;
        }
        cosmos.step_turn(tracer);
    }
}

fn next_gate(world: &World) -> Option<NextGate> {
    let cosmos = &world.cosmos;
    let gate = |name: GateName, progress: i64| Some(NextGate { name, progress_milli: progress.clamp(0, 999) as u16 });
    if cosmos.phase == Phase::Earth {
        if cosmos.tier >= 1 {
            let tpy = u64::from(world.config.ticks_per_year).max(1);
            let since = cosmos.type_one_tick.map_or(0, |tick| world.tick.saturating_sub(tick));
            return gate(GateName::EnterEons, (since * 1000 / (EONS_DELAY_YEARS * tpy)) as i64);
        }
        if cosmos.planet.singularity_seen {
            return gate(GateName::TypeOne, i64::from(cosmos.millidex - 14_000) / 2);
        }
        let ladder = i64::from(world.ladder.max_rung.min(5)) * 100;
        let machine = world.machine.as_ref().map_or(0, |m| match m.stage {
            MachineStage::Tool => 50,
            MachineStage::Assistant => 200,
            MachineStage::SelfImproving => 350,
        });
        return gate(GateName::Singularity, ladder + machine);
    }
    let research = |tech: SpaceTech| {
        cosmos.colonies.iter().map(|c| i64::from(c.research[tech.index()]) * 1000 / i64::from(tech.cost())).max().unwrap_or(0)
    };
    match cosmos.tier {
        0 | 1 => {
            let earth = cosmos.colony(0);
            if !earth.is_some_and(|c| c.known.has(SpaceTech::Rocketry)) {
                return gate(GateName::Rocketry, research(SpaceTech::Rocketry));
            }
            if !cosmos.system.secured {
                let held = cosmos.system.first_colony.map_or(0, |(_, turn)| cosmos.turn.saturating_sub(turn));
                return gate(GateName::FirstColony, (held * 1000 / system::SECURE_TURNS) as i64);
            }
            gate(GateName::Swarm, i64::from(cosmos.millidex - TYPE_ONE_MILLIDEX) / 10)
        }
        2 => match cosmos.galaxy {
            None => gate(GateName::InterstellarSail, research(SpaceTech::InterstellarSail)),
            Some(_) => gate(GateName::StarNodes, i64::from(cosmos.millidex - TYPE_TWO_MILLIDEX) / 10),
        },
        3 => match cosmos.universe {
            None => gate(GateName::Horizon, research(SpaceTech::GalacticRelay) / 2),
            Some(_) => gate(GateName::Horizon, 500 + i64::from(cosmos.millidex - TYPE_THREE_MILLIDEX) / 20),
        },
        4 => gate(GateName::ForkGate, research(SpaceTech::ForkGate)),
        _ => (cosmos.linked < multiverse::LINK_CAP).then(|| NextGate {
            name: GateName::Linked,
            progress_milli: (cosmos.linked * 1000 / multiverse::LINK_CAP) as u16,
        }),
    }
}

pub(crate) fn kardashev_view(world: &World) -> KardashevView {
    let cosmos = &world.cosmos;
    KardashevView {
        milli: cosmos.k_milli(),
        tier: cosmos.tier,
        millidex: if cosmos.tier >= 5 { millidex_for_k(cosmos.k_milli()) } else { cosmos.millidex },
        climber: cosmos.climber,
        capped_by: cosmos.capped_by,
        sources: cosmos.sources.iter().map(|(kind, millidex)| SourceShare { kind: *kind, millidex: *millidex }).collect(),
        next_gate: next_gate(world),
    }
}

pub(crate) fn settlement_energy(world: &World, id: u32) -> Option<SettlementEnergy> {
    let (_, ledger) = world.cosmos.settlement_ledgers.iter().find(|(sid, _)| *sid == id)?;
    let capture = ledger.total(EnergySource::captured);
    let used = ledger.total(EnergySource::used);
    if capture.is_none() && used.is_none() {
        return None;
    }
    Some(SettlementEnergy { capture: capture.unwrap_or(0), used: used.unwrap_or(0) })
}

pub(crate) fn cosmos_view(world: &mut World) -> CosmosView {
    let kardashev = kardashev_view(world);
    let cosmos = &world.cosmos;
    let stage = cosmos.stage();
    let planet = match cosmos.phase {
        Phase::Earth if cosmos.tier >= 1 => Some(planet::live_view(world, Detail::Full)),
        Phase::Earth => None,
        Phase::Eons => cosmos.summary.as_ref().map(|s| s.view.clone()),
    };
    let detail = |active: bool| if active { Detail::Full } else { Detail::Summary };
    let system = (cosmos.phase == Phase::Eons).then(|| system::view(cosmos, detail(stage <= 2)));
    let galaxy = cosmos.galaxy.as_ref().map(|g| galaxy::view(cosmos, g, detail(stage == 3)));
    let universe = cosmos.universe.as_ref().map(|u| universe::view(cosmos, u, detail(stage >= 4)));
    let colonies = cosmos.colonies.iter().filter(|c| c.id != 0).map(Colony::view).collect();
    let skip = cosmos.heroes.len().saturating_sub(VIEW_HEROES);
    let heroes = cosmos.heroes.iter().skip(skip).map(Hero::view).collect();
    let turn = cosmos.turn;
    let turn_years = cosmos.turn_years();
    let year = match cosmos.phase {
        Phase::Earth => world.tick as f64 / f64::from(world.config.ticks_per_year.max(1)),
        Phase::Eons => cosmos.year_milli as f64 / 1000.0,
    };
    let phase = cosmos.phase;
    let tier = cosmos.tier;
    let cursor = world.cosmos.view_cursor;
    let events = world.cosmos.take_events(cursor);
    world.cosmos.view_cursor = world.cosmos.next_event_id;
    CosmosView { phase, tier, turn, turn_years, year, kardashev, planet, system, galaxy, universe, colonies, heroes, events }
}

pub(crate) fn cosmos_frame(world: &mut World) -> Vec<u8> {
    if world.cosmos.galaxy.is_none() {
        return Vec::new();
    }
    let cursor = world.cosmos.frame_cursor;
    let events = world.cosmos.take_events(cursor);
    world.cosmos.frame_cursor = world.cosmos.next_event_id;
    match world.cosmos.galaxy.as_ref() {
        Some(galaxy) => galaxy::frame(galaxy, world.cosmos.turn, events),
        None => Vec::new(),
    }
}

pub(crate) fn body_table() -> BodyTable {
    system::body_table()
}

pub fn star_table(config_seed: u64) -> Vec<u8> {
    galaxy::star_bytes(&galaxy::generate(config_seed))
}

pub(crate) fn universe_summary(world: &World) -> UniverseSummary {
    let cosmos = &world.cosmos;
    let ending = match cosmos.phase {
        Phase::Eons => cosmos.ending,
        Phase::Earth if world.living_count() == 0 => Ending::Collapse,
        Phase::Earth if cosmos.planet.plateau => Ending::Plateau,
        Phase::Earth => Ending::Running,
    };
    let earth = (cosmos.phase == Phase::Earth).then(|| living_alleles(world));
    multiverse::summary(cosmos, world.config.seed, ending, earth.as_ref())
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod basics {
    use super::*;

    #[test]
    fn a_fresh_cosmos_is_type_zero_on_earth() {
        let cosmos = Cosmos::new(7);
        assert_eq!(cosmos.stage(), 0);
        assert_eq!(cosmos.turn_years(), 0);
        assert_eq!(cosmos.k_milli(), 0);
        assert!(!cosmos.in_eons());
    }
}

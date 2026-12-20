use super::Cosmos;
use super::colony::{
    CULTURE_CONCORD, CULTURE_FREE, CULTURE_MACHINE, Colony, ColonyChoice, Home, Options, SpaceTech, decide, drift, genetic_distance,
    new_colony, sample_founders, select,
};
use super::energy::{log10_milli, ratio_milli};
use super::view::{BodyKind, BodyTable, BodyView, Climber, LaunchStatus, LaunchView, SiteStatus, SystemSite, SystemView, Detail};
use crate::dna::Locus;
use crate::events::EventKind;
use crate::rng::hash3;
use crate::trace::{Scope, Tracer};

pub(crate) const BODIES: usize = 10;
pub(crate) const EARTH_BODY: u32 = 1;
pub(crate) const SWARM_BODY: u32 = 9;
pub(crate) const SITES: [u32; 7] = [1, 2, 3, 4, 6, 7, 8];
pub(crate) const SYSTEM_COLONY_CAP: usize = 16;
pub(crate) const COLLECTOR_MILLIDEX: i32 = 20_000;
pub(crate) const SUN_COLLECTORS: u64 = 3_828_000;
pub(crate) const SECURE_TURNS: u64 = 50;
const LAUNCH_CAP: usize = 4;
const RAID_COOLDOWN: u64 = 10;
const LAUNCH_HISTORY: usize = 12;
const LAUNCH_SALT: u64 = 0x4C41_554E;
const LOSS_SALT: u64 = 0x4C4F_5353;
const DRIFT_SALT: u64 = 0x4452_4946;
const MILESTONES: [u16; 5] = [10, 100, 262, 500, 1000];

struct BodySpec {
    name: &'static str,
    short: &'static str,
    kind: BodyKind,
    parent: Option<u32>,
    orbit_micro_au: u64,
    period_hours: u64,
    phase_milli: u16,
    radius_km: u32,
    gravity_milli: u32,
    capacity: u64,
    hops: u64,
}

const BODY_SPECS: [BodySpec; BODIES] = [
    BodySpec { name: "Sun", short: "Sol", kind: BodyKind::Star, parent: None, orbit_micro_au: 0, period_hours: 0, phase_milli: 0, radius_km: 696_340, gravity_milli: 27_940, capacity: 0, hops: 0 },
    BodySpec { name: "Earth", short: "Earth", kind: BodyKind::Planet, parent: Some(0), orbit_micro_au: 1_000_000, period_hours: 8_766, phase_milli: 0, radius_km: 6_371, gravity_milli: 1_000, capacity: 0, hops: 0 },
    BodySpec { name: "Moon", short: "Luna", kind: BodyKind::Moon, parent: Some(1), orbit_micro_au: 2_570, period_hours: 656, phase_milli: 250, radius_km: 1_737, gravity_milli: 166, capacity: 20_000_000, hops: 1 },
    BodySpec { name: "Mars", short: "Ares", kind: BodyKind::Planet, parent: Some(0), orbit_micro_au: 1_523_700, period_hours: 16_488, phase_milli: 410, radius_km: 3_390, gravity_milli: 379, capacity: 400_000_000, hops: 2 },
    BodySpec { name: "The Belt", short: "Ceres", kind: BodyKind::Belt, parent: Some(0), orbit_micro_au: 2_770_000, period_hours: 40_338, phase_milli: 120, radius_km: 470, gravity_milli: 28, capacity: 60_000_000, hops: 3 },
    BodySpec { name: "Jupiter", short: "Jove", kind: BodyKind::Planet, parent: Some(0), orbit_micro_au: 5_203_400, period_hours: 103_928, phase_milli: 690, radius_km: 69_911, gravity_milli: 2_528, capacity: 0, hops: 5 },
    BodySpec { name: "Europa", short: "Europa", kind: BodyKind::Moon, parent: Some(5), orbit_micro_au: 4_486, period_hours: 85, phase_milli: 30, radius_km: 1_561, gravity_milli: 134, capacity: 20_000_000, hops: 5 },
    BodySpec { name: "Ganymede", short: "Ganymede", kind: BodyKind::Moon, parent: Some(5), orbit_micro_au: 7_155, period_hours: 172, phase_milli: 540, radius_km: 2_634, gravity_milli: 146, capacity: 30_000_000, hops: 5 },
    BodySpec { name: "Callisto", short: "Callisto", kind: BodyKind::Moon, parent: Some(5), orbit_micro_au: 12_585, period_hours: 401, phase_milli: 810, radius_km: 2_410, gravity_milli: 126, capacity: 20_000_000, hops: 6 },
    BodySpec { name: "Sun swarm", short: "Swarm", kind: BodyKind::Swarm, parent: Some(0), orbit_micro_au: 800_000, period_hours: 6_272, phase_milli: 0, radius_km: 0, gravity_milli: 0, capacity: 0, hops: 1 },
];

pub(crate) fn body_table() -> BodyTable {
    let bodies = BODY_SPECS
        .iter()
        .enumerate()
        .map(|(id, spec)| BodyView {
            id: id as u32,
            name: spec.name.to_string(),
            kind: spec.kind,
            parent: spec.parent,
            orbit_micro_au: spec.orbit_micro_au,
            period_hours: spec.period_hours,
            phase_milli: spec.phase_milli,
            radius_km: spec.radius_km,
            gravity_milli: spec.gravity_milli,
        })
        .collect();
    BodyTable { version: 1, bodies }
}

pub(crate) fn body_name(body: u32) -> &'static str {
    BODY_SPECS.get(body as usize).map_or("the void", |spec| spec.name)
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Launch {
    pub id: u32,
    pub from: u32,
    pub to: u32,
    pub launched: u64,
    pub arrive: u64,
    pub status: LaunchStatus,
    pub hero: Option<u32>,
    pub colony: u32,
    pub settlers: u64,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct System {
    pub site_colony: [Option<u32>; BODIES],
    pub site_lost: [bool; BODIES],
    pub launches: Vec<Launch>,
    pub next_launch_id: u32,
    pub launches_made: u32,
    pub collectors: u64,
    pub first_colony: Option<(u32, u64)>,
    pub secured: bool,
    pub milestones: u8,
    pub tier_two_turn: Option<u64>,
}

impl System {
    pub fn swarm_millidex(&self) -> Option<i32> {
        log10_milli(self.collectors).map(|log| COLLECTOR_MILLIDEX + log)
    }

    pub fn share_milli(&self) -> u16 {
        ratio_milli(self.collectors, SUN_COLLECTORS)
    }

    pub fn reliability(&self, known: super::colony::SpaceSet) -> u64 {
        let base = 640 + u64::from(self.launches_made.min(15)) * 20;
        let yards = if known.has(SpaceTech::OrbitalYards) { 40 } else { 0 };
        (base + yards).min(975)
    }

    pub fn hash_into(&self, mut hash: u64) -> u64 {
        for (slot, colony) in self.site_colony.iter().enumerate() {
            hash = hash3(hash, slot as u64, u64::from(colony.unwrap_or(u32::MAX)));
        }
        for launch in &self.launches {
            hash = hash3(hash, u64::from(launch.id) << 32 | u64::from(launch.to), launch.arrive);
        }
        hash3(hash, self.collectors, u64::from(self.launches_made) << 8 | u64::from(self.secured))
    }
}

pub(crate) fn earth_index(cosmos: &Cosmos) -> Option<usize> {
    cosmos.colonies.iter().position(|c| c.id == 0)
}

fn travel(from: u32, to: u32, known: super::colony::SpaceSet) -> u64 {
    let a = BODY_SPECS[from as usize].hops;
    let b = BODY_SPECS[to as usize].hops;
    let hops = a.abs_diff(b).max(1);
    let fusion = known.has(SpaceTech::Fusion);
    if fusion { hops.div_ceil(2) } else { hops }
}

fn home_body(colony: &Colony) -> Option<u32> {
    match colony.home {
        Home::Body(body) => Some(body),
        _ => None,
    }
}

pub(crate) fn step(cosmos: &mut Cosmos, tracer: &mut Tracer) {
    arrivals(cosmos);
    let ids: Vec<u32> = cosmos.colonies.iter().filter(|c| c.alive() && matches!(c.home, Home::Body(_))).map(|c| c.id).collect();
    for id in ids {
        act(cosmos, tracer, id);
    }
    share_knowledge(cosmos);
    swarm(cosmos);
    secure(cosmos);
    for colony in cosmos.colonies.iter_mut().filter(|c| matches!(c.home, Home::Body(_))) {
        colony.millidex = log10_milli(colony.population).map_or(0, |log| 4_000 + log);
        colony.status = match colony.population {
            0 => SiteStatus::Lost,
            p if p < 100_000 => SiteStatus::Outpost,
            _ => SiteStatus::Colony,
        };
    }
    if cosmos.tier >= 2 && cosmos.system.tier_two_turn.is_none() {
        cosmos.system.tier_two_turn = Some(cosmos.turn);
    }
}

fn arrivals(cosmos: &mut Cosmos) {
    let turn = cosmos.turn;
    let due: Vec<usize> =
        (0..cosmos.system.launches.len()).filter(|i| cosmos.system.launches[*i].status == LaunchStatus::InFlight && cosmos.system.launches[*i].arrive <= turn).collect();
    for index in due {
        let launch = cosmos.system.launches[index];
        let Some(source) = cosmos.colony(launch.colony).cloned() else {
            cosmos.system.launches[index].status = LaunchStatus::Failed;
            continue;
        };
        let reliability = cosmos.system.reliability(source.known);
        let roll = hash3(cosmos.seed ^ LAUNCH_SALT, u64::from(launch.id), 0) % 1000;
        if roll >= reliability {
            cosmos.system.launches[index].status = LaunchStatus::Failed;
            let target = body_name(launch.to);
            let hero = cosmos.hero(Some(source.id), &source.alleles, Locus::Ward, format!("brought the crippled {target} flight home and saved most of its crew"));
            cosmos.system.launches[index].hero = hero;
            let text = format!("A launch from {} to {target} failed in flight", source.name);
            cosmos.event(EventKind::LaunchFailed, text, Some(source.id), hero, Some(launch.to), None);
            continue;
        }
        cosmos.system.launches[index].status = LaunchStatus::Landed;
        land(cosmos, &source, launch);
    }
    let mut done: Vec<Launch> = cosmos.system.launches.iter().filter(|l| l.status != LaunchStatus::InFlight).copied().collect();
    let flying: Vec<Launch> = cosmos.system.launches.iter().filter(|l| l.status == LaunchStatus::InFlight).copied().collect();
    let keep = done.len().saturating_sub(LAUNCH_HISTORY);
    done.drain(0..keep);
    cosmos.system.launches = flying.into_iter().chain(done).collect();
    super::sort_small(&mut cosmos.system.launches, |a, b| a.id.cmp(&b.id));
}

fn land(cosmos: &mut Cosmos, source: &Colony, launch: Launch) {
    let body = launch.to as usize;
    if let Some(existing) = cosmos.system.site_colony[body] {
        if let Some(colony) = cosmos.colony_mut(existing) {
            colony.population = colony.population.saturating_add(launch.settlers);
            return;
        }
    }
    if cosmos.colonies.iter().filter(|c| matches!(c.home, Home::Body(_))).count() > SYSTEM_COLONY_CAP {
        return;
    }
    let id = cosmos.next_colony_id();
    let suffix = match cosmos.climber {
        Climber::Concord => "Concord",
        Climber::Machine => "Works",
        Climber::Humans => "Colony",
    };
    let name = format!("{} {suffix}", BODY_SPECS[body].short);
    let mut colony = new_colony(id, name.clone(), Home::Body(launch.to), Some(source), cosmos.turn);
    colony.alleles = sample_founders(&source.alleles, 12, cosmos.seed, u64::from(id) << 16 | u64::from(launch.id));
    colony.population = launch.settlers;
    colony.capacity = BODY_SPECS[body].capacity;
    colony.loyalty = 900;
    let lean = match cosmos.climber {
        Climber::Concord => CULTURE_CONCORD,
        Climber::Machine => CULTURE_MACHINE,
        Climber::Humans => super::colony::CULTURE_FRONTIER,
    };
    colony.lean_culture(lean, 200);
    let alleles = colony.alleles;
    let first = cosmos.system.site_lost.iter().all(|lost| !lost) && cosmos.system.site_colony.iter().all(Option::is_none);
    cosmos.colonies.push(colony);
    cosmos.system.site_colony[body] = Some(id);
    cosmos.system.site_lost[body] = false;
    let place = BODY_SPECS[body].name;
    let hero = cosmos.hero(Some(id), &alleles, Locus::Hardy, format!("led the first landing on {place} and kept the camp alive through its first year"));
    if let Some(colony) = cosmos.colony_mut(id) {
        colony.founder = hero;
    }
    let text = if first { format!("{name} is founded on {place}, the first home off Earth") } else { format!("{name} is founded on {place}") };
    cosmos.event(EventKind::ColonyFounded, text, Some(id), hero, Some(launch.to), None);
    if cosmos.system.first_colony.is_none() {
        cosmos.system.first_colony = Some((id, cosmos.turn));
    }
}

fn act(cosmos: &mut Cosmos, tracer: &mut Tracer, id: u32) {
    let turn = cosmos.turn;
    let seed = cosmos.seed;
    let Some(index) = cosmos.colonies.iter().position(|c| c.id == id) else {
        return;
    };
    let earth = id == 0;
    {
        let colony = &mut cosmos.colonies[index];
        let rate = if earth { 4 } else { 30 + colony.drive(Locus::Bloom) / 40 };
        let capacity = colony.capacity.max(1);
        let room = capacity.saturating_sub(colony.population);
        let growth = (u128::from(colony.population) * u128::from(rate) * u128::from(room) / u128::from(capacity) / 1000) as u64;
        colony.population = colony.population.saturating_add(growth.max(u64::from(room > 0 && colony.population > 0)));
        if !earth {
            drift(&mut colony.alleles, colony.population, seed, turn, DRIFT_SALT ^ u64::from(id));
            let gravity = home_body(colony).map_or(1000, |body| BODY_SPECS[body as usize].gravity_milli);
            if gravity < 400 {
                select(&mut colony.alleles, Locus::Hardy, 3, 1);
            }
        }
    }
    if !earth && lost_this_turn(cosmos, index) {
        let colony = cosmos.colonies[index].clone();
        let body = home_body(&colony).unwrap_or(0);
        cosmos.colonies[index].population = 0;
        cosmos.colonies[index].status = SiteStatus::Lost;
        cosmos.system.site_colony[body as usize] = None;
        cosmos.system.site_lost[body as usize] = true;
        if cosmos.system.first_colony.is_some_and(|(first, _)| first == id) && !cosmos.system.secured {
            cosmos.system.first_colony = None;
        }
        let text = format!(
            "{} on {} was lost; its last {} did not survive",
            colony.name,
            body_name(body),
            crate::text::count(u64::from(colony.population), "person", "people")
        );
        cosmos.event(EventKind::ColonyLost, text, Some(id), None, Some(body), None);
        return;
    }
    let colony = cosmos.colonies[index].clone();
    let parent = colony.parent.and_then(|p| cosmos.colony(p)).cloned();
    if let Some(parent) = &parent {
        let body = home_body(&colony).unwrap_or(EARTH_BODY);
        let distance = BODY_SPECS[body as usize].hops as u16;
        let genes = (genetic_distance(&colony.alleles, &parent.alleles) / 40) as u16;
        let loss = 1 + distance + genes + u16::from(colony.top_culture() != parent.top_culture());
        cosmos.colonies[index].loyalty = colony.loyalty.saturating_sub(loss);
    }
    let in_flight = cosmos.system.launches.iter().filter(|l| l.status == LaunchStatus::InFlight).count();
    let target = launch_target(cosmos);
    let options = Options {
        can_build: colony.known.has(SpaceTech::OrbitalYards),
        can_launch: colony.known.has(SpaceTech::Rocketry) && in_flight < LAUNCH_CAP && target.is_some() && colony.population >= 20_000,
        can_trade: parent.is_some(),
        can_secede: parent.is_some() && !earth,
        can_raid: colony.parent.is_none() && !earth && cosmos.system.collectors > 0 && turn >= colony.last_raid + RAID_COOLDOWN,
    };
    let scored = decide(&cosmos.colonies[index], options, seed, turn);
    tracer.record_colony(Scope::Colony, turn, id, &scored);
    let choice = scored.first().map_or(ColonyChoice::Grow, |(_, choice)| *choice);
    let focused = choice == ColonyChoice::Research;
    let points = cosmos.colonies[index].research_points(focused);
    let galaxy_ready = cosmos.tier >= 2;
    if let Some(tech) = cosmos.colonies[index].study(points, |tech| tech < SpaceTech::InterstellarSail || galaxy_ready && tech == SpaceTech::InterstellarSail) {
        cosmos.learned(id, tech);
    }
    match choice {
        ColonyChoice::Grow => {
            let colony = &mut cosmos.colonies[index];
            let room = colony.capacity.saturating_sub(colony.population);
            colony.population = colony.population.saturating_add(room / 50);
        }
        ColonyChoice::Build => build(cosmos, index),
        ColonyChoice::Launch => {
            if let Some(to) = target {
                launch(cosmos, index, to);
            }
        }
        ColonyChoice::Trade => {
            let colony = &mut cosmos.colonies[index];
            colony.loyalty = (colony.loyalty + 40).min(1000);
        }
        ColonyChoice::Research => {}
        ColonyChoice::Secede => secede(cosmos, index),
        ColonyChoice::Raid => raid(cosmos, index),
    }
}

fn lost_this_turn(cosmos: &Cosmos, index: usize) -> bool {
    let colony = &cosmos.colonies[index];
    if colony.population >= 50_000 {
        return false;
    }
    let hardy = colony.drive(Locus::Hardy);
    let chance = 30u32.saturating_sub(hardy / 40);
    hash3(cosmos.seed ^ LOSS_SALT, u64::from(colony.id), cosmos.turn) % 1000 < u64::from(chance)
}

fn launch_target(cosmos: &Cosmos) -> Option<u32> {
    let flying: Vec<u32> = cosmos.system.launches.iter().filter(|l| l.status == LaunchStatus::InFlight).map(|l| l.to).collect();
    SITES
        .iter()
        .copied()
        .filter(|body| *body != EARTH_BODY && !flying.contains(body))
        .filter(|body| cosmos.system.site_colony[*body as usize].is_none())
        .min_by_key(|body| (BODY_SPECS[*body as usize].hops, *body))
}

fn launch(cosmos: &mut Cosmos, index: usize, to: u32) {
    let colony = cosmos.colonies[index].clone();
    let from = home_body(&colony).unwrap_or(EARTH_BODY);
    let id = cosmos.system.next_launch_id;
    cosmos.system.next_launch_id += 1;
    cosmos.system.launches_made += 1;
    let settlers = if colony.known.has(SpaceTech::Habitats) { 20_000 } else { 4_000 };
    let arrive = cosmos.turn + travel(from, to, colony.known);
    cosmos.system.launches.push(Launch {
        id,
        from,
        to,
        launched: cosmos.turn,
        arrive,
        status: LaunchStatus::InFlight,
        hero: None,
        colony: colony.id,
        settlers,
    });
    if let Some(source) = cosmos.colonies.get_mut(index) {
        source.population = source.population.saturating_sub(settlers / 2);
        source.research[SpaceTech::Rocketry.index()] = source.research[SpaceTech::Rocketry.index()].saturating_add(120);
        source.research[SpaceTech::OrbitalYards.index()] = source.research[SpaceTech::OrbitalYards.index()].saturating_add(60);
    }
    let first_to = !cosmos.system.launches.iter().any(|l| l.to == to && l.id != id) && !cosmos.system.site_lost[to as usize];
    if first_to {
        let text = format!("{} launched the first flight to {}", colony.name, body_name(to));
        cosmos.event(EventKind::Launch, text, Some(colony.id), None, Some(to), None);
    }
}

fn build(cosmos: &mut Cosmos, index: usize) {
    let earth_base = cosmos.summary.as_ref().map_or(0, |summary| summary.population);
    let colony = &mut cosmos.colonies[index];
    if colony.known.has(SpaceTech::SolarSwarm) && colony.parent.is_some() || colony.id == 0 && colony.known.has(SpaceTech::SolarSwarm) {
        let made = (colony.population / 2_000_000).clamp(20, 4_000);
        colony.research[SpaceTech::SolarSwarm.index()] = colony.research[SpaceTech::SolarSwarm.index()].saturating_add(10);
        cosmos.system.collectors = (cosmos.system.collectors + made).min(SUN_COLLECTORS);
    } else {
        let base = home_body(colony).map_or(0, |body| BODY_SPECS[body as usize].capacity);
        let base = if colony.id == 0 { earth_base } else { base };
        let ceiling = base.saturating_mul(if colony.known.has(SpaceTech::Terraforming) { 10 } else { 4 });
        colony.capacity = colony.capacity.saturating_add(colony.capacity / 20).min(ceiling.max(colony.capacity));
        colony.research[SpaceTech::SolarSwarm.index()] = colony.research[SpaceTech::SolarSwarm.index()].saturating_add(40);
    }
}

fn secede(cosmos: &mut Cosmos, index: usize) {
    let colony = cosmos.colonies[index].clone();
    let parent = colony.parent.and_then(|p| cosmos.colony(p)).map(|p| p.name.clone()).unwrap_or_default();
    let hero = cosmos.hero(Some(colony.id), &colony.alleles, Locus::Fire, format!("led {} out of {parent}'s rule", colony.name));
    let place = home_body(&colony).map_or("the deep", |body| BODY_SPECS[body as usize].short);
    let renamed = format!("Free {place}");
    {
        let colony = &mut cosmos.colonies[index];
        colony.parent = None;
        colony.loyalty = 1000;
        colony.name = renamed.clone();
        colony.lean_culture(CULTURE_FREE, 400);
    }
    let text = format!("{} seceded from {parent} and now calls itself {renamed}", colony.name);
    cosmos.event(EventKind::Secession, text, Some(colony.id), hero, home_body(&colony), None);
}

fn raid(cosmos: &mut Cosmos, index: usize) {
    let colony = cosmos.colonies[index].clone();
    let fire = u64::from(colony.drive(Locus::Fire));
    let lost = cosmos.system.collectors * (40 + fire / 8) / 1000;
    if lost == 0 {
        return;
    }
    cosmos.system.collectors -= lost;
    cosmos.colonies[index].last_raid = cosmos.turn;
    let hero = cosmos.hero(Some(colony.id), &colony.alleles, Locus::Fire, format!("raided the swarm for {} and its shares", colony.name));
    let text = format!("{} raided the Sun swarm and wrecked {}", colony.name, crate::text::count(u64::from(lost), "collector", "collectors"));
    cosmos.event(EventKind::HeroMoment, text, Some(colony.id), hero, Some(SWARM_BODY), None);
    for other in cosmos.colonies.iter_mut().filter(|c| c.parent.is_some()) {
        other.loyalty = other.loyalty.saturating_sub(10);
    }
}

fn share_knowledge(cosmos: &mut Cosmos) {
    let mut shared = super::colony::SpaceSet::default();
    for colony in cosmos.colonies.iter().filter(|c| c.alive() && matches!(c.home, Home::Body(_)) && (c.parent.is_some() || c.id == 0)) {
        shared.0 |= colony.known.0;
    }
    for colony in cosmos.colonies.iter_mut().filter(|c| c.alive() && matches!(c.home, Home::Body(_)) && (c.parent.is_some() || c.id == 0)) {
        colony.known.0 |= shared.0;
    }
}

fn swarm(cosmos: &mut Cosmos) {
    let earth = earth_index(cosmos).map(|index| cosmos.colonies[index].clone());
    let Some(earth) = earth else {
        return;
    };
    if !earth.known.has(SpaceTech::SolarSwarm) {
        return;
    }
    if cosmos.system.collectors == 0 && cosmos.system.milestones == 0 {
        cosmos.system.collectors = 1_000;
    }
    let mason = u64::from(earth.drive(Locus::Mason));
    let machine = if cosmos.climber == Climber::Machine { 4 } else { 0 };
    let rate = 6 + mason / 70 + machine;
    let grown = cosmos.system.collectors * rate / 1000;
    cosmos.system.collectors = (cosmos.system.collectors + grown.max(1)).min(SUN_COLLECTORS);
    let share = cosmos.system.share_milli();
    while usize::from(cosmos.system.milestones) < MILESTONES.len() && share >= MILESTONES[usize::from(cosmos.system.milestones)] {
        let mark = MILESTONES[usize::from(cosmos.system.milestones)];
        cosmos.system.milestones += 1;
        let hero = if mark >= 1000 {
            cosmos.hero(Some(0), &earth.alleles, Locus::Mason, "closed the last gap in the swarm around the Sun".to_string())
        } else {
            None
        };
        let text = format!("The Sun swarm now catches {}.{}% of the Sun's light", mark / 10, mark % 10);
        cosmos.event(EventKind::SwarmMilestone, text, Some(0), hero, Some(SWARM_BODY), None);
    }
}

fn secure(cosmos: &mut Cosmos) {
    if cosmos.system.secured {
        return;
    }
    let Some((id, turn)) = cosmos.system.first_colony else {
        return;
    };
    let alive = cosmos.colony(id).is_some_and(Colony::alive);
    if !alive {
        cosmos.system.first_colony = None;
        return;
    }
    if cosmos.turn >= turn + SECURE_TURNS {
        cosmos.system.secured = true;
    }
}

pub(crate) fn view(cosmos: &Cosmos, detail: Detail) -> SystemView {
    let earth_population = earth_index(cosmos).map_or(0, |index| cosmos.colonies[index].population);
    let sites = SITES
        .iter()
        .map(|body| {
            let slot = *body as usize;
            if *body == EARTH_BODY {
                return SystemSite { body: *body, colony: None, population: earth_population, status: SiteStatus::Colony };
            }
            match cosmos.system.site_colony[slot].and_then(|id| cosmos.colony(id)) {
                Some(colony) => SystemSite { body: *body, colony: Some(colony.id), population: colony.population, status: colony.status },
                None if cosmos.system.site_lost[slot] => SystemSite { body: *body, colony: None, population: 0, status: SiteStatus::Lost },
                None => SystemSite { body: *body, colony: None, population: 0, status: SiteStatus::Empty },
            }
        })
        .collect();
    let launches = if detail == Detail::Full {
        cosmos
            .system
            .launches
            .iter()
            .map(|l| LaunchView { id: l.id, from: l.from, to: l.to, launched_turn: l.launched, arrive_turn: l.arrive, status: l.status, hero: l.hero })
            .collect()
    } else {
        Vec::new()
    };
    SystemView {
        detail,
        swarm_share_milli: cosmos.system.share_milli(),
        swarm_collectors: cosmos.system.collectors,
        sites,
        launches,
    }
}

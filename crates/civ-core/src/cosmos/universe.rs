use super::Cosmos;
use super::colony::{Home, SpaceTech, new_colony, sample_founders};
use super::energy::{log10_milli, ratio_milli};
use super::view::{Detail, KPoint, SiteStatus, TierMark, UniverseView};
use crate::dna::Locus;
use crate::events::EventKind;
use crate::rng::hash3;

pub(crate) const GALAXIES: usize = 256;
pub(crate) const GALAXY_BASE_MILLIDEX: i32 = 42_195;
pub(crate) const HORIZON_TURNS: u64 = 1_000;
const HORIZON_START_MLY: u64 = 16_000;
const SHIP_MILLI_C: u64 = 300;
const NAMED_GALAXIES: [&str; 8] = ["Andromeda", "Triangulum", "Centaurus A", "Sculptor", "Whirlpool", "Pinwheel", "Sombrero", "Cigar"];
const GALAXY_SALT: u64 = 0x4741_4C41;

#[derive(Clone, Debug)]
pub(crate) struct Universe {
    pub distance: Vec<u64>,
    pub reached: Vec<bool>,
    pub dev: Vec<u8>,
    pub targeted: Vec<bool>,
    pub ships: Vec<(u16, u64)>,
    pub start_turn: u64,
    pub closed: bool,
}

impl Universe {
    pub fn horizon_mly(&self, turn: u64) -> u64 {
        let elapsed = turn.saturating_sub(self.start_turn).min(HORIZON_TURNS);
        HORIZON_START_MLY * (HORIZON_TURNS - elapsed) / HORIZON_TURNS
    }

    pub fn reached_count(&self) -> u32 {
        self.reached.iter().filter(|r| **r).count() as u32
    }

    pub fn reachable_count(&self, turn: u64) -> u32 {
        let horizon = self.horizon_mly(turn);
        (0..self.distance.len()).filter(|i| self.reached[*i] || self.distance[*i] < horizon).count() as u32
    }

    fn frontier_below(&self, distance: u64) -> u64 {
        (0..self.distance.len()).filter(|i| self.reached[*i] && self.distance[*i] <= distance).map(|i| self.distance[i]).max().unwrap_or(0)
    }

    pub fn power_units(&self) -> u64 {
        self.dev.iter().zip(self.reached.iter()).skip(1).filter(|(_, r)| **r).map(|(d, _)| u64::from(*d)).sum()
    }

    pub fn millidex(&self) -> Option<i32> {
        log10_milli(self.power_units()).map(|log| GALAXY_BASE_MILLIDEX + log)
    }

    pub fn open_targets(&self, turn: u64) -> bool {
        let horizon = self.horizon_mly(turn);
        (1..self.distance.len()).any(|i| !self.reached[i] && self.distance[i] < horizon)
    }

    pub fn hash_into(&self, mut hash: u64) -> u64 {
        for index in 0..self.reached.len() {
            if self.reached[index] {
                hash = hash3(hash, index as u64, u64::from(self.dev[index]));
            }
        }
        for (target, arrive) in &self.ships {
            hash = hash3(hash, u64::from(*target), *arrive);
        }
        hash
    }
}

pub(crate) fn start(cosmos: &mut Cosmos) {
    let seed = cosmos.seed;
    let mut distance: Vec<u64> = (0..GALAXIES)
        .map(|index| {
            if index == 0 {
                return 0;
            }
            let step = index as u64;
            let jitter = hash3(seed ^ GALAXY_SALT, step, 0) % (step * 2 + 1);
            2 + (HORIZON_START_MLY * step * step + jitter * 60) / ((GALAXIES as u64 - 1) * (GALAXIES as u64 - 1))
        })
        .collect();
    distance[1..].sort_unstable();
    let mut universe = Universe {
        distance,
        reached: vec![false; GALAXIES],
        dev: vec![0; GALAXIES],
        targeted: vec![false; GALAXIES],
        ships: Vec::new(),
        start_turn: cosmos.turn,
        closed: false,
    };
    universe.reached[0] = true;
    universe.dev[0] = 255;
    cosmos.universe = Some(universe);
    let text = "The Galactic Relay opens: ships leave for other galaxies, and one turn is now ten million years".to_string();
    cosmos.event(EventKind::Launch, text, cosmos.home_front(), None, None, None);
}

pub(crate) fn step(cosmos: &mut Cosmos) {
    let turn = cosmos.turn;
    let Some(universe) = cosmos.universe.as_mut() else {
        return;
    };
    let horizon = universe.horizon_mly(turn);
    let (due, flying): (Vec<(u16, u64)>, Vec<(u16, u64)>) = universe.ships.iter().partition(|(_, arrive)| *arrive <= turn);
    universe.ships = flying;
    let mut landed: Vec<usize> = Vec::new();
    for (target, _) in due {
        let index = usize::from(target);
        universe.targeted[index] = false;
        if universe.distance[index] < horizon && !universe.reached[index] {
            universe.reached[index] = true;
            universe.dev[index] = 8;
            landed.push(index);
        }
    }
    for index in 1..GALAXIES {
        if universe.reached[index] {
            universe.dev[index] = universe.dev[index].saturating_add(6);
        }
    }
    let launches = (0..GALAXIES).filter(|i| universe.reached[*i] && universe.dev[*i] >= 64).count();
    let mut blocked = launches == 0 && universe.ships.is_empty() && !universe.open_targets(turn);
    for _ in 0..launches {
        let next = (1..GALAXIES).find(|i| !universe.reached[*i] && !universe.targeted[*i] && universe.distance[*i] < horizon);
        let Some(target) = next else {
            blocked = true;
            break;
        };
        let gap = universe.distance[target].saturating_sub(universe.frontier_below(universe.distance[target])).max(1);
        let travel = (gap * 100).div_ceil(SHIP_MILLI_C).max(1);
        if turn + travel >= exit_turn(universe, target) {
            blocked = true;
            break;
        }
        universe.targeted[target] = true;
        universe.ships.push((target as u16, turn + travel));
    }
    universe.closed = blocked && universe.ships.is_empty();
    for index in landed {
        found(cosmos, index);
    }
}

fn exit_turn(universe: &Universe, target: usize) -> u64 {
    let distance = universe.distance[target];
    let shrink = HORIZON_START_MLY.saturating_sub(distance) * HORIZON_TURNS / HORIZON_START_MLY;
    universe.start_turn + shrink
}

fn found(cosmos: &mut Cosmos, index: usize) {
    let Some(name) = NAMED_GALAXIES.get(index - 1) else {
        return;
    };
    let Some(home) = cosmos.home_front().and_then(|id| cosmos.colony(id)).cloned() else {
        return;
    };
    let id = cosmos.next_colony_id();
    let suffix = match cosmos.climber {
        super::view::Climber::Concord => "Concord",
        super::view::Climber::Machine => "Mind",
        super::view::Climber::Humans => "Reach",
    };
    let colony_name = format!("{name} {suffix}");
    let mut colony = new_colony(id, colony_name.clone(), Home::Galaxy(index as u32), Some(&home), cosmos.turn);
    colony.alleles = sample_founders(&home.alleles, 16, cosmos.seed, u64::from(id) << 24 | index as u64);
    colony.population = 10_000_000_000;
    colony.capacity = u64::MAX / 4;
    colony.status = SiteStatus::Colony;
    let alleles = colony.alleles;
    cosmos.colonies.push(colony);
    let distance = cosmos.universe.as_ref().map_or(0, |u| u.distance[index]);
    let hero = cosmos.hero(Some(id), &alleles, Locus::Roam, format!("carried {} to {name} before the horizon closed", home.name));
    if let Some(colony) = cosmos.colony_mut(id) {
        colony.founder = hero;
    }
    let text = format!("{colony_name} is founded in {name}, {distance} million light years from home");
    cosmos.event(EventKind::ColonyFounded, text, Some(id), hero, None, None);
}

pub(crate) fn fork_research(cosmos: &mut Cosmos) {
    if cosmos.tier < 4 {
        return;
    }
    let Some(id) = cosmos.home_front() else {
        return;
    };
    let turn = cosmos.turn;
    let seed = cosmos.seed;
    let reached = cosmos.universe.as_ref().map_or(0, Universe::reached_count);
    let Some(index) = cosmos.colonies.iter().position(|c| c.id == id) else {
        return;
    };
    let roll = hash3(seed ^ GALAXY_SALT, turn, 9) % 4;
    let points = (cosmos.colonies[index].research_points(true) * (4 + reached.min(64)) / 4) * (roll as u32 + 1) / 2;
    if cosmos.colonies[index].push_research(SpaceTech::ForkGate, points) == Some(SpaceTech::ForkGate) {
        cosmos.learned(id, SpaceTech::ForkGate);
    }
}

pub(crate) fn view(cosmos: &Cosmos, universe: &Universe, detail: Detail) -> UniverseView {
    let turn = cosmos.turn;
    let reached = universe.reached_count();
    let reachable = universe.reachable_count(turn);
    let total = GALAXIES as u64;
    UniverseView {
        detail,
        galaxies_total: total as u32,
        galaxies_reached: reached,
        galaxies_reachable: reachable,
        captured_milli: ratio_milli(u64::from(reached), total),
        horizon_milli: ratio_milli(u64::from(reachable), total),
        k_curve: cosmos.k_curve.iter().map(|(year, milli)| KPoint { year: *year as f64 / 1000.0, milli: *milli }).collect(),
        marks: cosmos.marks.iter().map(|m| TierMark { tier: m.tier, turn: m.turn, year: m.year_milli as f64 / 1000.0 }).collect(),
    }
}

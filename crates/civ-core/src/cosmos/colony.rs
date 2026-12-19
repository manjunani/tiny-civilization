use serde::{Deserialize, Serialize};

use super::energy::log10_milli;
use super::view::{ColonyView, CultureShare, HomeKind, HomeView, SiteStatus};
use crate::dna::{LOCI, LOCUS_ORDER, Locus, MAX_ALLELES};
use crate::rng::hash3;
use crate::tech::TechSet;

pub(crate) type Alleles = [[u16; MAX_ALLELES]; LOCI];

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum SpaceTech {
    Rocketry,
    OrbitalYards,
    Habitats,
    Fusion,
    SolarSwarm,
    Terraforming,
    Cryosleep,
    InterstellarSail,
    Antimatter,
    StarLifting,
    GalacticRelay,
    ForkGate,
}

pub const SPACE_TECHS: [SpaceTech; 12] = [
    SpaceTech::Rocketry,
    SpaceTech::OrbitalYards,
    SpaceTech::Habitats,
    SpaceTech::Fusion,
    SpaceTech::SolarSwarm,
    SpaceTech::Terraforming,
    SpaceTech::Cryosleep,
    SpaceTech::InterstellarSail,
    SpaceTech::Antimatter,
    SpaceTech::StarLifting,
    SpaceTech::GalacticRelay,
    SpaceTech::ForkGate,
];

impl SpaceTech {
    pub fn cost(self) -> u32 {
        match self {
            SpaceTech::Rocketry => 600,
            SpaceTech::OrbitalYards => 2_500,
            SpaceTech::Habitats => 2_500,
            SpaceTech::Fusion => 5_000,
            SpaceTech::SolarSwarm => 8_000,
            SpaceTech::Terraforming => 9_000,
            SpaceTech::Cryosleep => 12_000,
            SpaceTech::InterstellarSail => 40_000,
            SpaceTech::Antimatter => 6_000,
            SpaceTech::StarLifting => 9_000,
            SpaceTech::GalacticRelay => 150_000,
            SpaceTech::ForkGate => 2_000_000,
        }
    }

    pub fn prerequisites(self) -> &'static [SpaceTech] {
        match self {
            SpaceTech::Rocketry => &[],
            SpaceTech::OrbitalYards | SpaceTech::Habitats => &[SpaceTech::Rocketry],
            SpaceTech::Fusion => &[SpaceTech::OrbitalYards],
            SpaceTech::SolarSwarm => &[SpaceTech::OrbitalYards, SpaceTech::Fusion],
            SpaceTech::Terraforming => &[SpaceTech::Habitats, SpaceTech::Fusion],
            SpaceTech::Cryosleep => &[SpaceTech::Habitats],
            SpaceTech::InterstellarSail => &[SpaceTech::SolarSwarm, SpaceTech::Cryosleep],
            SpaceTech::Antimatter | SpaceTech::StarLifting => &[SpaceTech::InterstellarSail],
            SpaceTech::GalacticRelay => &[SpaceTech::Antimatter, SpaceTech::StarLifting],
            SpaceTech::ForkGate => &[SpaceTech::GalacticRelay],
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            SpaceTech::Rocketry => "Rocketry",
            SpaceTech::OrbitalYards => "OrbitalYards",
            SpaceTech::Habitats => "Habitats",
            SpaceTech::Fusion => "Fusion",
            SpaceTech::SolarSwarm => "SolarSwarm",
            SpaceTech::Terraforming => "Terraforming",
            SpaceTech::Cryosleep => "Cryosleep",
            SpaceTech::InterstellarSail => "InterstellarSail",
            SpaceTech::Antimatter => "Antimatter",
            SpaceTech::StarLifting => "StarLifting",
            SpaceTech::GalacticRelay => "GalacticRelay",
            SpaceTech::ForkGate => "ForkGate",
        }
    }

    pub fn index(self) -> usize {
        self as usize
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct SpaceSet(pub u16);

impl SpaceSet {
    pub fn has(self, tech: SpaceTech) -> bool {
        self.0 & (1 << tech as u16) != 0
    }

    pub fn insert(&mut self, tech: SpaceTech) {
        self.0 |= 1 << tech as u16;
    }

    pub fn ready(self, tech: SpaceTech) -> bool {
        !self.has(tech) && tech.prerequisites().iter().all(|p| self.has(*p))
    }

    pub fn next_research(self, allowed: impl Fn(SpaceTech) -> bool) -> Option<SpaceTech> {
        SPACE_TECHS.iter().copied().find(|tech| self.ready(*tech) && allowed(*tech))
    }
}

pub(crate) const CULTURES: [&str; 6] = ["Old Earth", "Concord", "Frontier", "Machine", "Free", "Deep"];
pub(crate) const CULTURE_OLD_EARTH: usize = 0;
pub(crate) const CULTURE_CONCORD: usize = 1;
pub(crate) const CULTURE_FRONTIER: usize = 2;
pub(crate) const CULTURE_MACHINE: usize = 3;
pub(crate) const CULTURE_FREE: usize = 4;
pub(crate) const CULTURE_DEEP: usize = 5;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Home {
    Body(u32),
    Star(u32),
    Galaxy(u32),
}

#[derive(Clone, Debug)]
pub(crate) struct Colony {
    pub id: u32,
    pub name: String,
    pub home: Home,
    pub parent: Option<u32>,
    pub population: u64,
    pub capacity: u64,
    pub millidex: i32,
    pub alleles: Alleles,
    pub earth_known: TechSet,
    pub known: SpaceSet,
    pub research: [u32; 12],
    pub culture: [u16; CULTURES.len()],
    pub loyalty: u16,
    pub founder: Option<u32>,
    pub founded_turn: u64,
    pub status: SiteStatus,
    pub owner: u8,
    pub hue: u16,
    pub last_raid: u64,
}

impl Colony {
    pub fn alive(&self) -> bool {
        self.status != SiteStatus::Lost
    }

    pub fn drive(&self, locus: Locus) -> u32 {
        drive(&self.alleles, locus)
    }

    pub fn research_points(&self, focused: bool) -> u32 {
        let size = log10_milli(self.population).unwrap_or(0).max(0) as u32 / 100;
        let mind = 400 + (self.drive(Locus::Tinker) * 3 + self.drive(Locus::Wonder) * 3) / 5;
        size * mind / 1000 * if focused { 3 } else { 1 }
    }

    pub fn study(&mut self, points: u32, allowed: impl Fn(SpaceTech) -> bool) -> Option<SpaceTech> {
        let tech = self.known.next_research(allowed)?;
        self.push_research(tech, points)
    }

    pub fn push_research(&mut self, tech: SpaceTech, points: u32) -> Option<SpaceTech> {
        if self.known.has(tech) {
            return None;
        }
        let slot = &mut self.research[tech.index()];
        *slot = slot.saturating_add(points);
        if *slot >= tech.cost() && tech.prerequisites().iter().all(|p| self.known.has(*p)) {
            self.known.insert(tech);
            return Some(tech);
        }
        None
    }

    pub fn top_culture(&self) -> usize {
        (0..CULTURES.len()).max_by_key(|index| (self.culture[*index], std::cmp::Reverse(*index))).unwrap_or(0)
    }

    pub fn lean_culture(&mut self, toward: usize, amount: u16) {
        let mut moved = 0u16;
        for index in 0..CULTURES.len() {
            if index == toward {
                continue;
            }
            let take = self.culture[index].min(amount / (CULTURES.len() as u16 - 1).max(1) + 1);
            self.culture[index] -= take;
            moved += take;
        }
        self.culture[toward] = self.culture[toward].saturating_add(moved);
        normalize(&mut self.culture);
    }

    pub fn view(&self) -> ColonyView {
        let (kind, id) = match self.home {
            Home::Body(id) => (HomeKind::Body, id),
            Home::Star(id) => (HomeKind::Star, id),
            Home::Galaxy(id) => (HomeKind::Galaxy, id),
        };
        let mut known: Vec<String> = self.earth_known.techs().iter().map(|tech| format!("{tech:?}")).collect();
        known.extend(super::colony::SPACE_TECHS.iter().filter(|tech| self.known.has(**tech)).map(|tech| tech.name().to_string()));
        let mut culture: Vec<CultureShare> = CULTURES
            .iter()
            .zip(self.culture)
            .filter(|(_, weight)| *weight > 0)
            .map(|(name, weight)| CultureShare { name: (*name).to_string(), weight_milli: weight })
            .collect();
        super::sort_small(&mut culture, |a, b| b.weight_milli.cmp(&a.weight_milli).then(a.name.cmp(&b.name)));
        ColonyView {
            id: self.id,
            name: self.name.clone(),
            home: HomeView { kind, id },
            parent: self.parent,
            population: self.population,
            millidex: self.millidex,
            alleles: self.alleles,
            known,
            culture,
            loyalty_milli: self.loyalty,
            founder: self.founder,
            founded_turn: self.founded_turn,
        }
    }
}

pub(crate) fn normalize(weights: &mut [u16]) {
    let total: u32 = weights.iter().map(|w| u32::from(*w)).sum();
    if total == 0 {
        if let Some(first) = weights.first_mut() {
            *first = 1000;
        }
        return;
    }
    let mut scaled: Vec<(u32, usize)> = Vec::with_capacity(weights.len());
    let mut assigned = 0u32;
    for (index, weight) in weights.iter_mut().enumerate() {
        let exact = u32::from(*weight) * 1000;
        let share = exact / total;
        scaled.push((exact % total, index));
        *weight = share as u16;
        assigned += share;
    }
    super::sort_small(&mut scaled, |a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    for (_, index) in scaled.into_iter().take((1000 - assigned) as usize) {
        weights[index] += 1;
    }
}

pub(crate) fn drive(alleles: &Alleles, locus: Locus) -> u32 {
    let table = locus.alleles();
    let row = &alleles[locus.index()];
    let mut total = 0u32;
    for (index, freq) in row.iter().enumerate() {
        let effect = (table[index].effect.clamp(0.0, 1.0) * 1000.0) as u32;
        total += u32::from(*freq) * effect;
    }
    total / 1000
}

pub(crate) fn frequencies(counts: &[[u32; MAX_ALLELES]; LOCI]) -> Alleles {
    let mut alleles = [[0u16; MAX_ALLELES]; LOCI];
    for (locus, row) in counts.iter().enumerate() {
        let mut weights = [0u16; MAX_ALLELES];
        let total: u32 = row.iter().sum();
        if total == 0 {
            weights[0] = 1000;
        } else {
            for (index, count) in row.iter().enumerate() {
                weights[index] = (u64::from(*count) * 60_000 / u64::from(total)) as u16;
            }
            normalize(&mut weights);
        }
        alleles[locus] = weights;
    }
    alleles
}

pub(crate) fn sample_founders(pool: &Alleles, founders: u32, seed: u64, salt: u64) -> Alleles {
    let draws = (founders * 2).max(2);
    let mut counts = [[0u32; MAX_ALLELES]; LOCI];
    for (locus, row) in pool.iter().enumerate() {
        for draw in 0..draws {
            let roll = (hash3(seed ^ salt, locus as u64, u64::from(draw)) % 1000) as u16;
            let mut cumulative = 0u16;
            let mut picked = MAX_ALLELES - 1;
            for (index, freq) in row.iter().enumerate() {
                cumulative += *freq;
                if roll < cumulative {
                    picked = index;
                    break;
                }
            }
            while row[picked] == 0 && picked > 0 {
                picked -= 1;
            }
            counts[locus][picked] += 1;
        }
    }
    let mut sampled = frequencies(&counts);
    for (locus, row) in sampled.iter_mut().enumerate() {
        if row.iter().zip(pool[locus]).any(|(freq, source)| *freq > 0 && source == 0) {
            *row = pool[locus];
        }
    }
    sampled
}

pub(crate) fn drift(alleles: &mut Alleles, population: u64, seed: u64, turn: u64, salt: u64) {
    let step = (2_000 / population.max(1)).min(120) as u16;
    if step == 0 {
        return;
    }
    for (locus, row) in alleles.iter_mut().enumerate() {
        let present: Vec<usize> = (0..MAX_ALLELES).filter(|index| row[*index] > 0).collect();
        if present.len() < 2 {
            continue;
        }
        let roll = hash3(seed ^ salt, turn, locus as u64);
        let from = present[(roll % present.len() as u64) as usize];
        let to = present[((roll >> 16) % present.len() as u64) as usize];
        if from == to {
            continue;
        }
        let moved = step.min(row[from]);
        row[from] -= moved;
        row[to] += moved;
    }
}

pub(crate) fn select(alleles: &mut Alleles, locus: Locus, favored: usize, strength: u16) {
    let row = &mut alleles[locus.index()];
    if row[favored] == 0 {
        return;
    }
    for index in 0..MAX_ALLELES {
        if index == favored {
            continue;
        }
        let moved = strength.min(row[index]);
        row[index] -= moved;
        row[favored] += moved;
    }
}

pub(crate) fn rarest_present(alleles: &Alleles, locus: Locus) -> u8 {
    let row = &alleles[locus.index()];
    (0..MAX_ALLELES).filter(|index| row[*index] > 0).min_by_key(|index| (row[*index], *index)).unwrap_or(0) as u8
}

pub(crate) fn top_alleles(alleles: &Alleles, count: usize) -> Vec<(Locus, u8, u16)> {
    let mut all: Vec<(Locus, u8, u16)> = Vec::new();
    for locus in LOCUS_ORDER.iter().take(LOCI - 1) {
        let row = &alleles[locus.index()];
        let table = locus.alleles();
        for (index, freq) in row.iter().enumerate() {
            if table[index].rank == 0 || *freq == 0 {
                continue;
            }
            all.push((*locus, index as u8, *freq));
        }
    }
    super::sort_small(&mut all, |a, b| b.2.cmp(&a.2).then(a.0.cmp(&b.0)).then(a.1.cmp(&b.1)));
    let mut rare: Vec<(Locus, u8, u16)> = Vec::new();
    for locus in LOCUS_ORDER.iter().take(LOCI - 1) {
        let row = &alleles[locus.index()];
        if row[MAX_ALLELES - 1] > 0 {
            rare.push((*locus, (MAX_ALLELES - 1) as u8, row[MAX_ALLELES - 1]));
        }
    }
    super::sort_small(&mut rare, |a, b| b.2.cmp(&a.2).then(a.0.cmp(&b.0)).then(a.1.cmp(&b.1)));
    let mut picked: Vec<(Locus, u8, u16)> = rare.into_iter().take(count / 2).collect();
    for entry in all {
        if picked.len() >= count {
            break;
        }
        if !picked.iter().any(|p| p.0 == entry.0) {
            picked.push(entry);
        }
    }
    super::sort_small(&mut picked, |a, b| b.2.cmp(&a.2).then(a.0.cmp(&b.0)).then(a.1.cmp(&b.1)));
    picked
}

pub(crate) fn genetic_distance(a: &Alleles, b: &Alleles) -> u32 {
    let mut total = 0u32;
    for (row_a, row_b) in a.iter().zip(b.iter()).take(LOCI - 1) {
        for (x, y) in row_a.iter().zip(row_b.iter()) {
            total += u32::from(x.abs_diff(*y));
        }
    }
    total / (LOCI as u32 - 1)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum ColonyChoice {
    Grow,
    Build,
    Launch,
    Trade,
    Research,
    Secede,
    Raid,
}

pub(crate) const COLONY_CHOICES: [ColonyChoice; 7] = [
    ColonyChoice::Grow,
    ColonyChoice::Build,
    ColonyChoice::Launch,
    ColonyChoice::Trade,
    ColonyChoice::Research,
    ColonyChoice::Secede,
    ColonyChoice::Raid,
];

impl ColonyChoice {
    pub fn name(self) -> &'static str {
        match self {
            ColonyChoice::Grow => "Grow",
            ColonyChoice::Build => "Build",
            ColonyChoice::Launch => "Launch",
            ColonyChoice::Trade => "Trade",
            ColonyChoice::Research => "Research",
            ColonyChoice::Secede => "Secede",
            ColonyChoice::Raid => "Raid",
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Options {
    pub can_build: bool,
    pub can_launch: bool,
    pub can_trade: bool,
    pub can_secede: bool,
    pub can_raid: bool,
}

pub(crate) fn decide(colony: &Colony, options: Options, seed: u64, turn: u64) -> Vec<(u8, ColonyChoice)> {
    let crowd = u32::from(super::energy::ratio_milli(colony.population.min(colony.capacity), colony.capacity.max(1)));
    let fire = colony.drive(Locus::Fire);
    let disloyal = 1000 - u32::from(colony.loyalty.min(1000));
    let mut scored: Vec<(u8, ColonyChoice)> = Vec::with_capacity(COLONY_CHOICES.len());
    for (slot, choice) in COLONY_CHOICES.iter().enumerate() {
        let base = match choice {
            ColonyChoice::Grow => Some(colony.drive(Locus::Bloom) * (1000 - crowd) / 1000),
            ColonyChoice::Build => options.can_build.then(|| colony.drive(Locus::Mason)),
            ColonyChoice::Launch => options.can_launch.then(|| colony.drive(Locus::Roam) * (200 + crowd) / 1000),
            ColonyChoice::Trade => options.can_trade.then(|| colony.drive(Locus::Gift) * 3 / 4),
            ColonyChoice::Research => Some((colony.drive(Locus::Tinker) + colony.drive(Locus::Wonder)) / 2),
            ColonyChoice::Secede => (options.can_secede && colony.loyalty < 400).then(|| (fire + disloyal) / 2),
            ColonyChoice::Raid => options.can_raid.then(|| fire * 3 / 4),
        };
        let Some(base) = base else {
            continue;
        };
        let noise = (hash3(seed ^ 0x434F_4C44, u64::from(colony.id) << 8 | slot as u64, turn) % 240) as u32;
        let score = ((base + noise) / 5).min(255) as u8;
        scored.push((score, *choice));
    }
    super::sort_small(&mut scored, |a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    scored
}

pub(crate) fn new_colony(id: u32, name: String, home: Home, parent: Option<&Colony>, founded_turn: u64) -> Colony {
    let mut culture = [0u16; CULTURES.len()];
    culture[CULTURE_OLD_EARTH] = 1000;
    Colony {
        id,
        name,
        home,
        parent: parent.map(|p| p.id),
        population: 0,
        capacity: 0,
        millidex: 0,
        alleles: parent.map_or([[250; MAX_ALLELES]; LOCI], |p| p.alleles),
        earth_known: parent.map_or(TechSet::default(), |p| p.earth_known),
        known: parent.map_or(SpaceSet::default(), |p| p.known),
        research: [0; 12],
        culture: parent.map_or(culture, |p| p.culture),
        loyalty: 1000,
        founder: None,
        founded_turn,
        status: SiteStatus::Outpost,
        owner: 0,
        hue: 0,
        last_raid: 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pool() -> Alleles {
        let mut alleles = [[0u16; MAX_ALLELES]; LOCI];
        for row in alleles.iter_mut() {
            *row = [400, 350, 200, 50];
        }
        alleles[3] = [600, 400, 0, 0];
        alleles
    }

    #[test]
    fn founders_sum_to_a_thousand_and_stay_inside_the_founder_set() {
        let pool = pool();
        for seed in 0..40 {
            let sampled = sample_founders(&pool, 12, seed, 7);
            for (locus, row) in sampled.iter().enumerate() {
                assert_eq!(row.iter().map(|f| u32::from(*f)).sum::<u32>(), 1000, "locus {locus} seed {seed}");
                for (index, freq) in row.iter().enumerate() {
                    if pool[locus][index] == 0 {
                        assert_eq!(*freq, 0);
                    }
                }
            }
        }
    }

    #[test]
    fn drift_keeps_sums_and_never_revives_a_lost_allele() {
        let mut alleles = sample_founders(&pool(), 6, 3, 9);
        let before = alleles;
        for turn in 0..2000 {
            drift(&mut alleles, 40, 11, turn, 5);
            select(&mut alleles, Locus::Hardy, 3, 1);
            for (locus, row) in alleles.iter().enumerate() {
                assert_eq!(row.iter().map(|f| u32::from(*f)).sum::<u32>(), 1000);
                for index in 0..MAX_ALLELES {
                    if before[locus][index] == 0 {
                        assert_eq!(row[index], 0);
                    }
                }
            }
        }
    }
}

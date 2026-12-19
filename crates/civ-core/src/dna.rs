use serde::{Deserialize, Serialize};

use crate::genome::PolicyWeights;
use crate::rng::{Rng, hash_unit, hash3};

pub const LOCI: usize = 16;
pub const MAX_ALLELES: usize = 4;
pub const DEFAULT_MUTATION_PER_10K: u16 = 40;
const PHENOTYPE_NOISE: f32 = 0.16;
const INHERIT_SALT: u64 = 0x444E_4149_4E48_4552;
const MUTATE_SALT: u64 = 0x444E_414D_5554_4154;
const NOISE_SALT: u64 = 0x444E_414E_4F49_5345;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Locus {
    Bond,
    Drive,
    Wonder,
    Fire,
    Gift,
    Tinker,
    Hearth,
    Voice,
    Roam,
    Mason,
    Hardy,
    Thrift,
    Elder,
    Bloom,
    Ward,
    Mark,
}

pub const LOCUS_ORDER: [Locus; LOCI] = [
    Locus::Bond,
    Locus::Drive,
    Locus::Wonder,
    Locus::Fire,
    Locus::Gift,
    Locus::Tinker,
    Locus::Hearth,
    Locus::Voice,
    Locus::Roam,
    Locus::Mason,
    Locus::Hardy,
    Locus::Thrift,
    Locus::Elder,
    Locus::Bloom,
    Locus::Ward,
    Locus::Mark,
];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LocusGroup {
    Personality,
    Policy,
    Body,
    Marker,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Allele {
    pub name: &'static str,
    pub effect: f32,
    pub rank: u8,
    pub founders: u8,
}

const fn allele(name: &'static str, effect: f32, rank: u8, founders: u8) -> Allele {
    Allele { name, effect, rank, founders }
}

const TABLE: [[Allele; MAX_ALLELES]; LOCI] = [
    [allele("Warm", 0.72, 2, 34), allele("Even", 0.50, 2, 38), allele("Aloof", 0.28, 1, 24), allele("Kindred", 0.97, 0, 4)],
    [allele("Restless", 0.75, 2, 30), allele("Steady", 0.50, 2, 40), allele("Idle", 0.25, 1, 26), allele("Blaze", 0.98, 0, 4)],
    [allele("Curious", 0.75, 2, 30), allele("Plain", 0.48, 2, 40), allele("Incurious", 0.22, 1, 26), allele("Seer", 0.97, 0, 4)],
    [allele("Calm", 0.25, 2, 36), allele("Edgy", 0.55, 2, 34), allele("Fierce", 0.80, 1, 26), allele("Wrath", 0.98, 0, 4)],
    [allele("Open", 0.72, 2, 34), allele("Fair", 0.50, 2, 36), allele("Tight", 0.26, 1, 26), allele("Saint", 0.98, 0, 4)],
    [allele("Fiddler", 0.72, 2, 30), allele("Practical", 0.45, 2, 42), allele("Doer", 0.28, 1, 24), allele("Inventor", 0.97, 0, 4)],
    [allele("Sharer", 0.70, 2, 34), allele("Keeper", 0.48, 2, 36), allele("Hoarder", 0.25, 1, 26), allele("Commoner", 0.95, 0, 4)],
    [allele("Teacher", 0.70, 2, 32), allele("Quiet", 0.45, 2, 40), allele("Mute", 0.22, 1, 24), allele("Sage", 0.97, 0, 4)],
    [allele("Wanderer", 0.72, 2, 32), allele("Settled", 0.45, 2, 40), allele("Rooted", 0.22, 1, 24), allele("Nomad", 0.97, 0, 4)],
    [allele("Builder", 0.72, 2, 32), allele("Handy", 0.48, 2, 38), allele("Forager", 0.25, 1, 26), allele("Architect", 0.97, 0, 4)],
    [allele("Thick", 0.70, 2, 32), allele("Middling", 0.50, 2, 40), allele("Thin", 0.30, 1, 24), allele("Frost", 0.98, 0, 4)],
    [allele("Lean", 0.70, 2, 32), allele("Usual", 0.50, 2, 40), allele("Greedy", 0.30, 1, 24), allele("Camel", 0.98, 0, 4)],
    [allele("Long", 0.70, 2, 30), allele("Usual", 0.50, 2, 42), allele("Brief", 0.30, 1, 24), allele("Ancient", 0.98, 0, 4)],
    [allele("Fertile", 0.70, 2, 32), allele("Usual", 0.50, 2, 40), allele("Sparse", 0.30, 1, 24), allele("Fecund", 0.98, 0, 4)],
    [allele("Robust", 0.70, 2, 32), allele("Usual", 0.50, 2, 40), allele("Frail", 0.30, 1, 24), allele("Immune", 0.98, 0, 4)],
    [allele("Ochre", 0.0, 2, 36), allele("Slate", 1.0, 2, 34), allele("Teal", 2.0, 1, 26), allele("Rose", 3.0, 0, 4)],
];

impl Locus {
    pub fn index(self) -> usize {
        self as usize
    }

    pub fn name(self) -> &'static str {
        match self {
            Locus::Bond => "BOND",
            Locus::Drive => "DRIVE",
            Locus::Wonder => "WONDER",
            Locus::Fire => "FIRE",
            Locus::Gift => "GIFT",
            Locus::Tinker => "TINKER",
            Locus::Hearth => "HEARTH",
            Locus::Voice => "VOICE",
            Locus::Roam => "ROAM",
            Locus::Mason => "MASON",
            Locus::Hardy => "HARDY",
            Locus::Thrift => "THRIFT",
            Locus::Elder => "ELDER",
            Locus::Bloom => "BLOOM",
            Locus::Ward => "WARD",
            Locus::Mark => "MARK",
        }
    }

    pub fn parse(name: &str) -> Option<Locus> {
        LOCUS_ORDER.iter().copied().find(|locus| locus.name().eq_ignore_ascii_case(name.trim()))
    }

    pub fn group(self) -> LocusGroup {
        match self.index() {
            0..=4 => LocusGroup::Personality,
            5..=9 => LocusGroup::Policy,
            10..=14 => LocusGroup::Body,
            _ => LocusGroup::Marker,
        }
    }

    pub fn acts_on(self) -> &'static str {
        match self {
            Locus::Bond => "sociability",
            Locus::Drive => "ambition",
            Locus::Wonder => "curiosity",
            Locus::Fire => "aggression",
            Locus::Gift => "generosity",
            Locus::Tinker => "research vs food",
            Locus::Hearth => "share vs hoard",
            Locus::Voice => "teach vs work",
            Locus::Roam => "explore vs stay",
            Locus::Mason => "build vs gather",
            Locus::Hardy => "resistance to cold",
            Locus::Thrift => "slower hunger",
            Locus::Elder => "longer life",
            Locus::Bloom => "fertility",
            Locus::Ward => "immunity",
            Locus::Mark => "a visible colour with no effect",
        }
    }

    pub(crate) fn alleles(self) -> &'static [Allele; MAX_ALLELES] {
        &TABLE[self.index()]
    }

    pub fn allele_index(self, name: &str) -> Option<u8> {
        self.alleles().iter().position(|a| a.name.eq_ignore_ascii_case(name.trim())).map(|i| i as u8)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Dna(pub [[u8; 2]; LOCI]);

impl Dna {
    pub(crate) fn founder(rng: &mut Rng) -> Dna {
        let mut pairs = [[0u8; 2]; LOCI];
        for (locus, pair) in LOCUS_ORDER.iter().zip(pairs.iter_mut()) {
            for slot in pair.iter_mut() {
                *slot = draw_founder_allele(*locus, rng.below(100) as u8);
            }
        }
        Dna(pairs)
    }

    pub fn inherit(seed: u64, child: u32, mother: &Dna, father: &Dna, mutation_per_10k: u16) -> Dna {
        let mut pairs = [[0u8; 2]; LOCI];
        let rate = f32::from(mutation_per_10k.min(10_000)) / 10_000.0;
        for (index, pair) in pairs.iter_mut().enumerate() {
            for (side, parent) in [mother, father].into_iter().enumerate() {
                let key = (index * 2 + side) as u64;
                let pick = (hash3(seed ^ INHERIT_SALT, u64::from(child), key) & 1) as usize;
                let mut allele = parent.0[index][pick];
                if hash_unit(seed ^ MUTATE_SALT, u64::from(child), key) < rate {
                    let up = hash3(seed ^ MUTATE_SALT, u64::from(child), key | 0x100) & 1 == 1;
                    allele = adjacent(allele, up);
                }
                pair[side] = allele;
            }
        }
        Dna(pairs)
    }

    pub fn pair(&self, locus: Locus) -> [u8; 2] {
        self.0[locus.index()]
    }

    pub fn expressed(&self, locus: Locus) -> (u8, f32) {
        expressed(locus, self.pair(locus))
    }

    pub fn carries(&self, locus: Locus, allele: u8) -> bool {
        self.pair(locus).contains(&allele)
    }
}

fn draw_founder_allele(locus: Locus, roll: u8) -> u8 {
    let mut cumulative = 0u8;
    for (index, allele) in locus.alleles().iter().enumerate() {
        cumulative = cumulative.saturating_add(allele.founders);
        if roll < cumulative {
            return index as u8;
        }
    }
    0
}

fn adjacent(allele: u8, up: bool) -> u8 {
    let last = (MAX_ALLELES - 1) as u8;
    match (allele, up) {
        (0, _) => 1,
        (a, _) if a >= last => last - 1,
        (a, true) => a + 1,
        (a, false) => a - 1,
    }
}

pub(crate) fn expressed(locus: Locus, pair: [u8; 2]) -> (u8, f32) {
    let alleles = locus.alleles();
    let a = alleles[usize::from(pair[0]).min(MAX_ALLELES - 1)];
    let b = alleles[usize::from(pair[1]).min(MAX_ALLELES - 1)];
    if a.rank > b.rank {
        (pair[0], a.effect)
    } else if b.rank > a.rank {
        (pair[1], b.effect)
    } else {
        (pair[0].min(pair[1]), (a.effect + b.effect) / 2.0)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Body {
    pub hardy: f32,
    pub thrift: f32,
    pub elder: f32,
    pub bloom: f32,
    pub ward: f32,
}

impl Default for Body {
    fn default() -> Body {
        Body { hardy: 0.5, thrift: 0.5, elder: 0.5, bloom: 0.5, ward: 0.5 }
    }
}

impl Body {
    pub(crate) fn rounded(&self) -> Body {
        let round = |value: f32| (value * 1000.0).round() / 1000.0;
        Body {
            hardy: round(self.hardy),
            thrift: round(self.thrift),
            elder: round(self.elder),
            bloom: round(self.bloom),
            ward: round(self.ward),
        }
    }

    pub(crate) fn cold_loss(&self) -> f32 {
        1.3 - 0.6 * self.hardy
    }

    pub(crate) fn hunger_rate(&self) -> f32 {
        1.15 - 0.3 * self.thrift
    }

    pub(crate) fn age_shift(&self) -> f32 {
        (self.elder - 0.5) * 8.0
    }

    pub(crate) fn fertility(&self) -> f32 {
        0.6 + 0.8 * self.bloom
    }

    pub(crate) fn sickness(&self) -> f32 {
        1.4 - 0.8 * self.ward
    }

    pub(crate) fn plague(&self) -> f32 {
        1.3 - 0.6 * self.ward
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Phenotype {
    pub traits: [f32; 5],
    pub weights: PolicyWeights,
    pub body: Body,
    pub mark: u8,
}

pub(crate) fn phenotype(dna: &Dna, seed: u64, id: u32) -> Phenotype {
    let mut values = [0.0f32; LOCI];
    for (index, locus) in LOCUS_ORDER.iter().enumerate() {
        let (_, effect) = dna.expressed(*locus);
        let noise = (hash_unit(seed ^ NOISE_SALT, u64::from(id), index as u64) - 0.5) * PHENOTYPE_NOISE;
        values[index] = (effect + noise).clamp(0.0, 1.0);
    }
    let (mark, _) = dna.expressed(Locus::Mark);
    Phenotype {
        traits: [values[0], values[1], values[2], values[3], values[4]],
        weights: PolicyWeights::from_genes([values[5], values[6], values[7], values[8], values[9]]),
        body: Body { hardy: values[10], thrift: values[11], elder: values[12], bloom: values[13], ward: values[14] },
        mark,
    }
}

pub(crate) const GENE_SHARE: f32 = 0.6;

pub(crate) fn decision_weights(genes: &PolicyWeights, culture: &PolicyWeights) -> PolicyWeights {
    genes.blend(culture, 1.0 - GENE_SHARE)
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AlleleView {
    pub index: u8,
    pub name: String,
    pub effect: f32,
    pub rank: u8,
    pub founder_share: f32,
    pub rare_recessive: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LocusView {
    pub locus: Locus,
    pub group: LocusGroup,
    pub acts_on: String,
    pub alleles: Vec<AlleleView>,
}

pub fn table() -> Vec<LocusView> {
    LOCUS_ORDER
        .iter()
        .map(|locus| {
            let lowest = locus.alleles().iter().map(|a| a.rank).min().unwrap_or(0);
            LocusView {
                locus: *locus,
                group: locus.group(),
                acts_on: locus.acts_on().to_string(),
                alleles: locus
                    .alleles()
                    .iter()
                    .enumerate()
                    .map(|(index, a)| AlleleView {
                        index: index as u8,
                        name: a.name.to_string(),
                        effect: a.effect,
                        rank: a.rank,
                        founder_share: f32::from(a.founders) / 100.0,
                        rare_recessive: a.rank == lowest && a.founders < 10,
                    })
                    .collect(),
            }
        })
        .collect()
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct GeneView {
    pub locus: Locus,
    pub alleles: [String; 2],
    pub pair: [u8; 2],
    pub expressed: String,
    pub value: f32,
}

pub fn gene_views(dna: &Dna) -> Vec<GeneView> {
    LOCUS_ORDER
        .iter()
        .map(|locus| {
            let pair = dna.pair(*locus);
            let alleles = locus.alleles();
            let (expressed, value) = dna.expressed(*locus);
            let name = |index: u8| alleles[usize::from(index).min(MAX_ALLELES - 1)].name.to_string();
            GeneView {
                locus: *locus,
                alleles: [name(pair[0]), name(pair[1])],
                pair,
                expressed: name(expressed),
                value: (value * 1000.0).round() / 1000.0,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn uniform(allele: u8) -> Dna {
        Dna([[allele; 2]; LOCI])
    }

    #[test]
    fn dna_is_32_bytes() {
        assert_eq!(std::mem::size_of::<Dna>(), 32);
    }

    #[test]
    fn higher_rank_wins_and_equal_ranks_average() {
        assert_eq!(expressed(Locus::Bond, [0, 2]), (0, 0.72));
        assert_eq!(expressed(Locus::Bond, [2, 0]), (0, 0.72));
        assert_eq!(expressed(Locus::Bond, [2, 3]), (2, 0.28));
        let (index, value) = expressed(Locus::Bond, [0, 1]);
        assert_eq!(index, 0);
        assert!((value - 0.61).abs() < 1e-6);
        assert_eq!(expressed(Locus::Bond, [3, 3]), (3, 0.97));
        assert_eq!(expressed(Locus::Mark, [3, 1]), (1, 1.0));
    }

    #[test]
    fn each_locus_has_one_rare_strong_recessive() {
        for view in table() {
            let rare: Vec<&AlleleView> = view.alleles.iter().filter(|a| a.rare_recessive).collect();
            assert_eq!(rare.len(), 1, "{:?}", view.locus);
            let total: f32 = view.alleles.iter().map(|a| a.founder_share).sum();
            assert!((total - 1.0).abs() < 1e-4, "{:?} founder shares add to {total}", view.locus);
        }
    }

    #[test]
    fn children_take_one_allele_from_each_parent() {
        let mother = uniform(0);
        let father = uniform(2);
        for child in 1..50 {
            let dna = Dna::inherit(42, child, &mother, &father, 0);
            for pair in dna.0 {
                assert_eq!(pair, [0, 2]);
            }
        }
        let mixed_mother = Dna([[0, 1]; LOCI]);
        let mut seen = [false; 2];
        for child in 1..200 {
            let dna = Dna::inherit(7, child, &mixed_mother, &father, 0);
            seen[usize::from(dna.0[0][0])] = true;
        }
        assert_eq!(seen, [true, true]);
        assert_eq!(Dna::inherit(7, 9, &mixed_mother, &father, 0), Dna::inherit(7, 9, &mixed_mother, &father, 0));
    }

    #[test]
    fn mutation_moves_to_an_adjacent_allele_at_the_set_rate() {
        let parent = uniform(1);
        let mut mutated = 0;
        let trials = 4000u32;
        for child in 0..trials {
            let dna = Dna::inherit(3, child, &parent, &parent, 400);
            for pair in dna.0 {
                for allele in pair {
                    if allele != 1 {
                        assert!(allele == 0 || allele == 2);
                        mutated += 1;
                    }
                }
            }
        }
        let rate = mutated as f32 / (trials as f32 * 32.0);
        assert!((rate - 0.04).abs() < 0.006, "mutation rate {rate}");
        assert_eq!(adjacent(0, false), 1);
        assert_eq!(adjacent(3, true), 2);
    }

    #[test]
    fn founders_follow_the_founder_shares() {
        let mut rng = Rng::new(5);
        let mut counts = [0u32; MAX_ALLELES];
        for _ in 0..2000 {
            let dna = Dna::founder(&mut rng);
            for allele in dna.pair(Locus::Wonder) {
                counts[usize::from(allele)] += 1;
            }
        }
        let share = |index: usize| counts[index] as f32 / 4000.0;
        assert!((share(1) - 0.40).abs() < 0.03);
        assert!(share(3) < 0.07);
    }
}

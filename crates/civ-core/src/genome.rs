use serde::{Deserialize, Serialize};

use crate::citizen::Personality;
use crate::rng::Rng;

pub const MUTATION_SIGMA: f32 = 0.05;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct PolicyWeights {
    pub research_vs_food: f32,
    pub share_vs_hoard: f32,
    pub teach_vs_work: f32,
    pub explore_vs_stay: f32,
    pub build_vs_gather: f32,
}

impl Default for PolicyWeights {
    fn default() -> PolicyWeights {
        PolicyWeights::from_genes([0.5; 5])
    }
}

impl PolicyWeights {
    pub fn genes(&self) -> [f32; 5] {
        [self.research_vs_food, self.share_vs_hoard, self.teach_vs_work, self.explore_vs_stay, self.build_vs_gather]
    }

    pub fn from_genes(genes: [f32; 5]) -> PolicyWeights {
        PolicyWeights {
            research_vs_food: genes[0].clamp(0.0, 1.0),
            share_vs_hoard: genes[1].clamp(0.0, 1.0),
            teach_vs_work: genes[2].clamp(0.0, 1.0),
            explore_vs_stay: genes[3].clamp(0.0, 1.0),
            build_vs_gather: genes[4].clamp(0.0, 1.0),
        }
    }

    pub(crate) fn mutated(&self, rng: &mut Rng, sigma: f32) -> PolicyWeights {
        let mut genes = self.genes();
        for gene in genes.iter_mut() {
            *gene += gaussian(rng) * sigma;
        }
        PolicyWeights::from_genes(genes)
    }

    pub(crate) fn blend(&self, other: &PolicyWeights, toward: f32) -> PolicyWeights {
        let mine = self.genes();
        let theirs = other.genes();
        let mut genes = [0.0; 5];
        for (index, gene) in genes.iter_mut().enumerate() {
            *gene = mine[index] + (theirs[index] - mine[index]) * toward;
        }
        PolicyWeights::from_genes(genes)
    }

    pub(crate) fn rounded(&self) -> PolicyWeights {
        let mut genes = self.genes();
        for value in genes.iter_mut() {
            *value = (*value * 1000.0).round() / 1000.0;
        }
        PolicyWeights::from_genes(genes)
    }

    pub(crate) fn average(all: &[PolicyWeights]) -> PolicyWeights {
        if all.is_empty() {
            return PolicyWeights::default();
        }
        let mut genes = [0.0; 5];
        for weights in all {
            for (index, value) in weights.genes().iter().enumerate() {
                genes[index] += value;
            }
        }
        for gene in genes.iter_mut() {
            *gene /= all.len() as f32;
        }
        PolicyWeights::from_genes(genes)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Genome {
    pub traits: [f32; 5],
    pub weights: PolicyWeights,
}

impl Genome {
    pub fn from_parts(personality: &Personality, weights: PolicyWeights) -> Genome {
        Genome {
            traits: [
                personality.sociability,
                personality.ambition,
                personality.curiosity,
                personality.aggression,
                personality.generosity,
            ],
            weights,
        }
    }

    pub fn personality(&self) -> Personality {
        Personality {
            sociability: self.traits[0],
            ambition: self.traits[1],
            curiosity: self.traits[2],
            aggression: self.traits[3],
            generosity: self.traits[4],
        }
    }

    pub fn inherit(first: &Genome, second: Option<&Genome>, seed: u64) -> Genome {
        let mut rng = Rng::new(seed);
        Genome::inherit_with(first, second, &mut rng)
    }

    pub(crate) fn inherit_with(first: &Genome, second: Option<&Genome>, rng: &mut Rng) -> Genome {
        let other = second.unwrap_or(first);
        let mut traits = [0.0; 5];
        for (index, value) in traits.iter_mut().enumerate() {
            let average = (first.traits[index] + other.traits[index]) / 2.0;
            *value = (average + gaussian(rng) * MUTATION_SIGMA).clamp(0.0, 1.0);
        }
        let weights = first.weights.blend(&other.weights, 0.5).mutated(rng, MUTATION_SIGMA);
        Genome { traits, weights }
    }

    pub(crate) fn rounded(&self) -> Genome {
        let round = |value: f32| (value * 1000.0).round() / 1000.0;
        let mut traits = self.traits;
        for value in traits.iter_mut() {
            *value = round(*value);
        }
        let mut genes = self.weights.genes();
        for value in genes.iter_mut() {
            *value = round(*value);
        }
        Genome { traits, weights: PolicyWeights::from_genes(genes) }
    }
}

pub(crate) fn gaussian(rng: &mut Rng) -> f32 {
    (rng.unit() + rng.unit() + rng.unit() + rng.unit() - 2.0) * 1.732_050_8
}

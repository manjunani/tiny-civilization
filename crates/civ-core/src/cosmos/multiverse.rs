use super::Cosmos;
use super::colony::top_alleles;
use super::energy::log10_milli;
use super::heroes::pick_for_summary;
use super::view::{AlleleShare, Ending, Phase, TierMark, UniverseSummary};

pub(crate) const LINK_CAP: u32 = 16;
pub(crate) const SUMMARY_POINTS: usize = 32;
pub(crate) const SUMMARY_HEROES: usize = 5;

pub fn type_five_k_milli(linked: u32) -> i32 {
    let linked = linked.min(LINK_CAP);
    let top = log10_milli(u64::from(LINK_CAP) + 1).unwrap_or(1);
    let here = log10_milli(u64::from(linked) + 1).unwrap_or(0);
    4_000 + here * 1_000 / top
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Sampler {
    values: Vec<i32>,
    stride: u64,
    seen: u64,
}

impl Sampler {
    pub fn push(&mut self, value: i32) {
        let stride = self.stride.max(1);
        if self.seen % stride == 0 {
            self.values.push(value);
            if self.values.len() >= SUMMARY_POINTS * 2 {
                self.values = self.values.iter().step_by(2).copied().collect();
                self.stride = stride * 2;
            }
        }
        self.seen += 1;
    }

    pub fn points(&self, last: i32) -> Vec<i32> {
        let mut all = self.values.clone();
        if all.last() != Some(&last) {
            all.push(last);
        }
        if all.len() <= SUMMARY_POINTS {
            return all;
        }
        (0..SUMMARY_POINTS).map(|index| all[index * (all.len() - 1) / (SUMMARY_POINTS - 1)]).collect()
    }
}

pub(crate) fn summary(cosmos: &Cosmos, seed: u64, ending: Ending, earth_alleles: Option<&super::colony::Alleles>) -> UniverseSummary {
    let alleles = match cosmos.phase {
        Phase::Earth => earth_alleles.copied(),
        Phase::Eons => cosmos
            .home_front()
            .and_then(|id| cosmos.colony(id))
            .or_else(|| cosmos.colony(0))
            .map(|colony| colony.alleles)
            .or_else(|| cosmos.summary.as_ref().map(|s| s.alleles)),
    };
    let top = alleles
        .map(|alleles| {
            top_alleles(&alleles, 3)
                .into_iter()
                .map(|(locus, allele, freq)| AlleleShare {
                    locus,
                    allele: locus.alleles()[usize::from(allele).min(3)].name.to_string(),
                    freq_milli: freq,
                })
                .collect()
        })
        .unwrap_or_default();
    let mut tier_turns = vec![TierMark { tier: 0, turn: 0, year: 0.0 }];
    tier_turns.extend(cosmos.marks.iter().filter(|m| m.tier > 0).map(|m| TierMark { tier: m.tier, turn: m.turn, year: m.year_milli as f64 / 1000.0 }));
    UniverseSummary {
        seed,
        parent: cosmos.parent,
        peak_milli: cosmos.peak_milli,
        tier_turns,
        climber: cosmos.climber,
        route: cosmos.route,
        top_alleles: top,
        heroes: pick_for_summary(&cosmos.heroes, SUMMARY_HEROES).into_iter().map(|hero| hero.summary()).collect(),
        ending,
        years: cosmos.year_milli as f64 / 1000.0,
        k_curve: cosmos.samples.points(cosmos.k_milli()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn type_five_runs_from_four_to_five() {
        assert_eq!(type_five_k_milli(0), 4_000);
        assert_eq!(type_five_k_milli(16), 5_000);
        assert_eq!(type_five_k_milli(400), 5_000);
        let one = type_five_k_milli(1);
        assert!((4_240..=4_250).contains(&one), "{one}");
    }

    #[test]
    fn the_sampler_keeps_at_most_thirty_two_points_in_order() {
        let mut sampler = Sampler::default();
        for value in 0..10_000 {
            sampler.push(value);
        }
        let points = sampler.points(10_000);
        assert!(points.len() <= SUMMARY_POINTS);
        assert!(points.windows(2).all(|pair| pair[0] <= pair[1]));
        assert_eq!(points.last(), Some(&10_000));
    }
}

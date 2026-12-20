use serde::Serialize;

use super::fields::FIELD_TILES;
use super::view::OriginEventKind;
use super::{CHECK_TICKS, LATTICE_HEIGHT, OriginWorld, cell_index, tile_of, wrap_x};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub enum MilestoneKind {
    Multicellular,
    Differentiation,
    Predation,
    Land,
    Sex,
    SocialGroups,
    Signalling,
    Structures,
    MindProxy,
}

pub const MILESTONE_KINDS: [MilestoneKind; 9] = [
    MilestoneKind::Multicellular,
    MilestoneKind::Differentiation,
    MilestoneKind::Predation,
    MilestoneKind::Land,
    MilestoneKind::Sex,
    MilestoneKind::SocialGroups,
    MilestoneKind::Signalling,
    MilestoneKind::Structures,
    MilestoneKind::MindProxy,
];

impl MilestoneKind {
    pub fn label(self) -> &'static str {
        match self {
            MilestoneKind::Multicellular => "Multicellular life",
            MilestoneKind::Differentiation => "Differentiated cells",
            MilestoneKind::Predation => "Predation",
            MilestoneKind::Land => "Life on land",
            MilestoneKind::Sex => "Sex",
            MilestoneKind::SocialGroups => "Social groups",
            MilestoneKind::Signalling => "Signalling",
            MilestoneKind::Structures => "Structures",
            MilestoneKind::MindProxy => "A glimmer of mind",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Milestone {
    pub kind: MilestoneKind,
    pub name: String,
    pub tick: u64,
    pub species: u32,
    pub species_name: String,
    pub text: String,
}

const MULTICELL_COLONIES: usize = 20;
const MULTICELL_SIZE: u16 = 4;
const DIFFERENTIATED_COLONIES: usize = 5;
const LINEAGE_MIN: u32 = 50;
const SOCIAL_MIN: u32 = 100;
const LAND_MEMBERS: u32 = 50;
const STRUCTURE_TILES: usize = 10;
const STRUCTURE_AGE: u64 = 2000;
const SUSTAINED_CHECKS: u32 = 4;
const STRUCTURE_BUILT: u32 = 12;
const STRUCTURE_RESIDENTS: u8 = 3;

fn dominant(mut ids: Vec<u32>) -> u32 {
    ids.sort_unstable();
    let mut best = 0;
    let mut best_count = 0;
    let mut at = 0;
    while at < ids.len() {
        let mut end = at;
        while end < ids.len() && ids[end] == ids[at] {
            end += 1;
        }
        if end - at > best_count {
            best_count = end - at;
            best = ids[at];
        }
        at = end;
    }
    best
}

impl OriginWorld {
    fn fired(&self, kind: MilestoneKind) -> bool {
        self.milestones.iter().any(|milestone| milestone.kind == kind)
    }

    fn achieve(&mut self, kind: MilestoneKind, species: u32, detail: String) {
        if self.fired(kind) || species == 0 {
            return;
        }
        let species_name = self.species.name_of(species);
        let text = format!("{}: {} ({})", kind.label(), detail, species_name);
        self.milestones.push(Milestone { kind, name: kind.label().to_string(), tick: self.tick, species, species_name, text: text.clone() });
        self.log(OriginEventKind::Milestone, text, Some(species));
    }

    fn generation_span(&self) -> u64 {
        u64::from(self.generation_ticks().clamp(20, 2000))
    }

    pub(super) fn check_milestones(&mut self) {
        self.announce_spreading_species();
        self.check_multicellular();
        self.check_differentiation();
        self.check_lineage_ratios();
        self.check_land();
        self.check_social_groups();
        self.check_structures();
        self.check_mind();
        for colony in self.colonies.iter_mut() {
            colony.split_ticks = 0;
        }
    }

    fn announce_spreading_species(&mut self) {
        let spreading: Vec<u32> =
            self.species.living().filter(|species| !species.announced && species.population >= LINEAGE_MIN).map(|species| species.id).collect();
        for id in spreading {
            if let Some(species) = self.species.get_mut(id) {
                species.announced = true;
            }
            let name = self.species.name_of(id);
            self.log(OriginEventKind::Spread, format!("A new species spreads: {name}"), Some(id));
        }
    }

    fn species_in_colonies(&self, colonies: &[u16]) -> Vec<u32> {
        let mut chosen = vec![false; self.colonies.len()];
        for colony in colonies {
            chosen[usize::from(*colony)] = true;
        }
        self.organisms.iter().filter(|o| o.alive && o.colony != 0 && chosen[usize::from(o.colony)]).map(|o| o.species).collect()
    }

    fn check_multicellular(&mut self) {
        if self.fired(MilestoneKind::Multicellular) {
            return;
        }
        let span = 3 * self.generation_span();
        let lasting: Vec<u16> = (1..self.colonies.len())
            .filter(|c| {
                let colony = &self.colonies[*c];
                colony.used && colony.size >= MULTICELL_SIZE && self.tick.saturating_sub(colony.born) >= span
            })
            .map(|c| c as u16)
            .collect();
        if lasting.len() >= MULTICELL_COLONIES {
            let ids = self.species_in_colonies(&lasting);
            let count = lasting.len();
            self.achieve(MilestoneKind::Multicellular, dominant(ids), format!("{} of 4 or more cells have held together for 3 generations", crate::text::count(count as u64, "colony", "colonies")));
        }
    }

    fn check_differentiation(&mut self) {
        if self.fired(MilestoneKind::Differentiation) {
            return;
        }
        let split: Vec<u16> = (1..self.colonies.len())
            .filter(|c| {
                let colony = &self.colonies[*c];
                colony.used && colony.size >= MULTICELL_SIZE && u64::from(colony.split_ticks) * 2 >= CHECK_TICKS
            })
            .map(|c| c as u16)
            .collect();
        self.differentiation_streak = if split.len() >= DIFFERENTIATED_COLONIES { self.differentiation_streak + 1 } else { 0 };
        if self.differentiation_streak >= SUSTAINED_CHECKS {
            let ids = self.species_in_colonies(&split);
            let count = split.len();
            self.achieve(MilestoneKind::Differentiation, dominant(ids), format!("cells in {} have run different rules at the same moment for 1,000 ticks", crate::text::count(count as u64, "colony", "colonies")));
        }
    }

    fn check_lineage_ratios(&mut self) {
        let mut predator: Option<(u64, u32)> = None;
        let mut sexual: Option<(u64, u32)> = None;
        let mut signaller: Option<(u64, u32)> = None;
        for species in self.species.nodes.iter_mut().filter(|species| species.extinct.is_none()) {
            let w = species.window;
            let sized = species.population >= LINEAGE_MIN;
            let preys = sized && w.bites >= 20 && w.intake > 0 && w.bite_intake * 10 >= w.intake;
            let mates = sized && w.births >= 40 && u64::from(w.mating_births) * 10 >= u64::from(w.births) * 3;
            let listens = sized && w.emits >= 10 && w.firings > 0 && u64::from(w.signal_firings) * 20 >= u64::from(w.firings);
            species.predation_streak = if preys { species.predation_streak + 1 } else { 0 };
            species.sex_streak = if mates { species.sex_streak + 1 } else { 0 };
            species.signal_streak = if listens { species.signal_streak + 1 } else { 0 };
            if species.predation_streak >= SUSTAINED_CHECKS {
                let share = w.bite_intake * 1000 / w.intake.max(1);
                if predator.is_none_or(|(best, _)| share > best) {
                    predator = Some((share, species.id));
                }
            }
            if species.sex_streak >= SUSTAINED_CHECKS {
                let share = u64::from(w.mating_births) * 1000 / u64::from(w.births.max(1));
                if sexual.is_none_or(|(best, _)| share > best) {
                    sexual = Some((share, species.id));
                }
            }
            if species.signal_streak >= SUSTAINED_CHECKS {
                let share = u64::from(w.signal_firings) * 1000 / u64::from(w.firings.max(1));
                if signaller.is_none_or(|(best, _)| share > best) {
                    signaller = Some((share, species.id));
                }
            }
        }
        if let Some((share, id)) = predator {
            self.achieve(MilestoneKind::Predation, id, format!("{}% of a lineage's food has come from biting other species for 1,000 ticks", share / 10));
        }
        if let Some((share, id)) = sexual {
            self.achieve(MilestoneKind::Sex, id, format!("{}% of a lineage's births have mixed two parents for 1,000 ticks", share / 10));
        }
        if let Some((share, id)) = signaller {
            self.achieve(MilestoneKind::Signalling, id, format!("{}% of a lineage's choices have answered signals from others for 1,000 ticks", share / 10));
        }
    }

    fn per_species_counts(&self, mut include: impl FnMut(&super::Organism) -> bool) -> Vec<(u32, u32)> {
        let mut ids: Vec<u32> = self.organisms.iter().filter(|o| o.alive && include(o)).map(|o| o.species).collect();
        ids.sort_unstable();
        let mut counts: Vec<(u32, u32)> = Vec::new();
        for id in ids {
            match counts.last_mut() {
                Some((last, count)) if *last == id => *count += 1,
                _ => counts.push((id, 1)),
            }
        }
        counts
    }

    fn check_land(&mut self) {
        let on_land = self.per_species_counts(|o| self.fields.land[tile_of(o.x, o.y)]);
        let needed = 5 * self.generation_span();
        let mut winner: Option<u32> = None;
        let living: Vec<u32> = self.species.living().map(|species| species.id).collect();
        for id in living {
            let count = on_land.binary_search_by_key(&id, |(species, _)| *species).map(|at| on_land[at].1).unwrap_or(0);
            if let Some(species) = self.species.get_mut(id) {
                species.land_streak = if count >= LAND_MEMBERS { species.land_streak + 1 } else { 0 };
                if u64::from(species.land_streak) * CHECK_TICKS >= needed && winner.is_none() {
                    winner = Some(id);
                }
            }
        }
        if let Some(id) = winner {
            self.achieve(MilestoneKind::Land, id, "50 or more members have lived on land for 5 generations".to_string());
        }
    }

    fn check_social_groups(&mut self) {
        if self.fired(MilestoneKind::SocialGroups) {
            return;
        }
        let candidates: Vec<u32> = self
            .species
            .living()
            .filter(|s| s.population >= SOCIAL_MIN && s.window.firings > 0 && u64::from(s.window.kin_moves) * 20 >= u64::from(s.window.firings))
            .map(|s| s.id)
            .collect();
        for id in candidates {
            let (mut near_same, mut near_total, mut wide_same, mut wide_total) = (0u64, 0u64, 0u64, 0u64);
            for organism in self.organisms.iter().filter(|o| o.alive && o.species == id && o.colony == 0) {
                for dy in -6i32..=6 {
                    let ny = i32::from(organism.y) + dy;
                    if !(0..LATTICE_HEIGHT as i32).contains(&ny) {
                        continue;
                    }
                    for dx in -6i32..=6 {
                        if dx == 0 && dy == 0 {
                            continue;
                        }
                        let value = self.cells[cell_index(wrap_x(i32::from(organism.x) + dx), ny as usize)];
                        if value == 0 {
                            continue;
                        }
                        let same = self.organisms[value as usize - 1].species == id;
                        let close = dx.abs() <= 1 && dy.abs() <= 1;
                        wide_total += 1;
                        wide_same += u64::from(same);
                        if close {
                            near_total += 1;
                            near_same += u64::from(same);
                        }
                    }
                }
            }
            if near_total >= 50 && wide_same > 0 && near_same * wide_total > 2 * wide_same * near_total {
                self.achieve(MilestoneKind::SocialGroups, id, "kin seek each other out and cluster far beyond chance".to_string());
                return;
            }
        }
    }

    fn check_structures(&mut self) {
        if self.fired(MilestoneKind::Structures) {
            return;
        }
        let mut builders: Vec<u32> = Vec::new();
        for tile in 0..FIELD_TILES {
            let since = self.fields.built_since[tile];
            if self.fields.built[tile] >= STRUCTURE_BUILT && since > 0 && self.tick.saturating_sub(since) >= STRUCTURE_AGE && self.fields.crowd[tile] >= STRUCTURE_RESIDENTS {
                builders.push(self.fields.builder[tile]);
            }
        }
        if builders.len() >= STRUCTURE_TILES {
            let count = builders.len();
            self.achieve(MilestoneKind::Structures, dominant(builders), format!("{count} built mounds have lasted 2,000 ticks and are lived in"));
        }
    }

    fn check_mind(&mut self) {
        if self.fired(MilestoneKind::MindProxy) {
            return;
        }
        let minds = self.per_species_counts(|o| o.mind);
        for (id, count) in minds {
            let population = self.species.get(id).map(|s| s.population).unwrap_or(0);
            if population >= LINEAGE_MIN && count * 4 >= population {
                self.achieve(MilestoneKind::MindProxy, id, format!("{} what they do because of what they remember", if count == 1 { "1 member changes".to_string() } else { format!("{count} members change") }));
                return;
            }
        }
    }
}

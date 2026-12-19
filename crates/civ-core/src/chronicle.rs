use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

use crate::events::EraSummary;
use crate::tech::{Era, Tech};
use crate::world::World;

pub(crate) const CHRONICLE_CAPACITY: usize = 300;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ChronicleEntry {
    pub tick: u64,
    pub era: Era,
    pub title: String,
    pub text: String,
}

#[derive(Clone, Debug)]
pub(crate) struct EraTracker {
    pub era: Era,
    pub start_tick: u64,
    pub population_peak: u32,
    pub births_at_start: u32,
    pub deaths_at_start: u32,
    pub settlements_founded: u32,
    pub technologies: Vec<Tech>,
    pub year_births: u32,
    pub year_deaths: u32,
}

impl EraTracker {
    pub fn new() -> EraTracker {
        EraTracker {
            era: Era::Stone,
            start_tick: 0,
            population_peak: 0,
            births_at_start: 0,
            deaths_at_start: 0,
            settlements_founded: 0,
            technologies: Vec::new(),
            year_births: 0,
            year_deaths: 0,
        }
    }
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Chronicle {
    pub entries: VecDeque<ChronicleEntry>,
}

pub(crate) fn record(world: &mut World, title: String, text: String) {
    let era = world.tech.era();
    let entry = ChronicleEntry { tick: world.tick, era, title, text };
    let entries = &mut world.chronicle.entries;
    entries.push_back(entry);
    while entries.len() > CHRONICLE_CAPACITY {
        let yearly = entries.iter().position(|e| e.title.starts_with("Year "));
        match yearly {
            Some(index) if index + 1 < entries.len() => {
                entries.remove(index);
            }
            _ => {
                entries.pop_front();
            }
        }
    }
}

pub(crate) fn scrub_name(world: &mut World, name: &str, with: &str) {
    for entry in world.chronicle.entries.iter_mut() {
        if let Some(title) = crate::text::scrub_word(&entry.title, name, with) {
            entry.title = title;
        }
        if let Some(text) = crate::text::scrub_word(&entry.text, name, with) {
            entry.text = text;
        }
    }
}

pub(crate) fn on_settlement_founded(world: &mut World) {
    world.era_tracker.settlements_founded += 1;
}

pub(crate) fn on_discovery(world: &mut World, tech: Tech) {
    if !world.era_tracker.technologies.contains(&tech) {
        world.era_tracker.technologies.push(tech);
    }
}

pub(crate) fn close_era(world: &mut World, next: Era) -> EraSummary {
    let tpy = u64::from(world.config.ticks_per_year);
    let tracker = world.era_tracker.clone();
    let summary = EraSummary {
        era: tracker.era,
        next_era: next,
        years: world.tick.saturating_sub(tracker.start_tick) / tpy.max(1),
        population_peak: tracker.population_peak.max(world.living_count()),
        technologies: tracker.technologies.clone(),
        births: world.births.saturating_sub(tracker.births_at_start),
        deaths: world.deaths.saturating_sub(tracker.deaths_at_start),
        settlements: world.settlements.len() as u32,
    };
    world.era_tracker = EraTracker {
        era: next,
        start_tick: world.tick,
        population_peak: world.living_count(),
        births_at_start: world.births,
        deaths_at_start: world.deaths,
        settlements_founded: 0,
        technologies: Vec::new(),
        year_births: tracker.year_births,
        year_deaths: tracker.year_deaths,
    };
    summary
}

pub(crate) fn summary_text(summary: &EraSummary) -> String {
    let techs: Vec<String> = summary.technologies.iter().map(|t| format!("{t:?}")).collect();
    let learned = if techs.is_empty() { "nothing new".to_string() } else { techs.join(", ") };
    format!(
        "The {:?} age lasted {} years: population peaked at {}, {} births, {} deaths, {} settlements standing; learned {}.",
        summary.era, summary.years, summary.population_peak, summary.births, summary.deaths, summary.settlements, learned
    )
}

pub(crate) fn update(world: &mut World) {
    let population = world.living_count();
    if population > world.era_tracker.population_peak {
        world.era_tracker.population_peak = population;
    }
    let tpy = u64::from(world.config.ticks_per_year);
    if world.tick == 0 || world.tick % tpy != 0 {
        return;
    }
    let year = world.tick / tpy;
    let births = world.births.saturating_sub(world.era_tracker.year_births);
    let deaths = world.deaths.saturating_sub(world.era_tracker.year_deaths);
    world.era_tracker.year_births = world.births;
    world.era_tracker.year_deaths = world.deaths;
    let text = format!(
        "Population {}, {} settlements, {} technologies, escape rung {}, {} births and {} deaths this year.",
        population,
        world.settlements.len(),
        world.tech.known.len(),
        world.ladder.rung,
        births,
        deaths
    );
    record(world, format!("Year {year}"), text);
}

use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

use crate::tech::{Era, Tech};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum EventKind {
    Birth,
    Death,
    Pairing,
    Built,
    SettlementFounded,
    LeaderChosen,
    RuleSet,
    Discovery,
    Migration,
    Trade,
    Famine,
    WeatherChange,
    Season,
    AgentJoined,
    AgentLeft,
    AgentSaid,
    Influence,
    DirectiveIssued,
    DirectiveDone,
    DirectiveFailed,
    EraReached,
    QuestionAsked,
    Enlightenment,
    RungReached,
    RungLost,
    Escape,
    TechLost,
    Shock,
    ProphetRose,
    Schism,
    Raid,
    Truce,
    Exiled,
    Festival,
    ScenarioWon,
    ScenarioLost,
    Reincarnated,
    Learned,
    MachineStage,
    Singularity,
    Tripwire,
    MachineShutdown,
    Breakout,
    Contact,
    KardashevStep,
    TypeReached,
    ClimateCrisis,
    Launch,
    LaunchFailed,
    ColonyFounded,
    ColonyLost,
    Secession,
    SwarmMilestone,
    FirstSignal,
    HeroMoment,
    ForkGate,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct EraSummary {
    pub era: Era,
    pub next_era: Era,
    pub years: u64,
    pub population_peak: u32,
    pub technologies: Vec<Tech>,
    pub births: u32,
    pub deaths: u32,
    pub settlements: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Event {
    pub id: u64,
    pub tick: u64,
    pub kind: EventKind,
    pub text: String,
    pub citizens: Vec<u32>,
    pub x: u16,
    pub y: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<EraSummary>,
    #[serde(skip)]
    pub(crate) spoken: Option<Spoken>,
}

pub(crate) const WITHDRAWN: &str = "(words withdrawn)";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Spoken {
    pub agent: u32,
    pub prefix: usize,
}

impl Spoken {
    pub(crate) fn withdraw(self, text: &mut String) {
        let keep = if text.is_char_boundary(self.prefix) { self.prefix } else { 0 };
        text.truncate(keep);
        text.push_str(WITHDRAWN);
    }
}

pub(crate) fn scrub_spoken(text: &mut String, spoken: &mut Option<Spoken>, name: &str, with: &str) {
    match spoken {
        Some(spoken) => {
            if !text.is_char_boundary(spoken.prefix) {
                return;
            }
            if let Some(head) = crate::text::scrub_word(&text[..spoken.prefix], name, with) {
                let tail = text.split_off(spoken.prefix);
                spoken.prefix = head.len();
                *text = head + &tail;
            }
        }
        None => {
            if let Some(scrubbed) = crate::text::scrub_word(text, name, with) {
                *text = scrubbed;
            }
        }
    }
}

pub(crate) const EVENT_CAPACITY: usize = 500;

#[derive(Clone, Debug, Default)]
pub(crate) struct EventLog {
    events: VecDeque<Event>,
    next_id: u64,
}

impl EventLog {
    pub fn push(&mut self, tick: u64, kind: EventKind, text: String, citizens: Vec<u32>, position: (u16, u16)) -> u64 {
        self.push_with(tick, kind, text, citizens, position, None)
    }

    pub fn push_with(
        &mut self,
        tick: u64,
        kind: EventKind,
        text: String,
        citizens: Vec<u32>,
        position: (u16, u16),
        summary: Option<EraSummary>,
    ) -> u64 {
        self.insert(tick, kind, text, citizens, position, summary, None)
    }

    pub fn push_spoken(
        &mut self,
        tick: u64,
        kind: EventKind,
        text: String,
        citizens: Vec<u32>,
        position: (u16, u16),
        spoken: Spoken,
    ) -> u64 {
        self.insert(tick, kind, text, citizens, position, None, Some(spoken))
    }

    pub fn scrub_name(&mut self, citizen: u32, name: &str, with: &str) {
        for event in self.events.iter_mut().filter(|event| event.citizens.contains(&citizen)) {
            scrub_spoken(&mut event.text, &mut event.spoken, name, with);
        }
    }

    pub fn withdraw(&mut self, agent: u32) {
        for event in self.events.iter_mut() {
            if let Some(spoken) = event.spoken.take_if(|spoken| spoken.agent == agent) {
                spoken.withdraw(&mut event.text);
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn insert(
        &mut self,
        tick: u64,
        kind: EventKind,
        text: String,
        citizens: Vec<u32>,
        position: (u16, u16),
        summary: Option<EraSummary>,
        spoken: Option<Spoken>,
    ) -> u64 {
        self.next_id += 1;
        self.events.push_back(Event {
            id: self.next_id,
            tick,
            kind,
            text,
            citizens,
            x: position.0,
            y: position.1,
            summary,
            spoken,
        });
        while self.events.len() > EVENT_CAPACITY {
            self.events.pop_front();
        }
        self.next_id
    }

    pub fn since(&self, last_id: u64) -> Vec<Event> {
        self.events.iter().filter(|event| event.id > last_id).cloned().collect()
    }

    pub fn last_id(&self) -> u64 {
        self.next_id
    }

    pub fn all(&self) -> Vec<Event> {
        self.events.iter().cloned().collect()
    }

    pub fn near(&self, x: u16, y: u16, radius: i32, limit: usize) -> Vec<Event> {
        let mut found: Vec<Event> = self
            .events
            .iter()
            .rev()
            .filter(|event| {
                let dx = i32::from(event.x) - i32::from(x);
                let dy = i32::from(event.y) - i32::from(y);
                dx * dx + dy * dy <= radius * radius
            })
            .take(limit)
            .cloned()
            .collect();
        found.reverse();
        found
    }
}

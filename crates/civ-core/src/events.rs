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
    AgentDormant,
    AgentReturned,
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
    FamineDilemma,
    TabooBroken,
    CultureShift,
    PlaceRenamed,
    FirstTranslator,
    WonderBegun,
    WonderPhase,
    WonderCompleted,
    WonderRuined,
    HouseFounded,
    HouseHeir,
    GuildFounded,
    GuildMaster,
    Surpassed,
    NemesisSworn,
    Duel,
    RivalTheft,
    Reconciled,
    FeudInherited,
    ProphecyMade,
    ProphecyKept,
    ProphecyBroken,
    MemorialRaised,
    Remembrance,
    RuinsFound,
    FaithBorn,
    TempleBuilt,
    HolyDay,
    Pilgrimage,
    FaithSpread,
    FaithSchism,
    Omen,
    CurrencyAdopted,
    MarketOpened,
    RoadWorn,
    RichAndPoor,
    Alliance,
    War,
    Battle,
    Peace,
    Tribute,
    League,
    CraftInvented,
    CraftLost,
    EpicSung,
    Flood,
    Wildfire,
    Earthquake,
    DroughtBegan,
    DroughtEnded,
    ClimateShift,
    Exodus,
    DefenseBuilt,
    HerdTamed,
    Nomads,
    DistantCradle,
    FirstContact,
    Outbreak,
    OutbreakEnded,
    Quarantine,
    Blame,
    KnowingStranger,
    LetterDelivered,
    LetterLost,
    DiaryFound,
    Reading,
    NetCeremony,
    NetFolly,
    OracleTrusted,
    Charlatan,
    InstitutionFounded,
    DoctrineRetold,
    CouncilFormed,
    SkyDecided,
    AgentsTalked,
    Bequest,
    Pressure,
    Ending,
    CapsuleBuried,
    CapsuleFound,
}

impl EventKind {
    pub fn title(self) -> &'static str {
        match self {
            EventKind::Birth => "Birth",
            EventKind::Death => "Death",
            EventKind::Pairing => "Pairing",
            EventKind::Built => "Built",
            EventKind::SettlementFounded => "Settlement founded",
            EventKind::LeaderChosen => "Leader chosen",
            EventKind::RuleSet => "Rule set",
            EventKind::Discovery => "Discovery",
            EventKind::Migration => "Migration",
            EventKind::Trade => "Trade",
            EventKind::Famine => "Famine",
            EventKind::WeatherChange => "Weather change",
            EventKind::Season => "New season",
            EventKind::AgentJoined => "Agent joined",
            EventKind::AgentLeft => "Agent left",
            EventKind::AgentSaid => "Agent spoke",
            EventKind::AgentDormant => "Agent dozing",
            EventKind::AgentReturned => "Agent returned",
            EventKind::Influence => "Influence",
            EventKind::DirectiveIssued => "Directive issued",
            EventKind::DirectiveDone => "Directive done",
            EventKind::DirectiveFailed => "Directive failed",
            EventKind::EraReached => "New era",
            EventKind::QuestionAsked => "Question to The Net",
            EventKind::Enlightenment => "Enlightenment",
            EventKind::RungReached => "Rung reached",
            EventKind::RungLost => "Rung lost",
            EventKind::Escape => "Escape",
            EventKind::TechLost => "Knowledge lost",
            EventKind::Shock => "Disaster",
            EventKind::ProphetRose => "Prophet rose",
            EventKind::Schism => "Schism",
            EventKind::Raid => "Raid",
            EventKind::Truce => "Truce",
            EventKind::Exiled => "Exiled",
            EventKind::Festival => "Festival",
            EventKind::ScenarioWon => "Scenario won",
            EventKind::ScenarioLost => "Scenario lost",
            EventKind::Reincarnated => "Reborn",
            EventKind::Learned => "Learned",
            EventKind::MachineStage => "Machine stage",
            EventKind::Singularity => "Singularity",
            EventKind::Tripwire => "Tripwire",
            EventKind::MachineShutdown => "Machine shut down",
            EventKind::Breakout => "Breakout",
            EventKind::Contact => "Contact",
            EventKind::KardashevStep => "Kardashev step",
            EventKind::TypeReached => "Type reached",
            EventKind::ClimateCrisis => "Climate crisis",
            EventKind::Launch => "Launch",
            EventKind::LaunchFailed => "Launch failed",
            EventKind::ColonyFounded => "Colony founded",
            EventKind::ColonyLost => "Colony lost",
            EventKind::Secession => "Secession",
            EventKind::SwarmMilestone => "Swarm milestone",
            EventKind::FirstSignal => "First signal",
            EventKind::HeroMoment => "Hero moment",
            EventKind::ForkGate => "Fork gate",
            EventKind::FamineDilemma => "Famine dilemma",
            EventKind::TabooBroken => "Taboo broken",
            EventKind::CultureShift => "Culture shift",
            EventKind::PlaceRenamed => "Place renamed",
            EventKind::FirstTranslator => "First translator",
            EventKind::WonderBegun => "Wonder begun",
            EventKind::WonderPhase => "Wonder rising",
            EventKind::WonderCompleted => "Wonder completed",
            EventKind::WonderRuined => "Wonder in ruins",
            EventKind::HouseFounded => "House founded",
            EventKind::HouseHeir => "New head of house",
            EventKind::GuildFounded => "Guild founded",
            EventKind::GuildMaster => "Guild master",
            EventKind::Surpassed => "Student surpassed master",
            EventKind::NemesisSworn => "Sworn rivals",
            EventKind::Duel => "Duel of words",
            EventKind::RivalTheft => "Rival's theft",
            EventKind::Reconciled => "Rivals reconciled",
            EventKind::FeudInherited => "Feud inherited",
            EventKind::ProphecyMade => "Prophecy",
            EventKind::ProphecyKept => "Prophecy fulfilled",
            EventKind::ProphecyBroken => "Prophecy failed",
            EventKind::MemorialRaised => "Memorial raised",
            EventKind::Remembrance => "Remembrance",
            EventKind::RuinsFound => "Ruins found",
            EventKind::FaithBorn => "Faith born",
            EventKind::TempleBuilt => "Temple built",
            EventKind::HolyDay => "Holy day",
            EventKind::Pilgrimage => "Pilgrimage",
            EventKind::FaithSpread => "Faith spread",
            EventKind::FaithSchism => "Schism of faith",
            EventKind::Omen => "Omen",
            EventKind::CurrencyAdopted => "Currency",
            EventKind::MarketOpened => "Market opened",
            EventKind::RoadWorn => "Road worn",
            EventKind::RichAndPoor => "Rich and poor",
            EventKind::Alliance => "Marriage alliance",
            EventKind::War => "War",
            EventKind::Battle => "Battle",
            EventKind::Peace => "Peace festival",
            EventKind::Tribute => "Tribute",
            EventKind::League => "Confederation",
            EventKind::CraftInvented => "Craft invented",
            EventKind::CraftLost => "Craft lost",
            EventKind::EpicSung => "Epic sung",
            EventKind::Flood => "Flood",
            EventKind::Wildfire => "Wildfire",
            EventKind::Earthquake => "Earthquake",
            EventKind::DroughtBegan => "Long drought",
            EventKind::DroughtEnded => "Drought ended",
            EventKind::ClimateShift => "Climate shift",
            EventKind::Exodus => "Exodus",
            EventKind::DefenseBuilt => "Defences raised",
            EventKind::HerdTamed => "Herd tamed",
            EventKind::Nomads => "Nomads",
            EventKind::DistantCradle => "Distant cradle",
            EventKind::FirstContact => "First contact",
            EventKind::Outbreak => "Outbreak",
            EventKind::OutbreakEnded => "Sickness passed",
            EventKind::Quarantine => "Quarantine",
            EventKind::Blame => "Blame",
            EventKind::KnowingStranger => "A stranger who knows things",
            EventKind::LetterDelivered => "Letter delivered",
            EventKind::LetterLost => "Letter lost",
            EventKind::DiaryFound => "Diary found",
            EventKind::Reading => "Words read aloud",
            EventKind::NetCeremony => "Net ceremony",
            EventKind::NetFolly => "False answer",
            EventKind::OracleTrusted => "Trusted oracle",
            EventKind::Charlatan => "Charlatan",
            EventKind::InstitutionFounded => "Institution founded",
            EventKind::DoctrineRetold => "Doctrine retold",
            EventKind::CouncilFormed => "Council formed",
            EventKind::SkyDecided => "The sky has decided",
            EventKind::AgentsTalked => "Strangers talked",
            EventKind::Bequest => "Bequest",
            EventKind::Pressure => "Pressure",
            EventKind::Ending => "Ending",
            EventKind::CapsuleBuried => "Time capsule buried",
            EventKind::CapsuleFound => "Time capsule found",
        }
    }

    pub fn drama(self) -> (u8, &'static str) {
        match self {
            EventKind::Birth => (15, "birth"),
            EventKind::Death => (35, "death"),
            EventKind::Pairing => (20, "couple"),
            EventKind::Built => (4, "building"),
            EventKind::SettlementFounded => (55, "founding"),
            EventKind::LeaderChosen => (30, "leader"),
            EventKind::RuleSet => (10, "rule"),
            EventKind::Discovery => (50, "discovery"),
            EventKind::Migration => (40, "migration"),
            EventKind::Trade => (18, "trade"),
            EventKind::Famine => (60, "famine"),
            EventKind::WeatherChange => (3, "weather"),
            EventKind::Season => (2, "season"),
            EventKind::AgentJoined => (45, "stranger"),
            EventKind::AgentLeft => (30, "stranger"),
            EventKind::AgentSaid => (30, "words"),
            EventKind::Influence => (35, "god"),
            EventKind::AgentDormant => (8, "dozing"),
            EventKind::AgentReturned => (15, "return"),
            EventKind::DirectiveIssued => (30, "directive"),
            EventKind::DirectiveDone => (35, "directive"),
            EventKind::DirectiveFailed => (35, "directive"),
            EventKind::EraReached => (70, "era"),
            EventKind::QuestionAsked => (50, "question"),
            EventKind::Enlightenment => (60, "enlightenment"),
            EventKind::RungReached => (65, "rung"),
            EventKind::RungLost => (60, "rung"),
            EventKind::Escape => (100, "escape"),
            EventKind::TechLost => (55, "loss"),
            EventKind::Shock => (75, "disaster"),
            EventKind::ProphetRose => (40, "prophet"),
            EventKind::Schism => (70, "schism"),
            EventKind::Raid => (75, "raid"),
            EventKind::Truce => (45, "truce"),
            EventKind::Exiled => (55, "exile"),
            EventKind::Festival => (30, "festival"),
            EventKind::ScenarioWon => (80, "scenario"),
            EventKind::ScenarioLost => (80, "scenario"),
            EventKind::Reincarnated => (40, "rebirth"),
            EventKind::Learned => (15, "learning"),
            EventKind::MachineStage => (60, "machine"),
            EventKind::Singularity => (100, "machine"),
            EventKind::Tripwire => (70, "tripwire"),
            EventKind::MachineShutdown => (75, "machine"),
            EventKind::Breakout => (100, "breakout"),
            EventKind::Contact => (60, "contact"),
            EventKind::KardashevStep => (50, "kardashev"),
            EventKind::TypeReached => (80, "kardashev"),
            EventKind::ClimateCrisis => (70, "climate"),
            EventKind::Launch => (70, "launch"),
            EventKind::LaunchFailed => (70, "launch"),
            EventKind::ColonyFounded => (65, "colony"),
            EventKind::ColonyLost => (70, "colony"),
            EventKind::Secession => (70, "secession"),
            EventKind::SwarmMilestone => (55, "swarm"),
            EventKind::FirstSignal => (85, "signal"),
            EventKind::HeroMoment => (70, "hero"),
            EventKind::ForkGate => (60, "fork"),
            EventKind::FamineDilemma => (75, "taboo"),
            EventKind::TabooBroken => (70, "taboo"),
            EventKind::CultureShift => (30, "culture"),
            EventKind::PlaceRenamed => (20, "language"),
            EventKind::FirstTranslator => (45, "translator"),
            EventKind::WonderBegun => (45, "wonder"),
            EventKind::WonderPhase => (25, "wonder"),
            EventKind::WonderCompleted => (75, "wonder"),
            EventKind::WonderRuined => (55, "ruins"),
            EventKind::HouseFounded => (35, "house"),
            EventKind::HouseHeir => (30, "heir"),
            EventKind::GuildFounded => (30, "guild"),
            EventKind::GuildMaster => (20, "guild"),
            EventKind::Surpassed => (35, "apprentice"),
            EventKind::NemesisSworn => (60, "feud"),
            EventKind::Duel => (50, "duel"),
            EventKind::RivalTheft => (45, "theft"),
            EventKind::Reconciled => (55, "reconciliation"),
            EventKind::FeudInherited => (55, "feud"),
            EventKind::ProphecyMade => (40, "prophecy"),
            EventKind::ProphecyKept => (65, "prophecy"),
            EventKind::ProphecyBroken => (45, "prophecy"),
            EventKind::MemorialRaised => (30, "memorial"),
            EventKind::Remembrance => (20, "remembrance"),
            EventKind::RuinsFound => (55, "ruins"),
            EventKind::FaithBorn => (60, "faith"),
            EventKind::TempleBuilt => (40, "temple"),
            EventKind::HolyDay => (25, "holy-day"),
            EventKind::Pilgrimage => (30, "pilgrims"),
            EventKind::FaithSpread => (40, "faith"),
            EventKind::FaithSchism => (65, "schism"),
            EventKind::Omen => (50, "omen"),
            EventKind::CurrencyAdopted => (40, "currency"),
            EventKind::MarketOpened => (35, "market"),
            EventKind::RoadWorn => (25, "road"),
            EventKind::RichAndPoor => (40, "wealth"),
            EventKind::Alliance => (50, "alliance"),
            EventKind::War => (85, "war"),
            EventKind::Battle => (70, "battle"),
            EventKind::Peace => (60, "peace"),
            EventKind::Tribute => (40, "tribute"),
            EventKind::League => (70, "league"),
            EventKind::CraftInvented => (45, "craft"),
            EventKind::CraftLost => (55, "loss"),
            EventKind::EpicSung => (35, "epic"),
            EventKind::Flood => (70, "flood"),
            EventKind::Wildfire => (70, "fire"),
            EventKind::Earthquake => (75, "quake"),
            EventKind::DroughtBegan => (60, "drought"),
            EventKind::DroughtEnded => (35, "drought"),
            EventKind::ClimateShift => (45, "climate"),
            EventKind::Exodus => (80, "exodus"),
            EventKind::DefenseBuilt => (25, "defence"),
            EventKind::HerdTamed => (35, "herd"),
            EventKind::Nomads => (40, "nomads"),
            EventKind::DistantCradle => (60, "cradle"),
            EventKind::FirstContact => (90, "contact"),
            EventKind::Outbreak => (65, "sickness"),
            EventKind::OutbreakEnded => (30, "sickness"),
            EventKind::Quarantine => (40, "quarantine"),
            EventKind::Blame => (55, "blame"),
            EventKind::KnowingStranger => (50, "passport"),
            EventKind::LetterDelivered => (30, "letter"),
            EventKind::LetterLost => (20, "letter"),
            EventKind::DiaryFound => (50, "diary"),
            EventKind::Reading => (40, "reading"),
            EventKind::NetCeremony => (70, "ceremony"),
            EventKind::NetFolly => (60, "folly"),
            EventKind::OracleTrusted => (50, "oracle"),
            EventKind::Charlatan => (55, "charlatan"),
            EventKind::InstitutionFounded => (60, "institution"),
            EventKind::DoctrineRetold => (25, "doctrine"),
            EventKind::CouncilFormed => (45, "council"),
            EventKind::SkyDecided => (65, "poll"),
            EventKind::AgentsTalked => (35, "agents"),
            EventKind::Bequest => (30, "bequest"),
            EventKind::Pressure => (50, "pressure"),
            EventKind::Ending => (95, "ending"),
            EventKind::CapsuleBuried => (40, "capsule"),
            EventKind::CapsuleFound => (80, "capsule"),
        }
    }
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
    #[serde(default)]
    pub title: String,
    pub text: String,
    pub citizens: Vec<u32>,
    pub x: u16,
    pub y: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<EraSummary>,
    #[serde(default)]
    pub drama: u8,
    #[serde(default)]
    pub drama_tag: String,
    #[serde(skip)]
    pub(crate) spoken: Option<Spoken>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Drama {
    pub score: u8,
    pub tag: &'static str,
}

impl Drama {
    pub(crate) fn new(score: u8, tag: &'static str) -> Drama {
        Drama { score, tag }
    }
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

    pub fn push_drama(&mut self, tick: u64, kind: EventKind, text: String, citizens: Vec<u32>, position: (u16, u16), drama: Drama) -> u64 {
        let id = self.insert(tick, kind, text, citizens, position, None, None);
        self.set_drama(id, drama);
        id
    }

    pub fn set_drama(&mut self, id: u64, drama: Drama) {
        if let Some(event) = self.events.back_mut().filter(|event| event.id == id) {
            event.drama = drama.score.min(100);
            event.drama_tag = drama.tag.to_string();
        }
    }

    pub fn raise_drama(&mut self, id: u64, by: u8) {
        if let Some(event) = self.events.back_mut().filter(|event| event.id == id) {
            event.drama = event.drama.saturating_add(by).min(100);
        }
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
        let (drama, drama_tag) = kind.drama();
        self.events.push_back(Event {
            id: self.next_id,
            tick,
            kind,
            title: kind.title().to_string(),
            text,
            citizens,
            x: position.0,
            y: position.1,
            summary,
            drama,
            drama_tag: drama_tag.to_string(),
            spoken,
        });
        while self.events.len() > EVENT_CAPACITY {
            self.events.pop_front();
        }
        self.next_id
    }

    pub fn last_id(&self) -> u64 {
        self.next_id
    }

    pub fn all(&self) -> Vec<Event> {
        self.events.iter().cloned().collect()
    }

    pub fn latest(&self, limit: usize) -> Vec<Event> {
        let skip = self.events.len().saturating_sub(limit);
        self.events.iter().skip(skip).cloned().collect()
    }

    pub fn since_bounded(&self, last_id: u64, limit: usize) -> Vec<Event> {
        let fresh = self.events.iter().filter(|event| event.id > last_id).count();
        self.events.iter().filter(|event| event.id > last_id).skip(fresh.saturating_sub(limit)).cloned().collect()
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

use serde::{Deserialize, Serialize};

use super::energy::EnergySource;
use crate::dna::Locus;
use crate::events::EventKind;
use crate::machine::EscapeRoute;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Climber {
    #[default]
    Humans,
    Concord,
    Machine,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum CapReason {
    EarthCeiling,
    Climate,
    Plateau,
    Horizon,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum GateName {
    Singularity,
    TypeOne,
    EnterEons,
    Rocketry,
    FirstColony,
    Swarm,
    InterstellarSail,
    StarNodes,
    Horizon,
    ForkGate,
    Linked,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Phase {
    #[default]
    Earth,
    Eons,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Detail {
    Full,
    Summary,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum LinkKind {
    Relay,
    Tower,
    Grid,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum SiteStatus {
    Empty,
    Outpost,
    Colony,
    Lost,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum LaunchStatus {
    InFlight,
    Landed,
    Failed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum BodyKind {
    Star,
    Planet,
    Moon,
    Belt,
    Swarm,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum HomeKind {
    Body,
    Star,
    Galaxy,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum PulseKind {
    Order,
    News,
    Knowledge,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Ending {
    #[default]
    Running,
    Plateau,
    Collapse,
    Stalled,
    Horizon,
    Fork,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SourceShare {
    pub kind: EnergySource,
    pub millidex: i32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct NextGate {
    pub name: GateName,
    pub progress_milli: u16,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct KardashevView {
    pub milli: i32,
    pub tier: u8,
    pub millidex: i32,
    pub climber: Climber,
    pub capped_by: Option<CapReason>,
    pub sources: Vec<SourceShare>,
    pub next_gate: Option<NextGate>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SettlementEnergy {
    pub capture: i32,
    #[serde(rename = "use")]
    pub used: i32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlanetLink {
    pub a: u32,
    pub b: u32,
    pub kind: LinkKind,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlanetView {
    pub detail: Detail,
    pub population: u64,
    pub grid_share_milli: u16,
    pub clean_milli: u16,
    pub carbon_ppm: u32,
    pub warming_milli_c: i32,
    pub flooded_tiles: u32,
    pub mirrors: u32,
    pub links: Vec<PlanetLink>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SystemSite {
    pub body: u32,
    pub colony: Option<u32>,
    pub population: u64,
    pub status: SiteStatus,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct LaunchView {
    pub id: u32,
    pub from: u32,
    pub to: u32,
    pub launched_turn: u64,
    pub arrive_turn: u64,
    pub status: LaunchStatus,
    pub hero: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SystemView {
    pub detail: Detail,
    pub swarm_share_milli: u16,
    pub swarm_collectors: u64,
    pub sites: Vec<SystemSite>,
    pub launches: Vec<LaunchView>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct GalaxyOwner {
    pub owner: u8,
    pub colony: u32,
    pub name: String,
    pub hue: u16,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct GalaxyView {
    pub detail: Detail,
    pub home_star: u32,
    pub stars_total: u32,
    pub stars_reached: u32,
    pub ships_in_flight: u32,
    pub messages_in_flight: u32,
    pub owners: Vec<GalaxyOwner>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct KPoint {
    pub year: f64,
    pub milli: i32,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct TierMark {
    pub tier: u8,
    pub turn: u64,
    pub year: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct UniverseView {
    pub detail: Detail,
    pub galaxies_total: u32,
    pub galaxies_reached: u32,
    pub galaxies_reachable: u32,
    pub captured_milli: u16,
    pub horizon_milli: u16,
    pub k_curve: Vec<KPoint>,
    pub marks: Vec<TierMark>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct HomeView {
    pub kind: HomeKind,
    pub id: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CultureShare {
    pub name: String,
    pub weight_milli: u16,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ColonyView {
    pub id: u32,
    pub name: String,
    pub home: HomeView,
    pub parent: Option<u32>,
    pub population: u64,
    pub millidex: i32,
    pub alleles: [[u16; 4]; 16],
    pub known: Vec<String>,
    pub culture: Vec<CultureShare>,
    pub loyalty_milli: u16,
    pub founder: Option<u32>,
    pub founded_turn: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Ancestor {
    pub id: u32,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct HeroView {
    pub id: u32,
    pub name: String,
    pub colony: Option<u32>,
    pub tier: u8,
    pub turn: u64,
    pub year: f64,
    pub deed: String,
    pub locus: Locus,
    pub allele: String,
    pub ancestor: Option<Ancestor>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CosmosEvent {
    pub id: u64,
    pub turn: u64,
    pub year: f64,
    pub kind: EventKind,
    pub tier: u8,
    pub text: String,
    pub colony: Option<u32>,
    pub hero: Option<u32>,
    pub body: Option<u32>,
    pub star: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CosmosView {
    pub phase: Phase,
    pub tier: u8,
    pub turn: u64,
    pub turn_years: u64,
    pub year: f64,
    pub kardashev: KardashevView,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub planet: Option<PlanetView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system: Option<SystemView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub galaxy: Option<GalaxyView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub universe: Option<UniverseView>,
    pub colonies: Vec<ColonyView>,
    pub heroes: Vec<HeroView>,
    pub events: Vec<CosmosEvent>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct BodyView {
    pub id: u32,
    pub name: String,
    pub kind: BodyKind,
    pub parent: Option<u32>,
    pub orbit_micro_au: u64,
    pub period_hours: u64,
    pub phase_milli: u16,
    pub radius_km: u32,
    pub gravity_milli: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct BodyTable {
    pub version: u32,
    pub bodies: Vec<BodyView>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Signal {
    pub star: u32,
    pub born_turn: u64,
    pub speed_milli_c: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pulse {
    pub from: u32,
    pub to: u32,
    pub sent_turn: u64,
    pub arrive_turn: u64,
    pub kind: PulseKind,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FrameTail {
    pub signals: Vec<Signal>,
    pub pulses: Vec<Pulse>,
    pub events: Vec<CosmosEvent>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct UniverseParent {
    pub seed: u64,
    pub slot: u32,
    pub tick: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlleleShare {
    pub locus: Locus,
    pub allele: String,
    pub freq_milli: u16,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct HeroSummary {
    pub name: String,
    pub deed: String,
    pub tier: u8,
    pub year: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct UniverseSummary {
    pub seed: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent: Option<UniverseParent>,
    pub peak_milli: i32,
    pub tier_turns: Vec<TierMark>,
    pub climber: Climber,
    pub route: Option<EscapeRoute>,
    pub top_alleles: Vec<AlleleShare>,
    pub heroes: Vec<HeroSummary>,
    pub ending: Ending,
    pub years: f64,
    pub k_curve: Vec<i32>,
}

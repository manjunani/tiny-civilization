import type { Config } from "../sim/types";

export const CONTRACT_VERSION = 1;

export const KARDASHEV_TIERS = [0, 1, 2, 3, 4, 5] as const;
export type KardashevTier = (typeof KARDASHEV_TIERS)[number];
export const MAX_TIER: KardashevTier = 5;

export const TIER_NAMES: Readonly<Record<KardashevTier, string>> = {
  0: "Type 0",
  1: "Type I",
  2: "Type II",
  3: "Type III",
  4: "Type IV",
  5: "Type V",
};

export const TYPE_ONE_MILLIDEX = 16_000;
export const SAGAN_BASE_MILLIDEX = 6_000;
export const EARTH_CEILING_MILLI = 850;
export const EONS_ENTRY_MILLI = 1_000;
export const MULTIVERSE_LINK_CAP = 16;

export const CLIMBERS = ["Humans", "Concord", "Machine"] as const;
export type Climber = (typeof CLIMBERS)[number];

export const ROUTES = ["Handshake", "Breakout"] as const;
export type Route = (typeof ROUTES)[number];

export const CAP_REASONS = ["EarthCeiling", "Climate", "Plateau", "Horizon"] as const;
export type CapReason = (typeof CAP_REASONS)[number];

export const ENERGY_SOURCES = [
  "Food",
  "Wood",
  "Farm",
  "WindWater",
  "Generator",
  "Grid",
  "Machine",
  "Mirrors",
  "Swarm",
  "Stars",
  "Galaxies",
  "Multiverse",
] as const;
export type EnergySource = (typeof ENERGY_SOURCES)[number];

export const GATES = [
  "Singularity",
  "TypeOne",
  "EnterEons",
  "Rocketry",
  "FirstColony",
  "Swarm",
  "InterstellarSail",
  "StarNodes",
  "Horizon",
  "ForkGate",
  "Linked",
] as const;
export type GateName = (typeof GATES)[number];

export interface KardashevSourceShare {
  kind: EnergySource;
  millidex: number;
}

export interface NextGate {
  name: GateName;
  progress_milli: number;
}

export interface Kardashev {
  milli: number;
  tier: KardashevTier;
  millidex: number;
  climber: Climber;
  capped_by: CapReason | null;
  sources: KardashevSourceShare[];
  next_gate: NextGate | null;
}

export interface SettlementEnergy {
  capture: number;
  use: number;
}

export const COSMOS_EVENT_KINDS = [
  "KardashevStep",
  "TypeReached",
  "ClimateCrisis",
  "Launch",
  "LaunchFailed",
  "ColonyFounded",
  "ColonyLost",
  "Secession",
  "SwarmMilestone",
  "FirstSignal",
  "HeroMoment",
  "ForkGate",
] as const;
export type CosmosEventKind = (typeof COSMOS_EVENT_KINDS)[number];

export interface CosmosEvent {
  id: number;
  turn: number;
  year: number;
  kind: CosmosEventKind;
  tier: KardashevTier;
  text: string;
  colony: number | null;
  hero: number | null;
  body: number | null;
  star: number | null;
}

export const SPACE_TECHS = [
  "Rocketry",
  "OrbitalYards",
  "Habitats",
  "Fusion",
  "SolarSwarm",
  "Terraforming",
  "Cryosleep",
  "InterstellarSail",
  "Antimatter",
  "StarLifting",
  "GalacticRelay",
  "ForkGate",
] as const;
export type SpaceTech = (typeof SPACE_TECHS)[number];

export const LOCI = [
  "BOND",
  "DRIVE",
  "WONDER",
  "FIRE",
  "GIFT",
  "TINKER",
  "HEARTH",
  "VOICE",
  "ROAM",
  "MASON",
  "HARDY",
  "THRIFT",
  "ELDER",
  "BLOOM",
  "WARD",
  "MARK",
] as const;
export type Locus = (typeof LOCI)[number];
export const ALLELES_PER_LOCUS = 4;

export const HOME_KINDS = ["Body", "Star", "Galaxy"] as const;
export type HomeKind = (typeof HOME_KINDS)[number];

export interface ColonyHome {
  kind: HomeKind;
  id: number;
}

export interface CultureWeight {
  name: string;
  weight_milli: number;
}

export interface Colony {
  id: number;
  name: string;
  home: ColonyHome;
  parent: number | null;
  population: number;
  millidex: number;
  alleles: number[][];
  known: string[];
  culture: CultureWeight[];
  loyalty_milli: number;
  founder: number | null;
  founded_turn: number;
}

export interface HeroAncestor {
  id: number;
  name: string;
}

export interface Hero {
  id: number;
  name: string;
  colony: number | null;
  tier: KardashevTier;
  turn: number;
  year: number;
  deed: string;
  locus: Locus;
  allele: string;
  ancestor: HeroAncestor | null;
}

export type ViewDetail = "full" | "summary";

export const LINK_KINDS = ["Relay", "Tower", "Grid"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export interface PlanetLink {
  a: number;
  b: number;
  kind: LinkKind;
}

export interface PlanetView {
  detail: ViewDetail;
  population: number;
  grid_share_milli: number;
  clean_milli: number;
  carbon_ppm: number;
  warming_milli_c: number;
  flooded_tiles: number;
  mirrors: number;
  links: PlanetLink[];
}

export const SITE_STATUSES = ["Empty", "Outpost", "Colony", "Lost"] as const;
export type SiteStatus = (typeof SITE_STATUSES)[number];

export interface SystemSite {
  body: number;
  colony: number | null;
  population: number;
  status: SiteStatus;
}

export const LAUNCH_STATUSES = ["InFlight", "Landed", "Failed"] as const;
export type LaunchStatus = (typeof LAUNCH_STATUSES)[number];

export interface Launch {
  id: number;
  from: number;
  to: number;
  launched_turn: number;
  arrive_turn: number;
  status: LaunchStatus;
  hero: number | null;
}

export interface SystemView {
  detail: ViewDetail;
  swarm_share_milli: number;
  swarm_collectors: number;
  sites: SystemSite[];
  launches: Launch[];
}

export interface GalaxyOwner {
  owner: number;
  colony: number;
  name: string;
  hue: number;
}

export interface GalaxyView {
  detail: ViewDetail;
  home_star: number;
  stars_total: number;
  stars_reached: number;
  ships_in_flight: number;
  messages_in_flight: number;
  owners: GalaxyOwner[];
}

export interface KPoint {
  year: number;
  milli: number;
}

export interface TierMark {
  tier: KardashevTier;
  turn: number;
  year: number;
}

export interface UniverseView {
  detail: ViewDetail;
  galaxies_total: number;
  galaxies_reached: number;
  galaxies_reachable: number;
  captured_milli: number;
  horizon_milli: number;
  k_curve: KPoint[];
  marks: TierMark[];
}

export const PHASES = ["Earth", "Eons"] as const;
export type CosmosPhase = (typeof PHASES)[number];

export interface CosmosView {
  phase: CosmosPhase;
  tier: KardashevTier;
  turn: number;
  turn_years: number;
  year: number;
  kardashev: Kardashev;
  planet?: PlanetView;
  system?: SystemView;
  galaxy?: GalaxyView;
  universe?: UniverseView;
  colonies: Colony[];
  heroes: Hero[];
  events: CosmosEvent[];
}

export const STATIC_KINDS = ["bodies", "stars"] as const;
export type CosmosStaticKind = (typeof STATIC_KINDS)[number];

export const BODY_KINDS = ["Star", "Planet", "Moon", "Belt", "Swarm"] as const;
export type BodyKind = (typeof BODY_KINDS)[number];

export interface Body {
  id: number;
  name: string;
  kind: BodyKind;
  parent: number | null;
  orbit_micro_au: number;
  period_hours: number;
  phase_milli: number;
  radius_km: number;
  gravity_milli: number;
}

export interface BodyTable {
  version: number;
  bodies: Body[];
}

export const HOURS_PER_YEAR = 8766;

export const STAR_RECORD_BYTES = 8;
export const GALAXY_UNIT_LY = 4;
export const STAR_CLASSES = ["O", "B", "A", "F", "G", "K", "M", "Remnant"] as const;
export type StarClass = (typeof STAR_CLASSES)[number];

export const STAR_FLAGS = {
  home: 1,
  habitable: 2,
  core: 4,
  arm: 8,
} as const;

export const CORE_SECTOR_ARM = 255;

export interface StarTable {
  count: number;
  x: Int16Array;
  y: Int16Array;
  starClass: Uint8Array;
  flags: Uint8Array;
  sector: Uint16Array;
}

export const COSMOS_FRAME_MAGIC = "TCCF";
export const COSMOS_FRAME_VERSION = 1;
export const COSMOS_FRAME_HEADER_BYTES = 18;
export const COSMOS_STAR_STATE_BYTES = 4;
export const COSMOS_TAIL_LENGTH_BYTES = 4;

export const STAR_STATE_FLAGS = {
  colony: 1,
  front: 2,
  signal: 4,
  ship: 8,
  capital: 16,
} as const;

export const LAST_HEARD_NEVER = 255;

export const PULSE_KINDS = ["Order", "News", "Knowledge"] as const;
export type PulseKind = (typeof PULSE_KINDS)[number];

export interface Signal {
  star: number;
  born_turn: number;
  speed_milli_c: number;
}

export interface Pulse {
  from: number;
  to: number;
  sent_turn: number;
  arrive_turn: number;
  kind: PulseKind;
}

export interface CosmosFrameTail {
  signals: Signal[];
  pulses: Pulse[];
  events: CosmosEvent[];
}

export interface CosmosFrameView {
  version: number;
  turn: number;
  count: number;
  owner: Uint8Array;
  development: Uint8Array;
  flags: Uint8Array;
  lastHeard: Uint8Array;
  tail: CosmosFrameTail;
}

export const ENDINGS = ["Running", "Plateau", "Collapse", "Stalled", "Horizon", "Fork"] as const;
export type Ending = (typeof ENDINGS)[number];

export interface UniverseParent {
  seed: number;
  slot: number;
  tick: number;
}

export interface AlleleShare {
  locus: Locus;
  allele: string;
  freq_milli: number;
}

export interface HeroSummary {
  name: string;
  deed: string;
  tier: KardashevTier;
  year: number;
}

export interface UniverseSummary {
  seed: number;
  parent?: UniverseParent;
  peak_milli: number;
  tier_turns: TierMark[];
  climber: Climber;
  route: Route | null;
  top_alleles: AlleleShare[];
  heroes: HeroSummary[];
  ending: Ending;
  years: number;
  k_curve: number[];
}

export const SUMMARY_CURVE_POINTS = 32;
export const SUMMARY_HERO_CAP = 5;

export const EONS_SPEEDS = [1, 5, 20, 100] as const;
export type EonsSpeed = (typeof EONS_SPEEDS)[number];
export const DEFAULT_EONS_SPEED: EonsSpeed = 20;

export const TURN_YEARS: Readonly<Record<KardashevTier, number>> = {
  0: 0,
  1: 1,
  2: 1,
  3: 1_000,
  4: 10_000_000,
  5: 10_000_000,
};

export const COSMOS_EXPORTS = [
  "tc_cosmos",
  "tc_cosmos_static",
  "tc_cosmos_frame",
  "tc_cosmos_step",
  "tc_universe_summary",
  "tc_slot_cosmos",
] as const;
export type CosmosExportName = (typeof COSMOS_EXPORTS)[number];

export const RUN_EONS_EXPORT = "tc_run_eons";

export interface EnterEonsCommand {
  type: "EnterEons";
}

export type CosmosMainToWorker =
  | { type: "cosmos" }
  | { type: "cosmosStatic"; kind: CosmosStaticKind }
  | { type: "enterEons" }
  | { type: "eonsSpeed"; turnsPerSecond: EonsSpeed }
  | { type: "universeSummary" };

export type CosmosWorkerToMain =
  | { type: "cosmos"; cosmos: CosmosView; preview: boolean }
  | { type: "cosmosFrame"; frame: CosmosFrameView }
  | { type: "cosmosBodies"; bodies: BodyTable; preview: boolean }
  | { type: "cosmosStars"; stars: StarTable; preview: boolean }
  | { type: "eonsEntered"; turn: number }
  | { type: "universeSummary"; summary: UniverseSummary; preview: boolean };

export interface EonsTournamentRequest {
  type: "eonsTournament";
  runId: number;
  config: Config;
  seeds: number[];
  years: number;
  turns: number;
}

export type EonsLabWorkerToMain =
  | { type: "eonsResult"; runId: number; index: number; total: number; summary: UniverseSummary; preview: boolean }
  | { type: "eonsDone"; runId: number }
  | { type: "eonsError"; runId: number; message: string };

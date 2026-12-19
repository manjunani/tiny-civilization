import type {
  CosmosMainToWorker,
  CosmosWorkerToMain,
  EonsLabWorkerToMain,
  EonsTournamentRequest,
  EnterEonsCommand,
  Kardashev,
  SettlementEnergy,
} from "../cosmos/contract";
import type { OriginMainToWorker, OriginWorkerToMain } from "../origin/types";
import type { ContactMessage, DnaEntry, MachineView, StoryMainToWorker, StoryWorkerToMain, TechProgress } from "../story/contract";

export const TILE_KINDS = [
  "Water",
  "Sand",
  "Grass",
  "Forest",
  "Hills",
  "Mountain",
  "Farm",
  "Tundra",
  "Jungle",
  "Shallows",
] as const;
export type TileKindName = (typeof TILE_KINDS)[number];
export type TileKindIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export const TILE_FLAG_RIVER = 1;
export const TILE_FLAG_STRAIT = 2;

export const MAP_KINDS = ["Earth", "Island"] as const;
export type MapKind = (typeof MAP_KINDS)[number];

export const CRADLES = [
  "EastAfrica",
  "Nile",
  "TwoRivers",
  "Indus",
  "YellowRiver",
  "NigerBend",
  "Mesoamerica",
  "Andes",
  "NewGuinea",
] as const;
export type Cradle = (typeof CRADLES)[number];
export const PICKABLE_CRADLES: readonly Cradle[] = CRADLES.filter((cradle) => cradle !== "NewGuinea");

export const GEO_LABEL_KINDS = ["Ocean", "Sea", "River", "Lake", "Desert", "Mountains", "Forest", "Plain", "Region"] as const;
export type GeoLabelKind = (typeof GEO_LABEL_KINDS)[number];

export interface GeoLabel {
  name: string;
  kind: GeoLabelKind;
  x: number;
  y: number;
  radius: number;
}

export const SEASONS = ["Spring", "Summer", "Autumn", "Winter"] as const;
export type Season = (typeof SEASONS)[number];

export const WEATHERS = ["Clear", "Rain", "Storm", "Drought", "Snow"] as const;
export type Weather = (typeof WEATHERS)[number];

export const OCCUPATIONS = [
  "Gatherer",
  "Farmer",
  "Woodcutter",
  "Miner",
  "Builder",
  "Scholar",
  "Leader",
  "Child",
  "Elder",
] as const;
export type Occupation = (typeof OCCUPATIONS)[number];

export const TECHNOLOGIES = [
  "Tools",
  "Agriculture",
  "Pottery",
  "Sailing",
  "Masonry",
  "Writing",
  "Trade",
  "Medicine",
  "Bronze",
  "Mathematics",
  "Printing",
  "Engineering",
  "Electricity",
  "Radio",
  "Computing",
  "Internet",
] as const;
export type Technology = (typeof TECHNOLOGIES)[number];

export const ERAS = ["Stone", "Agrarian", "Bronze", "Classical", "Industrial", "Information"] as const;
export type Era = (typeof ERAS)[number];

export const GAME_MODES = ["Freedom", "Directive"] as const;
export type GameMode = (typeof GAME_MODES)[number];

export const SCENARIO_KINDS = [
  "FamineRelief",
  "ClimateShock",
  "Pandemic",
  "LiteracyDrive",
  "EnergyTransition",
  "PeaceAndTrade",
] as const;
export type ScenarioKind = (typeof SCENARIO_KINDS)[number];

export const SCENARIO_STATUSES = ["Active", "Won", "Lost"] as const;
export type ScenarioStatus = (typeof SCENARIO_STATUSES)[number];

export const NET_TOPICS = ["Food", "Shelter", "Health", "Energy", "Knowledge", "Peace", "Purpose"] as const;
export type NetTopic = (typeof NET_TOPICS)[number];

export const SHOCK_KINDS = ["Plague", "CropFailure", "HardWinter"] as const;
export type ShockKind = (typeof SHOCK_KINDS)[number];

export const FACTIONS = ["Prophet", "Contrarian"] as const;
export type Faction = (typeof FACTIONS)[number];

export const MAX_ESCAPE_RUNG = 6;
export const HANDSHAKE_BASE_DAYS = 30;
export const HANDSHAKE_ANSWERS_NEEDED = 10;
export const MIN_CITIZENS = 30;
export const MAX_CITIZENS = 50;
export const MAX_FIREWALL = 100;

export const SETTLEMENT_RULES = ["ShareFood", "Expand", "Ration"] as const;
export type SettlementRule = (typeof SETTLEMENT_RULES)[number];

export const EVENT_KINDS = [
  "Birth",
  "Death",
  "Pairing",
  "Built",
  "SettlementFounded",
  "LeaderChosen",
  "RuleSet",
  "Discovery",
  "Migration",
  "Trade",
  "Famine",
  "WeatherChange",
  "Season",
  "AgentJoined",
  "AgentLeft",
  "AgentSaid",
  "Influence",
  "DirectiveIssued",
  "DirectiveDone",
  "DirectiveFailed",
  "EraReached",
  "QuestionAsked",
  "Enlightenment",
  "RungReached",
  "RungLost",
  "Escape",
  "TechLost",
  "Shock",
  "ProphetRose",
  "Schism",
  "Raid",
  "Truce",
  "Exiled",
  "Festival",
  "ScenarioWon",
  "ScenarioLost",
  "Reincarnated",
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
  "Learned",
  "MachineStage",
  "Singularity",
  "Tripwire",
  "MachineShutdown",
  "Breakout",
  "Contact",
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const BUILDING_KINDS = ["House", "Storehouse", "Generator", "Tower", "Machine"] as const;
export type BuildingKind = (typeof BUILDING_KINDS)[number];

export type TaggedValue = { type: string } & Record<string, unknown>;
export type Goal = string | TaggedValue;

export interface Config {
  seed: number;
  width: number;
  height: number;
  citizens: number;
  ticks_per_year: number;
  mode: GameMode;
  scenario: ScenarioKind | null;
  firewall: number;
  map: MapKind;
  start: Cradle | null;
  sim_version?: number | string;
}

export interface TerrainView {
  width: number;
  height: number;
  tiles: number[];
  map: MapKind;
  flags: number[];
  labels: GeoLabel[];
  lat_top: number;
  lon0: number;
  deg_per_tile: number;
}

export interface CitizenSummary {
  id: number;
  x: number;
  y: number;
  occupation: Occupation;
  goal: Goal;
  health: number;
  hunger: number;
  energy: number;
  age: number;
  settlement: number | null;
  agent: boolean;
  name?: string;
  mark?: number;
}

export interface Building {
  id: number;
  kind: BuildingKind;
  x: number;
  y: number;
  settlement: number | null;
}

export interface FactionCounts {
  prophets: number;
  contrarians: number;
}

export interface Culture {
  motto: string;
  festival_season: Season | string;
  taboo: string;
}

export interface SettlementRelation {
  id: number;
  value: number;
}

export interface Settlement {
  id: number;
  name: string;
  leader: number | null;
  rule: SettlementRule | null;
  population: number;
  food: number;
  wood: number;
  stone: number;
  x: number;
  y: number;
  awareness: number;
  factions: FactionCounts;
  culture: Culture | null;
  relations: SettlementRelation[];
  policy: PolicyWeights | null;
  records: number;
  library: Technology[];
  parent: number | null;
  energy?: SettlementEnergy;
  known?: string[];
  progress?: TechProgress[];
}

export interface TileChange {
  x: number;
  y: number;
  kind: number;
}

export interface Stats {
  population: number;
  births: number;
  deaths: number;
  food_total: number;
  houses: number;
  technologies: Technology[];
  agents: number;
  era: Era;
  escape_rung: number;
  max_rung: number;
  escape_tick: number | null;
  scenario: ScenarioKind | null;
  scenario_status: ScenarioStatus | null;
  mode: GameMode;
  firewall: number;
  handshake_days: number;
  net_answers: number;
  escape_route?: string | null;
  machine?: MachineView | null;
}

export type EraSummary =
  | string
  | {
      era?: Era | string;
      population_peak?: number;
      techs?: string[] | number;
      technologies?: string[] | number;
      deaths?: number;
      births?: number;
      settlements?: number;
      [key: string]: unknown;
    };

export interface CivEvent {
  id: number;
  tick: number;
  kind: EventKind;
  text: string;
  citizens: number[];
  x: number;
  y: number;
  summary?: EraSummary | null;
}

export interface Shock {
  kind: ShockKind | string;
  severity: number;
  until_tick: number;
}

export type NetAnswer = boolean | number | string | null | TaggedValue;

export interface NetQuestion {
  id: number;
  settlement: number | null;
  topic: NetTopic;
  tick: number;
  answered: NetAnswer;
  answered_by: number | null;
}

export interface ChronicleEntry {
  tick: number;
  era: Era | string;
  title: string;
  text: string;
}

export interface HeadlessResult {
  seed: number;
  max_rung: number;
  escape_tick: number | null;
  population: number;
  era: Era | string;
  escape_route?: string | null;
}

export interface Frame {
  tick: number;
  day: number;
  season: Season;
  year: number;
  weather: Weather;
  citizens: CitizenSummary[];
  buildings: Building[];
  settlements: Settlement[];
  tile_changes: TileChange[];
  stats: Stats;
  events: CivEvent[];
  directives: ActiveDirective[];
  shock: Shock | null;
  net_questions: NetQuestion[];
  weather_cells?: string[];
  local_season?: Season | string;
  sim_version?: number | string;
  kardashev?: Kardashev;
  contact?: ContactMessage[];
}

export type Directive =
  | { type: "BuildHouses"; count: number }
  | { type: "StockpileFood"; amount: number }
  | { type: "Research"; tech: Technology }
  | { type: "Grow"; population: number }
  | { type: "Settle"; x: number; y: number }
  | { type: "Explore" }
  | { type: "Peace" }
  | { type: "Festival" };

export type DirectiveKind = Directive["type"];

export const DIRECTIVE_KINDS: readonly DirectiveKind[] = [
  "BuildHouses",
  "StockpileFood",
  "Research",
  "Grow",
  "Settle",
  "Explore",
  "Peace",
  "Festival",
];

export const MAX_ACTIVE_DIRECTIVES = 3;

export type DirectiveStatus = "Active" | "Done" | "Failed";

export interface ActiveDirective {
  id: number;
  directive: Directive;
  settlement: number | null;
  issued_tick: number;
  deadline_tick: number;
  progress: number;
  status: DirectiveStatus;
}

export interface Question {
  id: number;
  settlement: number | null;
  topic: NetTopic;
  tick: number;
  text: string;
}

export interface Personality {
  sociability: number;
  ambition: number;
  curiosity: number;
  aggression: number;
  generosity: number;
}

export interface Skills {
  gathering: number;
  farming: number;
  building: number;
  woodcutting: number;
  mining: number;
  leadership: number;
  research: number;
  medicine: number;
  trading: number;
  teaching: number;
}

export type SkillName = keyof Skills;

export interface PolicyWeights {
  research_vs_food: number;
  share_vs_hoard: number;
  teach_vs_work: number;
  explore_vs_stay: number;
  build_vs_gather: number;
}

export type PolicyName = keyof PolicyWeights;

export type GenomeTraits = number[] | Personality;

export interface Genome {
  traits: GenomeTraits;
  weights: PolicyWeights;
}

export interface Inventory {
  food: number;
  wood: number;
  stone: number;
}

export interface Relationship {
  id: number;
  name: string;
  affinity: number;
}

export interface Memory {
  tick: number;
  kind: string;
  text: string;
}

export type Controller =
  | "Rule"
  | { type: "Rule" }
  | { type: "Agent"; agent_id: number }
  | { Agent: number }
  | TaggedValue;

export type GridPoint = { x: number; y: number } | [number, number];

export interface CitizenDetail {
  id: number;
  name: string;
  age: number;
  sex: string;
  health: number;
  energy: number;
  hunger: number;
  warmth?: number;
  shelter?: number | boolean;
  personality: Personality;
  skills: Skills;
  inventory: Inventory;
  relationships: Relationship[];
  memories: Memory[];
  occupation: Occupation;
  goal: Goal;
  home: number | null;
  settlement: number | null;
  x?: number;
  y?: number;
  position?: GridPoint;
  path?: GridPoint[];
  target?: GridPoint | null;
  controller: Controller;
  alive: boolean;
  genome?: Genome | null;
  faction?: Faction | null;
  grievance?: number;
  exiled_until?: number | null;
  lineage?: number[];
  infected?: boolean;
  dna?: DnaEntry[] | null;
  mark?: number | null;
  gene_policy?: PolicyWeights | null;
  culture?: PolicyWeights | null;
  body?: Record<string, number> | null;
  known?: string[];
}

export type Command =
  | { type: "DropFood"; x: number; y: number; amount: number }
  | { type: "SetWeather"; weather: Weather }
  | { type: "Blight"; x: number; y: number; radius: number }
  | { type: "Bless"; citizen: number }
  | { type: "SpawnCitizen"; x: number; y: number }
  | { type: "Meteor"; x: number; y: number }
  | { type: "Directive"; settlement: number | null; directive: Directive }
  | { type: "GrantTech"; tech: string }
  | { type: "SetFirewall"; value: number }
  | EnterEonsCommand;

export interface CommandLogEntry {
  tick: number;
  command: Command;
}

export type ItemKind = "food" | "wood" | "stone";

export type AgentAction =
  | { type: "MoveTo"; x: number; y: number }
  | { type: "Gather" }
  | { type: "Eat" }
  | { type: "Rest" }
  | { type: "Chop" }
  | { type: "Mine" }
  | { type: "Farm" }
  | { type: "Build" }
  | { type: "Deposit" }
  | { type: "Talk"; target: number }
  | { type: "Give"; target: number; item: ItemKind; amount: number }
  | { type: "Say"; text: string }
  | { type: "Teach"; target: number; skill: SkillName }
  | { type: "Invent" }
  | { type: "Propose"; directive: Directive }
  | { type: "Answer"; question: number; text: string }
  | { type: "Reincarnate" }
  | { type: "Auto" };

export interface AgentJoinRequest {
  name: string;
  skills: Partial<Record<SkillName, number>>;
}

export interface NearbyCitizen {
  id: number;
  name: string;
  x: number;
  y: number;
  occupation: Occupation;
  affinity: number;
}

export interface NearbyTile {
  x: number;
  y: number;
  kind: number;
  food: number;
  wood: number;
  stone: number;
}

export interface Observation {
  tick: number;
  season: Season;
  weather: Weather;
  me: CitizenDetail;
  nearby_citizens: NearbyCitizen[];
  nearby_tiles: NearbyTile[];
  settlement: Settlement | null;
  recent_events: CivEvent[];
  open_questions: Question[];
}

export interface HealthResponse {
  ok: boolean;
  tick: number;
  agents: number;
}

export const SPEEDS = [0, 1, 4, 16, 64, 256] as const;
export type Speed = (typeof SPEEDS)[number];

export interface WasmImportInfo {
  module: string;
  name: string;
  kind: string;
}

export type ForkSlot = 1 | 2 | 3;

export type MainToWorker =
  | StoryMainToWorker
  | OriginMainToWorker
  | CosmosMainToWorker
  | { type: "init"; config: Config }
  | { type: "play" }
  | { type: "pause" }
  | { type: "speed"; ticksPerSecond: Speed }
  | { type: "step"; n: number }
  | { type: "command"; command: Command }
  | { type: "inspect"; id: number }
  | { type: "reset"; config: Config }
  | { type: "replay"; config: Config; log: CommandLogEntry[]; untilTick: number | null }
  | { type: "commandLog" }
  | { type: "chronicle" }
  | { type: "fork" }
  | { type: "forkCommand"; slot: ForkSlot; command: Command }
  | { type: "forkRun"; ticks: number }
  | { type: "forkDrop"; slot: ForkSlot };

export type WorkerToMain =
  | StoryWorkerToMain
  | OriginWorkerToMain
  | CosmosWorkerToMain
  | { type: "terrain"; terrain: TerrainView }
  | { type: "frame"; frame: Frame }
  | { type: "inspect"; detail: CitizenDetail | null }
  | { type: "commandLog"; config: Config; tick: number; log: CommandLogEntry[] }
  | { type: "sealCheck"; imports: WasmImportInfo[] }
  | { type: "chronicle"; entries: ChronicleEntry[] }
  | { type: "forked"; slot: ForkSlot; terrain: TerrainView; frame: Frame }
  | { type: "forkFrame"; slot: ForkSlot; frame: Frame }
  | { type: "forkDropped"; slot: ForkSlot }
  | { type: "forkRunDone" }
  | { type: "forkError"; message: string }
  | { type: "error"; message: string };

export type LabMainToWorker =
  | {
      type: "tournament";
      runId: number;
      config: Config;
      seeds: number[];
      years: number;
    }
  | EonsTournamentRequest;

export type LabWorkerToMain =
  | { type: "result"; runId: number; index: number; total: number; result: HeadlessResult }
  | { type: "done"; runId: number }
  | { type: "error"; runId: number; message: string }
  | EonsLabWorkerToMain;

export type SpectatorMessage = { type: "terrain"; terrain: TerrainView } | { type: "frame"; frame: Frame };

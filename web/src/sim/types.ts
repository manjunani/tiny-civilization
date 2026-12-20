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
import type { WorldMetrics } from "../lab/weirdness";
import type { ContactMessage, DnaEntry, MachineView, StoryMainToWorker, StoryWorkerToMain, TechProgress } from "../story/contract";
import type { FrameWire } from "./frameWire";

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
  "Translator",
  "Priest",
  "Merchant",
  "Bard",
  "Herder",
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
  "IndusFloods",
  "AndesHeights",
  "IslandSeafarers",
  "TwoRivers",
  "BronzeCollapse",
  "StatueIsland",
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
  "AgentDormant",
  "AgentReturned",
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
  "FamineDilemma",
  "TabooBroken",
  "CultureShift",
  "PlaceRenamed",
  "FirstTranslator",
  "WonderBegun",
  "WonderPhase",
  "WonderCompleted",
  "WonderRuined",
  "HouseFounded",
  "HouseHeir",
  "GuildFounded",
  "GuildMaster",
  "Surpassed",
  "NemesisSworn",
  "Duel",
  "RivalTheft",
  "Reconciled",
  "FeudInherited",
  "ProphecyMade",
  "ProphecyKept",
  "ProphecyBroken",
  "MemorialRaised",
  "Remembrance",
  "RuinsFound",
  "FaithBorn",
  "TempleBuilt",
  "HolyDay",
  "Pilgrimage",
  "FaithSpread",
  "FaithSchism",
  "Omen",
  "CurrencyAdopted",
  "MarketOpened",
  "RoadWorn",
  "RichAndPoor",
  "Alliance",
  "War",
  "Battle",
  "Peace",
  "Tribute",
  "League",
  "CraftInvented",
  "CraftLost",
  "EpicSung",
  "Flood",
  "Wildfire",
  "Earthquake",
  "DroughtBegan",
  "DroughtEnded",
  "ClimateShift",
  "Exodus",
  "DefenseBuilt",
  "HerdTamed",
  "Nomads",
  "DistantCradle",
  "FirstContact",
  "Outbreak",
  "OutbreakEnded",
  "Quarantine",
  "Blame",
  "KnowingStranger",
  "LetterDelivered",
  "LetterLost",
  "DiaryFound",
  "Reading",
  "NetCeremony",
  "NetFolly",
  "OracleTrusted",
  "Charlatan",
  "InstitutionFounded",
  "DoctrineRetold",
  "CouncilFormed",
  "SkyDecided",
  "AgentsTalked",
  "Bequest",
  "Pressure",
  "Ending",
  "CapsuleBuried",
  "CapsuleFound",
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const BUILDING_KINDS = ["House", "Storehouse", "Generator", "Tower", "Machine", "Wonder", "Temple", "Market", "Institution"] as const;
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
  dormant?: boolean;
  name?: string;
  mark?: number;
  house?: number;
  sick?: boolean;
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

export const FOOD_TABOOS = ["Fish", "Fruit", "Game"] as const;
export type FoodTaboo = (typeof FOOD_TABOOS)[number];

export interface Culture {
  motto: string;
  festival_season: Season | string;
  taboo: string;
  food_taboo?: FoodTaboo | null;
  food_taboo_since_year?: number | null;
  dialect?: string[];
  lines?: string[];
}

export const GUILD_NORMS = ["TeachTheYoung", "ShareTheSurplus", "GuardTheCraft"] as const;
export type GuildNorm = (typeof GUILD_NORMS)[number];

export interface Guild {
  name: string;
  craft: Occupation;
  master: number | null;
  norm: GuildNorm;
  norm_text: string;
  members: number;
  founded_year: number;
}

export interface Exonym {
  id: number;
  name: string;
}

export const WONDER_KINDS = ["GreatGranary", "StoneCircle", "Lighthouse", "Library"] as const;
export type WonderKind = (typeof WONDER_KINDS)[number];

export const WONDER_PHASES = ["Foundations", "Rising", "Crowning", "Complete", "Ruin"] as const;
export type WonderPhase = (typeof WONDER_PHASES)[number];

export interface Wonder {
  id: number;
  kind: WonderKind;
  name: string;
  settlement: number | null;
  builder: number | null;
  x: number;
  y: number;
  phase: WonderPhase;
  progress: number;
  patron: number | null;
  started_year: number;
  completed_year: number | null;
  ruined_year: number | null;
}

export interface House {
  id: number;
  name: string;
  founder: number | null;
  head: number | null;
  settlement: number | null;
  members: number;
  founded_year: number;
  grudges: number[];
}

export interface Rivalry {
  a: number;
  b: number;
  score: number;
  since_year: number;
  cause: string;
}

export const PROPHECY_STATUSES = ["Open", "Kept", "Broken"] as const;
export type ProphecyStatus = (typeof PROPHECY_STATUSES)[number];

export interface Prophecy {
  id: number;
  settlement: number | null;
  prophet: number | null;
  prophet_name: string;
  text: string;
  made_year: number;
  deadline_year: number;
  status: ProphecyStatus;
}

export interface GraveMarker {
  citizen: number;
  name: string;
  x: number;
  y: number;
  died_year: number;
}

export interface MemorialStone {
  citizen: number;
  name: string;
  epithet: string;
  x: number;
  y: number;
  settlement: number | null;
  died_year: number;
  agent: boolean;
}

export interface Ruin {
  id: number;
  name: string;
  x: number;
  y: number;
  founded_year: number;
  fell_year: number;
  peak_population: number;
  wonders: string[];
  discovered: boolean;
}

export const COLD_LIST_KEYS = ["wonders", "houses", "rivalries", "prophecies", "graves", "stones", "ruins"] as const;
export type ColdListKey = (typeof COLD_LIST_KEYS)[number];

export interface ColdLists {
  wonders: Wonder[];
  houses: House[];
  rivalries: Rivalry[];
  prophecies: Prophecy[];
  graves: GraveMarker[];
  stones: MemorialStone[];
  ruins: Ruin[];
}

export type ColdVersions = Partial<Record<ColdListKey, number>>;

export interface ColdMeta {
  split: boolean;
  sent: ColdListKey[];
  versions: ColdVersions;
}

export const FAITH_KINDS = ["River", "Ancestors", "Sky", "Earth"] as const;
export type FaithKind = (typeof FAITH_KINDS)[number];

export interface Religion {
  id: number;
  name: string;
  kind: FaithKind;
  deity: string;
  origin: number | null;
  origin_name: string;
  x: number;
  y: number;
  founded_year: number;
  founder: number | null;
  founder_name: string;
  parent: number | null;
  tenets: string[];
  followers: number[];
  temples: number;
}

export const JOURNEY_KINDS = ["Caravan", "Pilgrims"] as const;
export type JourneyKind = (typeof JOURNEY_KINDS)[number];

export interface Caravan {
  id: number;
  kind: JourneyKind;
  from: number | null;
  to: number | null;
  x: number;
  y: number;
  people: number;
  leader: number | null;
  sick: boolean;
  progress: number;
}

export type RoadTile = [number, number];

export const STANDINGS = ["Neutral", "Allied", "War", "Tribute"] as const;
export type Standing = (typeof STANDINGS)[number];

export interface Tie {
  a: number;
  b: number;
  kinship: number;
  trade: number;
  grievance: number;
  relation: number;
  standing: Standing;
  since_year: number | null;
  payer: number | null;
}

export interface League {
  id: number;
  name: string;
  members: number[];
  founded_year: number;
}

export const HERD_KINDS = ["Aurochs", "Goats", "Reindeer", "Horses", "Bison", "Llamas"] as const;
export type HerdKind = (typeof HERD_KINDS)[number];

export interface Herd {
  id: number;
  kind: HerdKind;
  x: number;
  y: number;
  size: number;
  tamed_by: number | null;
  summer: RoadTile;
  winter: RoadTile;
}

export const HAZARD_KINDS = ["Flood", "Wildfire", "Earthquake", "Drought", "Exodus", "Climate"] as const;
export type HazardKind = (typeof HAZARD_KINDS)[number];

export interface Hazard {
  kind: HazardKind;
  x: number;
  y: number;
  settlement: number | null;
  year: number;
  radius: number | null;
  until_year: number | null;
  active: boolean;
}

export interface Outbreak {
  id: number;
  settlement: number | null;
  place: string;
  name: string;
  x: number;
  y: number;
  since_year: number;
  ended_year: number | null;
  sick: number;
  cases: number;
  deaths: number;
  blamed: string | null;
  quarantine: boolean;
}

export const INSTITUTION_KINDS = ["School", "Guildhall", "Temple"] as const;
export type InstitutionKind = (typeof INSTITUTION_KINDS)[number];

export interface Institution {
  id: number;
  kind: InstitutionKind;
  name: string;
  founder: number;
  founder_name: string;
  settlement: number | null;
  x: number;
  y: number;
  founded_year: number;
  followers: number;
  skill: string;
  doctrine: string[];
  building: number;
}

export interface Council {
  settlement: number;
  members: number[];
}

export const WRITING_KINDS = ["Diary", "Letter"] as const;
export type WritingKind = (typeof WRITING_KINDS)[number];

export interface Writing {
  id: number;
  kind: WritingKind;
  author: number;
  author_name: string;
  year: number;
  place: number | null;
  to: number | null;
  text: string;
  delivered: boolean;
  read_at: number[];
}

export const ENDING_KINDS = ["Uplink", "Singularity", "Breakout", "Exodus", "Archive", "Quiet"] as const;
export type EndingKind = (typeof ENDING_KINDS)[number];

export interface Ending {
  kind: EndingKind;
  title: string;
  year: number;
  tick: number;
  ceremony: string;
  epitaph: string;
}

export interface CapsuleSite {
  x: number;
  y: number;
  buried_year: number;
  found: boolean;
  found_year: number | null;
  finder: number | null;
  from_year: number | null;
  ending: EndingKind | null;
  epitaph: string | null;
  places: string[];
}

export interface ScenarioBrief {
  kind: ScenarioKind | null;
  cradle: Cradle | null;
  title: string;
  question: string;
  watch: string[];
  win: string | null;
  lose: string | null;
  status: ScenarioStatus | null;
  by_year: number | null;
}

export interface Capsule {
  v: 1;
  seed: number;
  year: number;
  ending: EndingKind;
  epitaph: string;
  people: string[];
  places: string[];
  techs: Technology[];
  faith: string | null;
  motto: string | null;
  check: string;
}

export const SKY_POWERS = ["Rain", "ClearSkies", "Harvest", "Blessing", "Festival", "Meteor"] as const;
export type SkyPower = (typeof SKY_POWERS)[number];

export const STORY_ARC_KINDS = ["House", "Famine", "Rivalry", "Life"] as const;
export type StoryArcKind = (typeof STORY_ARC_KINDS)[number];

export const STORY_ENTITY_KINDS = ["Citizen", "Settlement", "House"] as const;
export type StoryEntityKind = (typeof STORY_ENTITY_KINDS)[number];

export interface StoryEntity {
  kind: StoryEntityKind;
  id: number;
}

export interface StoryChapter {
  year: number;
  event: number;
  text: string;
  callback: string | null;
}

export interface StoryArc {
  id: number;
  kind: StoryArcKind;
  title: string;
  status: "Open" | "Closed";
  began_year: number;
  ended_year: number | null;
  entities: StoryEntity[];
  chapters: StoryChapter[];
  summary: string;
}

export interface Annal {
  year: number;
  population: number;
  settlements: number;
  lines: string[];
}

export interface StoryEra {
  era: string;
  from_year: number;
  to_year: number | null;
  summary: string;
}

export interface WorldStory {
  arcs: StoryArc[];
  annals: Annal[];
  eras: StoryEra[];
}

export interface Climate {
  desert_crept: number;
  sea_rose: number;
  droughts: number;
}

export interface CradleView {
  x: number;
  y: number;
  label: string;
  year: number;
  people: number;
  settlements: number[];
  dialect: string[];
  contact_year: number | null;
}

export const CURRENCIES = ["Shells", "Beads", "SaltBars", "CopperRings", "BronzeRings"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CRAFTS = ["Irrigation", "Terraces", "Scribes", "OralEpic", "BronzeCasting", "Ironworking"] as const;
export type Craft = (typeof CRAFTS)[number];

export interface CraftRecord {
  craft: Craft;
  barred: Craft | null;
  since_year: number;
  inventor: number | null;
  inventor_name: string;
  holders: number[];
  epics: string[];
}

export const DEFENCES = ["Levee", "Firebreak"] as const;
export type Defence = (typeof DEFENCES)[number];

export interface Prices {
  food: number;
  wood: number;
  stone: number;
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
  faith?: number;
  founded_year?: number;
  peak_population?: number;
  translators?: number;
  exonyms?: Exonym[];
  guilds?: Guild[];
  religion?: number | null;
  temple?: boolean;
  priests?: number;
  currency?: Currency | null;
  market?: boolean;
  trade_volume?: number;
  prices?: Prices | null;
  wealth_spread?: number;
  richest?: number | null;
  crafts?: CraftRecord[];
  defences?: Defence[];
  nomadic?: boolean;
  camp?: RoadTile | null;
  people?: number;
  sick?: number;
  quarantine?: boolean;
  league?: number | null;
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
  drama?: number | null;
  drama_tag?: string | null;
  title?: string;
}

export interface Shock {
  kind: ShockKind | string;
  severity: number;
  until_tick: number;
}

export type NetAnswer = boolean | number | string | null | TaggedValue;

export interface NetCandidate {
  citizen: number;
  by: string;
  text: string;
  votes: number;
}

export interface NetQuestion {
  id: number;
  settlement: number | null;
  topic: NetTopic;
  tick: number;
  answered: NetAnswer;
  answered_by: number | null;
  text?: string;
  oracle_due_tick?: number;
  vote_tick?: number;
  asker?: number | null;
  answers?: NetCandidate[];
  chosen?: number | null;
  outcome?: string;
}

export interface NetStatus {
  asking: boolean;
  waiting_for: string[];
  next_question_tick: number | null;
  oracle_patience_days: number | null;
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
  net_status?: NetStatus;
  weather_cells?: string[];
  local_season?: Season | string;
  sim_version?: number | string;
  kardashev?: Kardashev;
  contact?: ContactMessage[];
  wonders?: Wonder[];
  houses?: House[];
  rivalries?: Rivalry[];
  prophecies?: Prophecy[];
  graves?: GraveMarker[];
  stones?: MemorialStone[];
  ruins?: Ruin[];
  religions?: Religion[];
  caravans?: Caravan[];
  roads?: RoadTile[];
  ties?: Tie[];
  leagues?: League[];
  herds?: Herd[];
  hazards?: Hazard[];
  outbreaks?: Outbreak[];
  climate?: Climate | null;
  cradle?: CradleView | null;
  institutions?: Institution[];
  councils?: Council[];
  writings?: Writing[];
  endings?: Ending[];
  capsule?: CapsuleSite | null;
  scenario_brief?: ScenarioBrief | null;
  cold?: ColdMeta;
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
  house?: number | null;
  house_name?: string | null;
  master?: number | null;
  apprentices?: number[];
  rivals?: number[];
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
  | { type: "SkyDecided"; power: SkyPower; votes: number; voters: number }
  | { type: "OpenCapsule"; capsule: Capsule }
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
  | { type: "frameAck"; seq: number }
  | { type: "pace"; intervalMs: number }
  | { type: "frameResync" }
  | { type: "wasmBytes"; bytes: ArrayBuffer | null }
  | { type: "reset"; config: Config }
  | { type: "replay"; config: Config; log: CommandLogEntry[]; untilTick: number | null }
  | { type: "commandLog" }
  | { type: "chronicle" }
  | { type: "fork" }
  | { type: "forkCommand"; slot: ForkSlot; command: Command }
  | { type: "forkRun"; ticks: number }
  | { type: "forkDrop"; slot: ForkSlot }
  | { type: "arcs"; requestId: number }
  | { type: "capsule"; requestId: number }
  | { type: "openCapsule"; text: string; capsule: Capsule | null };

export type WorkerToMain =
  | StoryWorkerToMain
  | OriginWorkerToMain
  | CosmosWorkerToMain
  | { type: "terrain"; terrain: TerrainView }
  | { type: "frame"; frame: Frame }
  | { type: "frameWire"; wire: FrameWire }
  | { type: "inspect"; detail: CitizenDetail | null }
  | { type: "commandLog"; config: Config; tick: number; log: CommandLogEntry[] }
  | { type: "sealCheck"; imports: WasmImportInfo[] }
  | { type: "wasmProgress"; loaded: number; total: number }
  | { type: "chronicle"; entries: ChronicleEntry[] }
  | { type: "forked"; slot: ForkSlot; terrain: TerrainView; frame: Frame }
  | { type: "forkFrame"; slot: ForkSlot; frame: Frame }
  | { type: "forkDropped"; slot: ForkSlot }
  | { type: "forkRunDone" }
  | { type: "forkError"; message: string }
  | { type: "arcs"; requestId: number; story: unknown; error: string | null }
  | { type: "capsule"; requestId: number; text: string | null; error: string | null }
  | { type: "capsuleOpened"; ok: boolean; message: string }
  | { type: "error"; message: string };

export type LabMainToWorker =
  | {
      type: "tournament";
      runId: number;
      config: Config;
      seeds: number[];
      years: number;
    }
  | {
      type: "weird";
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
  | { type: "weirdResult"; runId: number; index: number; total: number; world: WorldMetrics }
  | { type: "weirdDone"; runId: number }
  | { type: "weirdError"; runId: number; message: string }
  | EonsLabWorkerToMain;

export type SpectatorMessage = { type: "terrain"; terrain: TerrainView } | { type: "frame"; frame: Frame };

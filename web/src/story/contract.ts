export const TRACE_CHOICES = [
  "Eat",
  "WithdrawFood",
  "Forage",
  "Rest",
  "Shelter",
  "Work",
  "Deposit",
  "Socialise",
  "Research",
  "Explore",
  "Wander",
  "Migrate",
] as const;
export type KnownTraceChoice = (typeof TRACE_CHOICES)[number];

export const TRACE_REASONS = ["NeedInterrupt", "Committed", "Rescore", "Fallback", "Agent", "Directive"] as const;
export type KnownTraceReason = (typeof TRACE_REASONS)[number];

export const TRACE_LIMIT_DEFAULT = 100;
export const TRACE_LIMIT_MAX = 500;
export const MAX_PINNED = 8;

export const STAT_BUCKETS = ["Day", "Season", "Year"] as const;
export type StatBucket = (typeof STAT_BUCKETS)[number];

export interface TraceQuery {
  citizen?: number;
  settlement?: number;
  choice?: string;
  reason?: string;
  from?: number;
  to?: number;
  switches_only?: boolean;
  offset?: number;
  limit?: number;
  oldest_first?: boolean;
}

export interface TraceOption {
  choice: string;
  score: number;
}

export interface TraceFlags {
  hunger_alarm: boolean;
  tired_alarm: boolean;
  cold_alarm: boolean;
  night: boolean;
  adult: boolean;
  carrying_food: boolean;
  switch: boolean;
  flip_flop: boolean;
}

export interface TraceRecord {
  tick: number;
  citizen: number;
  name: string | null;
  settlement: number | null;
  choice: string;
  reason: string;
  goal: string | null;
  options: TraceOption[];
  hunger: number;
  energy: number;
  warmth: number;
  flags: TraceFlags;
  target: { x: number; y: number } | null;
}

export interface TraceQueryResult {
  total: number;
  offset: number;
  limit: number;
  records: TraceRecord[];
}

export interface TraceStatsQuery {
  settlement?: number;
  from?: number;
  to?: number;
  bucket?: StatBucket;
}

export interface TraceWindow {
  start_tick: number;
  end_tick: number;
  decisions: number;
  choice_share: Record<string, number>;
  reason_mix: Record<string, number>;
  plan_length_hours: number | null;
  switch_rate: number;
  flip_flop_rate: number;
}

export interface TraceStats {
  bucket_days: number;
  pinned: number[];
  total: TraceWindow;
  windows: TraceWindow[];
}

export const LOCUS_GROUPS = ["personality", "policy", "body", "marker"] as const;
export type LocusGroup = (typeof LOCUS_GROUPS)[number];

export interface AlleleView {
  index: number;
  name: string;
  effect: number;
  rank: number;
  founder_share: number;
  rare_recessive: boolean;
}

export interface LocusView {
  locus: string;
  group: LocusGroup;
  acts_on: string;
  alleles: AlleleView[];
}

export type AllelePair = [number, number];

export interface DnaEntry {
  locus: string;
  alleles: [string, string];
  pair: AllelePair;
  expressed: string;
  value: number;
}

export interface CarrierQuery {
  locus: string;
  allele: string;
}

export interface GenealogyQuery {
  citizen: number;
  up?: number;
  down?: number;
  carrier?: CarrierQuery;
}

export interface GenealogyPerson {
  id: number;
  name: string;
  sex: string;
  born: number;
  died: number | null;
  alive: boolean;
  parents: number[];
  settlement: number | null;
  generation: number;
  dna: AllelePair[];
  mark: number | null;
  carrier: boolean | null;
}

export interface GenealogyView {
  root: number;
  loci: LocusView[];
  people: GenealogyPerson[];
}

export interface AlleleQuery {
  settlement?: number;
  from_year?: number;
}

export interface AlleleYear {
  year: number;
  settlement: number | null;
  population: number;
  frequencies: number[][];
}

export interface AlleleHistory {
  loci: LocusView[];
  years: AlleleYear[];
}

export interface GeneOverlayEntry {
  id: number;
  allele: number;
  pair: AllelePair;
  value: number;
}

export interface ContactReply {
  agent_id: number;
  name: string;
  tick: number;
  text: string;
}

export interface ContactMessage {
  id: number;
  tick: number;
  day: number;
  route: string | null;
  settlement: number | null;
  from: string;
  text: string;
  first_page: string | null;
  replies: ContactReply[];
}

export const MACHINE_STAGES = ["Tool", "Assistant", "SelfImproving"] as const;

export interface MachineView {
  settlement: number | null;
  stage: string;
  capability: number;
  alignment: number;
  aligned: boolean;
  grievance: number;
  singularity_tick: number | null;
  departed_tick: number | null;
  born_tick: number | null;
}

export interface TechProgress {
  tech: string;
  fraction: number;
  leader: number | null;
}

export interface PinOutcome {
  ok: boolean;
  message: string | null;
}

export type StoryRequest =
  | { kind: "trace"; query: TraceQuery }
  | { kind: "stats"; query: TraceStatsQuery }
  | { kind: "genealogy"; query: GenealogyQuery }
  | { kind: "alleles"; query: AlleleQuery }
  | { kind: "dnaTable" }
  | { kind: "geneOverlay"; locus: string }
  | { kind: "pin"; citizen: number }
  | { kind: "unpin"; citizen: number };

export type StoryResult =
  | { kind: "trace"; value: TraceQueryResult }
  | { kind: "stats"; value: TraceStats }
  | { kind: "genealogy"; value: GenealogyView | null }
  | { kind: "alleles"; value: AlleleHistory }
  | { kind: "dnaTable"; value: LocusView[] }
  | { kind: "geneOverlay"; value: GeneOverlayEntry[] | null }
  | { kind: "pin"; value: PinOutcome }
  | { kind: "unpin"; value: PinOutcome };

export type StoryResultOf<K extends StoryRequest["kind"]> = Extract<StoryResult, { kind: K }>["value"];

export interface StoryMainToWorker {
  type: "story";
  requestId: number;
  request: StoryRequest;
}

export interface StoryWorkerToMain {
  type: "story";
  requestId: number;
  preview: boolean;
  result: StoryResult | null;
  error: string | null;
}

export const STORY_EXPORTS = [
  "tc_trace_pin",
  "tc_trace_unpin",
  "tc_trace_query",
  "tc_trace_stats",
  "tc_genealogy",
  "tc_alleles",
  "tc_gene_overlay",
  "tc_dna_table",
] as const;
export type StoryExportName = (typeof STORY_EXPORTS)[number];

export const STORY_EVENT_KINDS = [
  "Learned",
  "MachineStage",
  "Singularity",
  "Tripwire",
  "MachineShutdown",
  "Breakout",
  "Contact",
] as const;
export type StoryEventKind = (typeof STORY_EVENT_KINDS)[number];

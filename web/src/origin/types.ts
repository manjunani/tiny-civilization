import type { TerrainView } from "../sim/types";

export const ORIGIN_TILES_X = 256;
export const ORIGIN_TILES_Y = 96;
export const ORIGIN_SEASON_TICKS = 600;
export const ORIGIN_SUB = 4;
export const ORIGIN_LATTICE_X = ORIGIN_TILES_X * ORIGIN_SUB;
export const ORIGIN_LATTICE_Y = ORIGIN_TILES_Y * ORIGIN_SUB;
export const ORIGIN_DEFAULT_MAX_ORGANISMS = 6000;
export const ORIGIN_MIN_ORGANISMS_CAP = 500;
export const ORIGIN_DEFAULT_MUTATION_RATE = 0.06;
export const BODY_BLOCK_BYTES = 16;

export const FIELD_KINDS = ["light", "chemistry", "detritus"] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

export const ORGANISM_FLAGS = {
  photosynthesiser: 1,
  predator: 2,
  land: 4,
  bonded: 8,
  signalling: 16,
  mating: 32,
} as const;
export type OrganismFlagName = keyof typeof ORGANISM_FLAGS;

export interface OriginConfig {
  seed: number;
  max_organisms?: number;
  mutation_rate?: number;
  start?: "Ocean";
}

export interface OriginSettings {
  maxOrganisms: number;
  mutationRate: number;
}

export const DEFAULT_ORIGIN_SETTINGS: OriginSettings = {
  maxOrganisms: ORIGIN_DEFAULT_MAX_ORGANISMS,
  mutationRate: ORIGIN_DEFAULT_MUTATION_RATE,
};

export interface OriginStats {
  organisms: number;
  species_alive: number;
  species_total: number;
  colonies: number;
  biomass: number;
  detritus: number;
  max_generation: number;
}

export interface OriginEvent {
  tick: number;
  kind: string;
  text: string;
  species: number | null;
}

export interface OriginMilestone {
  kind: string;
  tick: number;
  species: number | null;
  speciesName: string | null;
  text: string;
}

export interface OriginTail {
  stats: OriginStats;
  events: OriginEvent[];
  milestones: OriginMilestone[];
  fieldsDirty: boolean;
}

export interface OrganismColumns {
  x: Uint16Array;
  y: Uint16Array;
  species: Uint16Array;
  colony: Uint16Array;
  size: Uint8Array;
  hue: Uint8Array;
  flags: Uint8Array;
  energy: Uint8Array;
}

export interface DecodedOriginFrame extends OrganismColumns {
  version: number;
  tick: number;
  count: number;
  speciesAlive: number;
  tail: OriginTail;
}

export interface TileSummary {
  width: number;
  height: number;
  density: Uint8Array;
  dominantHue: Uint8Array;
  dominantSpecies: Uint16Array;
}

export interface SpeciesCounts {
  species: Uint16Array;
  count: Uint32Array;
}

export interface OriginFrameView extends DecodedOriginFrame {
  tiles: TileSummary;
  counts: SpeciesCounts;
}

export interface BodyTrait {
  key: string;
  label: string;
  value: number;
}

export interface OriginRule {
  text: string;
  firedCount: number;
  isNew: boolean;
}

export interface OrganismDetail {
  id: number;
  species: number;
  speciesName: string | null;
  generation: number;
  energy: number;
  age: number;
  body: BodyTrait[];
  rules: OriginRule[];
  parentSpecies: number | null;
  colonyMembers: number[];
  x: number | null;
  y: number | null;
}

export interface SpeciesNode {
  id: number;
  parent: number | null;
  born: number;
  extinct: number | null;
  peak: number;
  name: string;
  epithet: string | null;
  body: Uint8Array | null;
  rules: string[] | null;
  population: number | null;
}

export interface OriginTree {
  nodes: SpeciesNode[];
}

export interface FieldGrid {
  kind: FieldKind;
  width: number;
  height: number;
  data: Uint8Array;
}

export type OriginMainToWorker =
  | { type: "originInit"; config: OriginConfig }
  | { type: "originSpeed"; ticksPerSecond: number }
  | { type: "originInspect"; requestId: number; x: number; y: number }
  | { type: "originFields"; kind: FieldKind | null }
  | { type: "originTree" };

export type OriginWorkerToMain =
  | { type: "originReady"; terrain: TerrainView; preview: boolean }
  | { type: "originFrame"; frame: OriginFrameView }
  | { type: "originInspect"; requestId: number; detail: OrganismDetail | null }
  | { type: "originTree"; tree: OriginTree }
  | { type: "originField"; field: FieldGrid };

import { EMPTY_SPECIES_HISTORY, mergeOriginEvents, nextSpeciesHistory, type SpeciesHistory } from "./history";
import { mergeMilestones, milestoneKey } from "./milestones";
import {
  DEFAULT_ORIGIN_SETTINGS,
  type FieldGrid,
  type FieldKind,
  type OrganismDetail,
  type OriginEvent,
  type OriginFrameView,
  type OriginMilestone,
  type OriginSettings,
  type OriginTree,
} from "./types";

export const ORIGIN_SPEEDS = [
  { speed: 1, name: "Live", hint: "1 tick a second: watch single cells" },
  { speed: 16, name: "Days", hint: "16 ticks a second" },
  { speed: 64, name: "Years", hint: "64 ticks a second" },
  { speed: 256, name: "Ages", hint: "256 ticks a second: generations pass" },
  { speed: 2000, name: "Epochs", hint: "About 2,000 ticks a second, 10 frames a second: lineages split" },
] as const;

export const DEFAULT_ORIGIN_SPEED = 256;

export function originSpeedForKey(key: string): number | null {
  const index = Number.parseInt(key, 10);
  if (!Number.isInteger(index) || String(index) !== key) return null;
  return ORIGIN_SPEEDS[index - 1]?.speed ?? null;
}

export type OriginDrawer = "organism" | "species" | null;
export type OriginPanel = "tree" | "fields" | "log" | "legend" | "box" | null;

export interface OriginSelection {
  x: number;
  y: number;
  nonce: number;
}

export interface MilestoneFlash {
  key: string;
  nonce: number;
}

export interface OriginState {
  active: boolean;
  preview: boolean;
  settings: OriginSettings;
  frame: OriginFrameView | null;
  milestones: OriginMilestone[];
  milestoneFlash: MilestoneFlash | null;
  events: OriginEvent[];
  tree: OriginTree | null;
  history: SpeciesHistory;
  selection: OriginSelection | null;
  trackedId: number | null;
  detail: OrganismDetail | null;
  lostTrack: boolean;
  drawer: OriginDrawer;
  speciesFocus: number | null;
  fieldKind: FieldKind | null;
  field: FieldGrid | null;
  panel: OriginPanel;
  speed: number;
}

export function idleOrigin(settings: OriginSettings = DEFAULT_ORIGIN_SETTINGS, speed: number = DEFAULT_ORIGIN_SPEED): OriginState {
  return {
    active: false,
    preview: false,
    settings,
    frame: null,
    milestones: [],
    milestoneFlash: null,
    events: [],
    tree: null,
    history: EMPTY_SPECIES_HISTORY,
    selection: null,
    trackedId: null,
    detail: null,
    lostTrack: false,
    drawer: null,
    speciesFocus: null,
    fieldKind: null,
    field: null,
    panel: null,
    speed,
  };
}

let flashCounter = 0;
let selectionCounter = 0;

export function withOriginFrame(origin: OriginState, frame: OriginFrameView): OriginState {
  const merged = mergeMilestones(origin.milestones, frame.tail.milestones);
  const newest = merged.added[merged.added.length - 1];
  const restarted = origin.frame !== null && frame.tick < origin.frame.tick;
  return {
    ...origin,
    frame,
    milestones: merged.list,
    milestoneFlash: newest ? { key: milestoneKey(newest.kind) ?? newest.kind, nonce: ++flashCounter } : origin.milestoneFlash,
    events: mergeOriginEvents(restarted ? [] : origin.events, frame.tail.events),
    history: nextSpeciesHistory(origin.history, frame.tick, frame.counts),
  };
}

export function withOrganismSelected(origin: OriginState, x: number, y: number): OriginState {
  return {
    ...origin,
    selection: { x, y, nonce: ++selectionCounter },
    trackedId: null,
    detail: null,
    lostTrack: false,
    drawer: "organism",
  };
}

export function withOrganismDetail(origin: OriginState, detail: OrganismDetail | null): OriginState {
  if (origin.selection === null) return origin;
  if (detail === null) return { ...origin, lostTrack: origin.detail !== null };
  if (origin.trackedId === null) {
    return {
      ...origin,
      trackedId: detail.id,
      detail,
      lostTrack: false,
      selection: detail.x !== null && detail.y !== null ? { ...origin.selection, x: detail.x, y: detail.y } : origin.selection,
    };
  }
  if (detail.id !== origin.trackedId) return origin.lostTrack ? origin : { ...origin, lostTrack: true };
  return {
    ...origin,
    detail,
    lostTrack: false,
    selection: detail.x !== null && detail.y !== null ? { ...origin.selection, x: detail.x, y: detail.y } : origin.selection,
  };
}

export function withoutOrganism(origin: OriginState): OriginState {
  return {
    ...origin,
    selection: null,
    trackedId: null,
    detail: null,
    lostTrack: false,
    drawer: origin.drawer === "organism" ? (origin.speciesFocus !== null ? "species" : null) : origin.drawer,
  };
}

export function withSpeciesFocus(origin: OriginState, species: number | null): OriginState {
  if (species === null) {
    return { ...origin, speciesFocus: null, drawer: origin.drawer === "species" ? (origin.selection ? "organism" : null) : origin.drawer };
  }
  return { ...origin, speciesFocus: species, drawer: "species" };
}

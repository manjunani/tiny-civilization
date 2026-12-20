import { create } from "zustand";
import { DEFAULT_WORLD_SETTINGS, type WorldSettings } from "../store";
import type { ForkSlot, Frame, HeadlessResult, TerrainView, TileChange } from "../sim/types";
import type { PresetId } from "./presets";
import type { WorldMetrics } from "./weirdness";

export const DEFAULT_TOURNAMENT_SEEDS = 50;
export const MAX_TOURNAMENT_SEEDS = 200;
export const DEFAULT_TOURNAMENT_YEARS = 40;
export const MAX_TOURNAMENT_YEARS = 200;

export interface TournamentState {
  runId: number;
  running: boolean;
  total: number;
  years: number;
  rows: HeadlessResult[];
  error: string | null;
  settings: WorldSettings;
}

export interface WeirdRunState {
  runId: number;
  running: boolean;
  total: number;
  years: number;
  worlds: WorldMetrics[];
  error: string | null;
  settings: WorldSettings;
  preset: PresetId;
}

export interface ForkView {
  slot: ForkSlot;
  width: number;
  height: number;
  tiles: number[];
  frame: Frame;
  forkedAtTick: number;
  applied: string[];
}

interface LabState {
  tournament: TournamentState;
  weird: WeirdRunState;
  forks: ForkView[];
  forkRunning: boolean;
  forkError: string | null;

  startTournament(runId: number, total: number, years: number, settings: WorldSettings): void;
  addResult(runId: number, result: HeadlessResult): void;
  finishTournament(runId: number, error: string | null): void;
  cancelTournament(): void;
  startWeird(runId: number, total: number, years: number, settings: WorldSettings, preset?: PresetId): void;
  setWeirdPreset(preset: PresetId): void;
  addWeird(runId: number, world: WorldMetrics): void;
  finishWeird(runId: number, error: string | null): void;
  cancelWeird(): void;
  addFork(slot: ForkSlot, terrain: TerrainView, frame: Frame): void;
  updateFork(slot: ForkSlot, frame: Frame): void;
  noteApplied(slot: ForkSlot, label: string): void;
  removeFork(slot: ForkSlot): void;
  clearForks(): void;
  setForkRunning(running: boolean): void;
  setForkError(message: string | null): void;
}

const EMPTY_TOURNAMENT: TournamentState = {
  runId: 0,
  running: false,
  total: 0,
  years: DEFAULT_TOURNAMENT_YEARS,
  rows: [],
  error: null,
  settings: DEFAULT_WORLD_SETTINGS,
};

const EMPTY_WEIRD: WeirdRunState = {
  runId: 0,
  running: false,
  total: 0,
  years: 0,
  worlds: [],
  error: null,
  settings: DEFAULT_WORLD_SETTINGS,
  preset: "weird",
};

export function applyTileChanges(tiles: readonly number[], width: number, changes: readonly TileChange[]): number[] {
  if (changes.length === 0) return tiles as number[];
  const next = tiles.slice();
  for (const change of changes) {
    const index = change.y * width + change.x;
    if (index >= 0 && index < next.length) next[index] = change.kind;
  }
  return next;
}

export const useLabStore = create<LabState>()((set) => ({
  tournament: EMPTY_TOURNAMENT,
  weird: EMPTY_WEIRD,
  forks: [],
  forkRunning: false,
  forkError: null,

  startTournament: (runId, total, years, settings) =>
    set({ tournament: { runId, running: true, total, years, rows: [], error: null, settings } }),
  addResult: (runId, result) =>
    set((state) =>
      state.tournament.runId === runId
        ? { tournament: { ...state.tournament, rows: state.tournament.rows.concat(result) } }
        : {},
    ),
  finishTournament: (runId, error) =>
    set((state) =>
      state.tournament.runId === runId ? { tournament: { ...state.tournament, running: false, error } } : {},
    ),
  cancelTournament: () => set((state) => ({ tournament: { ...state.tournament, running: false } })),
  startWeird: (runId, total, years, settings, preset = "weird") =>
    set({ weird: { runId, running: true, total, years, worlds: [], error: null, settings, preset } }),
  setWeirdPreset: (preset) => set((state) => ({ weird: { ...state.weird, preset } })),
  addWeird: (runId, world) =>
    set((state) => (state.weird.runId === runId ? { weird: { ...state.weird, worlds: state.weird.worlds.concat(world) } } : {})),
  finishWeird: (runId, error) =>
    set((state) => (state.weird.runId === runId ? { weird: { ...state.weird, running: false, error } } : {})),
  cancelWeird: () => set((state) => ({ weird: { ...state.weird, running: false } })),
  addFork: (slot, terrain, frame) =>
    set((state) => {
      const view: ForkView = {
        slot,
        width: terrain.width,
        height: terrain.height,
        tiles: applyTileChanges(terrain.tiles, terrain.width, frame.tile_changes),
        frame,
        forkedAtTick: frame.tick,
        applied: [],
      };
      return { forks: state.forks.filter((fork) => fork.slot !== slot).concat(view).sort((a, b) => a.slot - b.slot) };
    }),
  updateFork: (slot, frame) =>
    set((state) => ({
      forks: state.forks.map((fork) =>
        fork.slot === slot
          ? { ...fork, frame, tiles: applyTileChanges(fork.tiles, fork.width, frame.tile_changes) }
          : fork,
      ),
    })),
  noteApplied: (slot, label) =>
    set((state) => ({
      forks: state.forks.map((fork) => (fork.slot === slot ? { ...fork, applied: fork.applied.concat(label) } : fork)),
    })),
  removeFork: (slot) => set((state) => ({ forks: state.forks.filter((fork) => fork.slot !== slot) })),
  clearForks: () => set({ forks: [], forkRunning: false, forkError: null }),
  setForkRunning: (forkRunning) => set({ forkRunning }),
  setForkError: (forkError) => set({ forkError }),
}));

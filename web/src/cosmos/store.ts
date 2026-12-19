import { create } from "zustand";
import {
  DEFAULT_EONS_SPEED,
  type BodyTable,
  type CosmosFrameView,
  type CosmosView,
  type EonsSpeed,
  type Kardashev,
  type KardashevTier,
  type KPoint,
  type StarTable,
  type UniverseSummary,
} from "./contract";
import { universeKey } from "./compare";
import { INITIAL_SCALE, scaleReducer, type ScaleAction, type ScaleState } from "./scale";
import { appendHistory } from "./timeline";

export const MAX_UNIVERSES = 48;
export const COMPARE_LIMIT = 2;

export interface UniverseCard {
  key: string;
  summary: UniverseSummary;
  preview: boolean;
  current: boolean;
}

export interface StarHover {
  star: number;
  x: number;
  y: number;
}

export interface EonsRunState {
  runId: number;
  running: boolean;
  total: number;
  done: number;
  error: string | null;
}

export interface CosmosState {
  preview: boolean;
  view: CosmosView | null;
  frame: CosmosFrameView | null;
  bodies: BodyTable | null;
  stars: StarTable | null;
  summary: UniverseSummary | null;
  universes: UniverseCard[];
  compare: string[];
  eonsSpeed: EonsSpeed;
  scale: ScaleState;
  history: KPoint[];
  lastEventId: number;
  hoverStar: StarHover | null;
  eonsRun: EonsRunState;
}

interface CosmosActions {
  reset(): void;
  setPreview(preview: boolean): void;
  applyView(view: CosmosView, preview: boolean): void;
  applyFrame(frame: CosmosFrameView): void;
  setBodies(bodies: BodyTable): void;
  setStars(stars: StarTable): void;
  setSummary(summary: UniverseSummary, preview: boolean): void;
  addUniverse(summary: UniverseSummary, preview: boolean): void;
  toggleCompare(key: string): void;
  setEonsSpeed(speed: EonsSpeed): void;
  dispatchScale(action: ScaleAction): void;
  observeEarth(kardashev: Kardashev, year: number): void;
  markEventsSeen(id: number): void;
  setHoverStar(hover: StarHover | null): void;
  startEonsRun(runId: number, total: number): void;
  finishEonsRun(runId: number, error: string | null): void;
  countEonsResult(runId: number): void;
}

const IDLE_RUN: EonsRunState = { runId: 0, running: false, total: 0, done: 0, error: null };

function idle(): CosmosState {
  return {
    preview: false,
    view: null,
    frame: null,
    bodies: null,
    stars: null,
    summary: null,
    universes: [],
    compare: [],
    eonsSpeed: DEFAULT_EONS_SPEED,
    scale: INITIAL_SCALE,
    history: [],
    lastEventId: 0,
    hoverStar: null,
    eonsRun: IDLE_RUN,
  };
}

export function upsertUniverse(cards: readonly UniverseCard[], card: UniverseCard, cap: number = MAX_UNIVERSES): UniverseCard[] {
  const others = cards.filter((entry) => entry.key !== card.key && !(card.current && entry.current));
  const next = card.current ? [card, ...others] : [...others, card];
  return next.slice(0, cap);
}

export function toggledCompare(picked: readonly string[], key: string, limit: number = COMPARE_LIMIT): string[] {
  if (picked.includes(key)) return picked.filter((entry) => entry !== key);
  return [...picked, key].slice(-limit);
}

function reachedTier(scale: ScaleState, tier: KardashevTier): ScaleState {
  return scaleReducer(scale, { type: "reached", tier });
}

export const useCosmosStore = create<CosmosState & CosmosActions>()((set) => ({
  ...idle(),
  reset: () =>
    set((state) => ({
      ...idle(),
      eonsSpeed: state.eonsSpeed,
      universes: state.universes.filter((card) => !card.current),
      compare: state.compare.filter((key) => state.universes.some((card) => card.key === key && !card.current)),
    })),
  setPreview: (preview) => set((state) => ({ preview, scale: scaleReducer(state.scale, { type: "unlockAll", on: preview }) })),
  applyView: (view, preview) =>
    set((state) => ({
      view,
      preview,
      scale: reachedTier(scaleReducer(state.scale, { type: "unlockAll", on: preview }), view.tier),
      history: view.phase === "Eons" ? appendHistory(state.history, { year: view.year, milli: view.kardashev.milli }) : state.history,
    })),
  applyFrame: (frame) => set({ frame }),
  setBodies: (bodies) => set({ bodies }),
  setStars: (stars) => set({ stars }),
  setSummary: (summary, preview) =>
    set((state) => ({
      summary,
      universes: upsertUniverse(state.universes, { key: `current:${universeKey(summary)}`, summary, preview, current: true }),
    })),
  addUniverse: (summary, preview) =>
    set((state) => ({ universes: upsertUniverse(state.universes, { key: `${preview ? "preview" : "run"}:${universeKey(summary)}`, summary, preview, current: false }) })),
  toggleCompare: (key) => set((state) => ({ compare: toggledCompare(state.compare, key) })),
  setEonsSpeed: (eonsSpeed) => set({ eonsSpeed }),
  dispatchScale: (action) => set((state) => ({ scale: scaleReducer(state.scale, action) })),
  observeEarth: (kardashev, year) =>
    set((state) => {
      const scale = reachedTier(state.scale, kardashev.tier);
      const history = appendHistory(state.history, { year: Math.max(1, year), milli: kardashev.milli });
      return scale === state.scale && history === state.history ? {} : { scale, history };
    }),
  markEventsSeen: (id) => set((state) => (id > state.lastEventId ? { lastEventId: id } : {})),
  setHoverStar: (hoverStar) =>
    set((state) => {
      const before = state.hoverStar;
      if (before === hoverStar || (before && hoverStar && before.star === hoverStar.star && before.x === hoverStar.x && before.y === hoverStar.y)) return {};
      return { hoverStar };
    }),
  startEonsRun: (runId, total) => set({ eonsRun: { runId, running: true, total, done: 0, error: null } }),
  finishEonsRun: (runId, error) =>
    set((state) => (state.eonsRun.runId === runId ? { eonsRun: { ...state.eonsRun, running: false, error } } : {})),
  countEonsResult: (runId) =>
    set((state) => (state.eonsRun.runId === runId ? { eonsRun: { ...state.eonsRun, done: state.eonsRun.done + 1 } } : {})),
}));

export function currentKardashev(cosmos: CosmosState, earth: Kardashev | null | undefined): Kardashev | null {
  if (cosmos.view && cosmos.view.phase === "Eons") return cosmos.view.kardashev;
  return earth ?? cosmos.view?.kardashev ?? null;
}

export function inEons(cosmos: CosmosState = useCosmosStore.getState()): boolean {
  return cosmos.view?.phase === "Eons";
}

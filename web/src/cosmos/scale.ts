import { MAX_TIER, TIER_NAMES, type KardashevTier } from "./contract";

export const SCALE_VIEWS = ["earth", "planet", "system", "galaxy", "universe", "multiverse"] as const;
export type ScaleView = (typeof SCALE_VIEWS)[number];

export interface ScaleViewInfo {
  view: ScaleView;
  tier: KardashevTier;
  name: string;
  hint: string;
}

export const SCALE_INFO: Readonly<Record<ScaleView, ScaleViewInfo>> = {
  earth: { view: "earth", tier: 0, name: "Earth", hint: "The map of the people" },
  planet: { view: "planet", tier: 1, name: "Planet", hint: "Type I: the grid, night lights and warming over the map" },
  system: { view: "system", tier: 2, name: "System", hint: "Type II: the orrery, launches and the Sun swarm" },
  galaxy: { view: "galaxy", tier: 3, name: "Galaxy", hint: "Type III: star nodes, fronts and signals" },
  universe: { view: "universe", tier: 4, name: "Universe", hint: "Type IV: the whole run on a log-time axis" },
  multiverse: { view: "multiverse", tier: 5, name: "Multiverse", hint: "Type V: every universe of this session" },
};

export function viewOfTier(tier: KardashevTier): ScaleView {
  return SCALE_VIEWS[tier] as ScaleView;
}

export function tierOfView(view: ScaleView): KardashevTier {
  return SCALE_INFO[view].tier;
}

export function viewLabel(view: ScaleView): string {
  const info = SCALE_INFO[view];
  return `${info.name} · ${TIER_NAMES[info.tier]}`;
}

export interface ScaleState {
  view: ScaleView;
  reached: KardashevTier;
  follow: boolean;
  unlockAll: boolean;
}

export type ScaleAction =
  | { type: "reached"; tier: KardashevTier }
  | { type: "pick"; view: ScaleView }
  | { type: "step"; delta: 1 | -1 }
  | { type: "unlockAll"; on: boolean }
  | { type: "reset" };

export const INITIAL_SCALE: ScaleState = { view: "earth", reached: 0, follow: true, unlockAll: false };

export function availableTier(state: ScaleState): KardashevTier {
  return state.unlockAll ? MAX_TIER : state.reached;
}

export function isAvailable(state: ScaleState, view: ScaleView): boolean {
  return tierOfView(view) <= availableTier(state);
}

function pick(state: ScaleState, view: ScaleView): ScaleState {
  if (!isAvailable(state, view)) return state;
  const follow = tierOfView(view) >= state.reached;
  if (view === state.view && follow === state.follow) return state;
  return { ...state, view, follow };
}

export function scaleReducer(state: ScaleState, action: ScaleAction): ScaleState {
  switch (action.type) {
    case "reached": {
      if (action.tier <= state.reached) return state;
      const next = { ...state, reached: action.tier };
      return state.follow ? { ...next, view: viewOfTier(action.tier) } : next;
    }
    case "pick":
      return pick(state, action.view);
    case "step": {
      const target = Math.max(0, Math.min(availableTier(state), tierOfView(state.view) + action.delta)) as KardashevTier;
      return pick(state, viewOfTier(target));
    }
    case "unlockAll": {
      if (action.on === state.unlockAll) return state;
      const next = { ...state, unlockAll: action.on };
      return isAvailable(next, next.view) ? next : { ...next, view: viewOfTier(next.reached), follow: true };
    }
    case "reset":
      return INITIAL_SCALE;
  }
}

export type TabletopTier = "map" | "globe" | "orrery" | "galaxy";

export function tabletopTierFor(view: ScaleView): TabletopTier {
  switch (view) {
    case "planet":
      return "globe";
    case "system":
      return "orrery";
    case "galaxy":
    case "universe":
    case "multiverse":
      return "galaxy";
    default:
      return "map";
  }
}

export type HostedView = Extract<ScaleView, "planet" | "system" | "galaxy">;

export function isHostedView(view: ScaleView): view is HostedView {
  return view === "planet" || view === "system" || view === "galaxy";
}

export function coversMap(view: ScaleView): boolean {
  return view !== "earth" && view !== "planet";
}

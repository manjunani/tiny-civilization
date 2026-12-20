import { create } from "zustand";
import { useCosmosStore } from "./cosmos/store";
import {
  idleOrigin,
  withOrganismDetail,
  withOrganismSelected,
  withOriginFrame,
  withoutOrganism,
  withSpeciesFocus,
  type OriginPanel,
  type OriginState,
} from "./origin/slice";
import type { FieldGrid, FieldKind, OrganismDetail, OriginFrameView, OriginSettings, OriginTree } from "./origin/types";
import { eventTier, FAST_SPEED_THRESHOLD, MAX_TOASTS, tierEvents } from "./sim/eventTiers";
import { appendToEventLog, EVENT_LOG_CAP, withdrawDepartedWords } from "./sim/merge";
import { resolveColdLists, type ColdState } from "./sim/coldLists";
import { DEFAULT_SPEED, type PlaySpeed } from "./sim/time";
import type {
  CitizenDetail,
  CivEvent,
  Cradle,
  EventKind,
  Frame,
  GameMode,
  MapKind,
  ScenarioKind,
  TerrainView,
  WasmImportInfo,
} from "./sim/types";
import { LIVE_SERVER } from "./sim/liveServer";
import type { AgentRoll } from "./sim/agentHistory";
import type { PlaybackSpeed } from "./sim/playback";
import { EMPTY_PRESENCE, presenceFrom, presenceFromNotice, prunePresence, type PresenceState } from "./sim/presence";
import { withDone, type CoachMark } from "./hud/coachMarks";
import type { Recap } from "./story/recap";

export { EVENT_LOG_CAP };
export const POPULATION_HISTORY_CAP = 360;
export const POPULATION_SAMPLE_TICKS = 24;
export const DEFAULT_LIVE_URL = LIVE_SERVER.defaultUrl;

export type Mode = "local" | "live";
export type ConnectionState = "idle" | "loading" | "ready" | "connecting" | "live" | "closed" | "ended" | "error";
export type InfluenceTool = "DropFood" | "Blight" | "Bless" | "SpawnCitizen" | "Meteor" | "Settle";

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface HistorySample {
  tick: number;
  population: number;
  food: number;
  houses: number;
  settlements: number;
}

export type PopulationSample = HistorySample;

export interface FocusRequest {
  x: number;
  y: number;
  nonce: number;
  smooth: boolean;
  offsetX: number;
  offsetY: number;
  minTilePx: number | null;
}

export interface WorldSettings {
  mode: GameMode;
  scenario: ScenarioKind | null;
  citizens: number;
  firewall: number;
  map: MapKind;
  start: Cradle | null;
}

export const DEFAULT_WORLD_SETTINGS: WorldSettings = {
  mode: "Freedom",
  scenario: null,
  citizens: 40,
  firewall: 0,
  map: "Earth",
  start: null,
};

export interface WasmLoad {
  loaded: number;
  total: number;
}

export type HudPanel = "menu" | "box" | "tech" | "powers" | "stats" | "legend" | "net" | "settlements" | "signal" | "studio" | "lives" | "memorial" | "toybox" | "realm" | null;
export type GuideStep = "origin" | "click" | "ladder" | "speed";

export interface Toast {
  id: number;
  event: CivEvent;
}

export interface FreshBatch {
  events: CivEvent[];
  shown: CivEvent[];
  nonce: number;
}

export const FAST_SHOWN_CAP = 12;

export function shownEvents(events: CivEvent[], fast: boolean): CivEvent[] {
  if (!fast) return events;
  const tiered = tierEvents(events);
  const firsts = tiered.filter((entry) => entry.tier === 1);
  const room = Math.max(0, FAST_SHOWN_CAP - firsts.length);
  const seconds = room > 0 ? tiered.filter((entry) => entry.tier === 2).slice(-room) : [];
  const keep = new Set<CivEvent>(firsts.slice(-FAST_SHOWN_CAP).concat(seconds).map((entry) => entry.event));
  return events.filter((event) => keep.has(event));
}

export type SealState =
  | { status: "unknown" }
  | { status: "sealed"; imports: [] }
  | { status: "open"; imports: WasmImportInfo[] };

export interface Moment {
  event: CivEvent;
  nonce: number;
}

export interface RungFlash {
  rung: number;
  nonce: number;
}

export interface SpeedChange {
  nonce: number;
  byUser: boolean;
}

export type NoticeTone = "warning" | "calm";

export type HudSection = "ladder" | "roster" | "minimap" | "stats" | "tools";
export type NewWorldIntent = "new" | "remix";

export interface Notice {
  id: number;
  message: string;
  tone: NoticeTone;
}

interface CivState {
  mode: Mode;
  connection: ConnectionState;
  fatalError: string | null;
  notices: Notice[];
  terrain: TerrainView | null;
  frame: Frame | null;
  coldLists: ColdState | null;
  events: CivEvent[];
  history: HistorySample[];
  fresh: FreshBatch;
  catchUpThrough: number | null;
  selectedId: number | null;
  selectedSettlement: number | null;
  following: boolean;
  detail: CitizenDetail | null;
  citizenNames: Record<number, string>;
  departedAgents: number[];
  speed: PlaySpeed;
  speedChange: SpeedChange;
  playing: boolean;
  tool: InfluenceTool | null;
  camera: Camera;
  focusRequest: FocusRequest | null;
  seed: number;
  liveUrl: string;
  eventFilter: EventKind | "all";
  settleTarget: { x: number; y: number } | null;
  worldSettings: WorldSettings;
  newWorldOpen: boolean;
  labOpen: boolean;
  storyOpen: boolean;
  tabletopOpen: boolean;
  seal: SealState;
  wasmProgress: WasmLoad | null;
  banners: Moment[];
  toasts: Toast[];
  escapeMoment: Moment | null;
  rungFlash: RungFlash | null;
  rungPulse: RungFlash | null;
  relationsOverlay: boolean;
  logOpen: boolean;
  devMode: boolean;
  smoothMap: boolean;
  hudPanel: HudPanel;
  titleOpen: boolean;
  guideStep: GuideStep | null;
  guideDone: boolean;
  coachDone: CoachMark[];
  hudHidden: boolean;
  collapsed: Partial<Record<HudSection, boolean>>;
  newWorldIntent: NewWorldIntent;
  playbackSpeed: PlaybackSpeed;
  playbackBehind: number;
  presence: PresenceState;
  agentRoll: AgentRoll | null;
  recap: Recap | null;
  pendingCitizen: number | null;
  autoFramed: boolean;
  origin: OriginState;

  setMode(mode: Mode): void;
  setConnection(connection: ConnectionState): void;
  setFatalError(message: string | null): void;
  pushNotice(message: string, tone?: NoticeTone): void;
  dismissNotice(id: number): void;
  resetWorld(): void;
  setTerrain(terrain: TerrainView): void;
  applyFrame(frame: Frame): void;
  markCatchUp(events: readonly CivEvent[]): void;
  select(id: number | null): void;
  selectSettlement(id: number | null): void;
  setFollowing(following: boolean): void;
  setDetail(detail: CitizenDetail | null): void;
  setSpeed(speed: PlaySpeed, byUser?: boolean): void;
  setPlaying(playing: boolean): void;
  setTool(tool: InfluenceTool | null): void;
  setCamera(camera: Camera): void;
  focusOn(x: number, y: number, smooth?: boolean, offset?: { x: number; y: number }, minTilePx?: number | null): void;
  setSeed(seed: number): void;
  setLiveUrl(url: string): void;
  setEventFilter(filter: EventKind | "all"): void;
  setSettleTarget(target: { x: number; y: number } | null): void;
  setWorldSettings(settings: WorldSettings): void;
  setNewWorldOpen(open: boolean): void;
  setLabOpen(open: boolean): void;
  setStoryOpen(open: boolean): void;
  setTabletopOpen(open: boolean): void;
  setSeal(imports: WasmImportInfo[]): void;
  setWasmProgress(loaded: number, total: number): void;
  dismissBanner(nonce: number): void;
  dismissToast(id: number): void;
  dismissEscapeMoment(): void;
  setRelationsOverlay(on: boolean): void;
  setLogOpen(open: boolean): void;
  setDevMode(on: boolean): void;
  setSmoothMap(on: boolean): void;
  setHudPanel(panel: HudPanel): void;
  toggleHudPanel(panel: Exclude<HudPanel, null>): void;
  setTitleOpen(open: boolean): void;
  setGuideStep(step: GuideStep | null): void;
  finishGuide(): void;
  dismissCoach(mark: CoachMark): void;
  setHudHidden(hidden: boolean): void;
  openNewWorld(intent: NewWorldIntent): void;
  setPlaybackSpeed(speed: PlaybackSpeed): void;
  setPlaybackBehind(seconds: number): void;
  prunePresence(now: number): void;
  noteAgentNotice(notice: unknown): void;
  setAgentRoll(roll: AgentRoll | null): void;
  setRecap(recap: Recap | null): void;
  setPendingCitizen(citizen: number | null): void;
  setAutoFramed(framed: boolean): void;
  beginOrigin(settings: OriginSettings): void;
  setOriginReady(preview: boolean): void;
  applyOriginFrame(frame: OriginFrameView): void;
  setOriginTree(tree: OriginTree): void;
  setOriginField(field: FieldGrid): void;
  setOriginFieldKind(kind: FieldKind | null): void;
  selectOrganism(x: number, y: number): void;
  setOrganismDetail(detail: OrganismDetail | null): void;
  clearOrganism(): void;
  focusSpecies(species: number | null): void;
  setOriginPanel(panel: OriginPanel): void;
  toggleOriginPanel(panel: Exclude<OriginPanel, null>): void;
  setOriginSpeed(speed: number): void;
  setOriginSettings(settings: OriginSettings): void;
  pushMoments(events: CivEvent[]): void;
}

let noticeCounter = 0;
let focusCounter = 0;
let momentCounter = 0;
let toastCounter = 0;
let freshCounter = 0;
let speedCounter = 0;

export const MAX_BANNERS = 3;

function latestOfKind(events: readonly CivEvent[], kind: EventKind): CivEvent | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index] as CivEvent;
    if (event.kind === kind) return event;
  }
  return null;
}

interface MomentUpdate {
  banners?: Moment[];
  toasts?: Toast[];
  escapeMoment?: Moment;
  rungFlash?: RungFlash;
  rungPulse?: RungFlash;
}

export function momentsFromEvents(
  events: readonly CivEvent[],
  banners: readonly Moment[],
  toasts: readonly Toast[],
): Pick<MomentUpdate, "banners" | "toasts"> {
  const update: Pick<MomentUpdate, "banners" | "toasts"> = {};
  const tiered = tierEvents(events);
  const newBanners = tiered.filter((entry) => entry.tier === 1).map((entry) => ({ event: entry.event, nonce: ++momentCounter }));
  if (newBanners.length > 0) update.banners = banners.concat(newBanners).slice(-MAX_BANNERS);
  const newToasts = tiered.filter((entry) => entry.tier === 2).map((entry) => ({ id: ++toastCounter, event: entry.event }));
  if (newToasts.length > 0) update.toasts = toasts.concat(newToasts).slice(-MAX_TOASTS);
  return update;
}

export function momentsFor(
  previous: Frame | null,
  frame: Frame,
  fresh: readonly CivEvent[],
  banners: readonly Moment[],
  toasts: readonly Toast[],
): MomentUpdate {
  if (previous === null || frame.tick < previous.tick) return {};
  const update: MomentUpdate = {};
  const tiered = tierEvents(fresh);
  const newBanners = tiered
    .filter((entry) => entry.tier === 1 && entry.event.kind !== "Escape")
    .map((entry) => ({ event: entry.event, nonce: ++momentCounter }));
  if (newBanners.length > 0) update.banners = banners.concat(newBanners).slice(-MAX_BANNERS);
  const newToasts = tiered
    .filter((entry) => entry.tier === 2)
    .map((entry) => ({ id: ++toastCounter, event: entry.event }));
  if (newToasts.length > 0) update.toasts = toasts.concat(newToasts).slice(-MAX_TOASTS);
  const escape = latestOfKind(fresh, "Escape");
  if (escape) update.escapeMoment = { event: escape, nonce: ++momentCounter };
  const previousRung = previous.stats.escape_rung;
  const rungLost = latestOfKind(fresh, "RungLost");
  if (frame.stats.escape_rung < previousRung) {
    update.rungFlash = { rung: previousRung, nonce: ++momentCounter };
  } else if (rungLost) {
    update.rungFlash = { rung: Math.min(6, frame.stats.escape_rung + 1), nonce: ++momentCounter };
  }
  if (frame.stats.escape_rung > previousRung) update.rungPulse = { rung: frame.stats.escape_rung, nonce: ++momentCounter };
  return update;
}

function quietWhileTitled(titleOpen: boolean, update: MomentUpdate): MomentUpdate {
  if (!titleOpen) return update;
  const { banners: _banners, toasts: _toasts, ...rest } = update;
  return rest;
}

function sampleOf(frame: Frame): HistorySample {
  return {
    tick: frame.tick,
    population: frame.stats.population,
    food: frame.stats.food_total,
    houses: frame.stats.houses,
    settlements: frame.settlements.length,
  };
}

function sameValues(a: HistorySample, b: HistorySample): boolean {
  return a.population === b.population && a.food === b.food && a.houses === b.houses && a.settlements === b.settlements;
}

export function nextHistory(history: HistorySample[], frame: Frame): HistorySample[] {
  const sample = sampleOf(frame);
  const last = history[history.length - 1];
  if (last && frame.tick < last.tick) return [sample];
  if (last && frame.tick - last.tick < POPULATION_SAMPLE_TICKS) {
    if (sameValues(last, sample)) return history;
    const updated = history.slice(0, -1);
    updated.push({ ...sample, tick: last.tick });
    return updated;
  }
  const next = history.concat(sample);
  return next.length > POPULATION_HISTORY_CAP ? next.slice(next.length - POPULATION_HISTORY_CAP) : next;
}

function namesFromEvents(names: Record<number, string>, events: readonly CivEvent[]): Record<number, string> {
  let next: Record<number, string> | null = null;
  for (const event of events) {
    if (event.kind !== "AgentJoined" && event.kind !== "Birth") continue;
    const citizenId = event.citizens[0];
    if (citizenId === undefined) continue;
    const name = event.text.split(/\s/)[0];
    if (!name || names[citizenId] === name) continue;
    next ??= { ...names };
    next[citizenId] = name;
  }
  return next ?? names;
}

export function catchUpCeiling(events: readonly CivEvent[]): number | null {
  let ceiling: number | null = null;
  for (const event of events) if (ceiling === null || event.id > ceiling) ceiling = event.id;
  return ceiling;
}

export function withoutCatchUpMoments(fresh: readonly CivEvent[], catchUpThrough: number | null): CivEvent[] {
  if (catchUpThrough === null) return fresh as CivEvent[];
  return fresh.filter((event) => event.id > catchUpThrough || eventTier(event.kind) !== 1);
}

export function freshEvents(log: readonly CivEvent[], incoming: readonly CivEvent[]): CivEvent[] {
  const lastKnownId = log.length > 0 ? (log[log.length - 1] as CivEvent).id : Number.NEGATIVE_INFINITY;
  return incoming.filter((event) => event.id > lastKnownId).sort((a, b) => a.id - b.id);
}

export function nextDepartedAgents(departed: readonly number[], fresh: readonly CivEvent[], frame: Frame): number[] {
  const set = new Set(departed);
  let changed = false;
  for (const event of fresh) {
    const citizenId = event.citizens[0];
    if (citizenId === undefined) continue;
    if (event.kind === "AgentLeft" && !set.has(citizenId)) {
      set.add(citizenId);
      changed = true;
    } else if (event.kind === "AgentJoined" && set.delete(citizenId)) {
      changed = true;
    }
  }
  const stillFlagged = new Set(frame.citizens.filter((citizen) => citizen.agent).map((citizen) => citizen.id));
  for (const citizenId of set) {
    if (stillFlagged.has(citizenId)) continue;
    set.delete(citizenId);
    changed = true;
  }
  return changed ? Array.from(set) : (departed as number[]);
}

function namesFromCitizens(names: Record<number, string>, frame: Frame): Record<number, string> {
  let next: Record<number, string> | null = null;
  for (const citizen of frame.citizens) {
    if (!citizen.name || names[citizen.id] === citizen.name) continue;
    next ??= { ...names };
    next[citizen.id] = citizen.name;
  }
  return next ?? names;
}

export const useCivStore = create<CivState>()((set, get) => ({
  mode: "local",
  connection: "idle",
  fatalError: null,
  notices: [],
  terrain: null,
  frame: null,
  coldLists: null,
  events: [],
  history: [],
  fresh: { events: [], shown: [], nonce: 0 },
  catchUpThrough: null,
  selectedId: null,
  selectedSettlement: null,
  following: false,
  detail: null,
  citizenNames: {},
  departedAgents: [],
  speed: DEFAULT_SPEED,
  speedChange: { nonce: 0, byUser: false },
  playing: false,
  tool: null,
  camera: { x: 0, y: 0, zoom: 1 },
  focusRequest: null,
  seed: 42,
  liveUrl: DEFAULT_LIVE_URL,
  eventFilter: "all",
  settleTarget: null,
  worldSettings: DEFAULT_WORLD_SETTINGS,
  newWorldOpen: false,
  labOpen: false,
  storyOpen: false,
  tabletopOpen: false,
  seal: { status: "unknown" },
  wasmProgress: null,
  banners: [],
  toasts: [],
  escapeMoment: null,
  rungFlash: null,
  rungPulse: null,
  relationsOverlay: false,
  logOpen: false,
  devMode: false,
  smoothMap: true,
  hudPanel: null,
  titleOpen: false,
  guideStep: null,
  guideDone: false,
  coachDone: [],
  hudHidden: false,
  collapsed: {},
  newWorldIntent: "new",
  playbackSpeed: 1,
  playbackBehind: 0,
  presence: EMPTY_PRESENCE,
  agentRoll: null,
  recap: null,
  pendingCitizen: null,
  autoFramed: false,
  origin: idleOrigin(),

  setMode: (mode) => set({ mode, tool: null }),
  setConnection: (connection) => set({ connection }),
  setFatalError: (fatalError) => set({ fatalError }),
  pushNotice: (message, tone = "warning") =>
    set((state) => ({ notices: state.notices.concat({ id: ++noticeCounter, message, tone }).slice(-4) })),
  dismissNotice: (id) => set((state) => ({ notices: state.notices.filter((notice) => notice.id !== id) })),
  resetWorld: () => {
    useCosmosStore.getState().reset();
    set((state) => ({
      origin: idleOrigin(state.origin.settings, state.origin.speed),
      terrain: null,
      frame: null,
      coldLists: null,
      events: [],
      history: [],
      fresh: { events: [], shown: [], nonce: ++freshCounter },
      catchUpThrough: null,
      selectedId: null,
      selectedSettlement: null,
      following: false,
      detail: null,
      citizenNames: {},
      departedAgents: [],
      fatalError: null,
      tool: null,
      settleTarget: null,
      banners: [],
      toasts: [],
      escapeMoment: null,
      rungFlash: null,
      rungPulse: null,
      presence: EMPTY_PRESENCE,
      agentRoll: null,
      recap: null,
      playbackBehind: 0,
      autoFramed: false,
    }));
  },
  markCatchUp: (events) => set({ catchUpThrough: catchUpCeiling(events) }),
  setTerrain: (terrain) => set((state) => (state.terrain === null || state.terrain === terrain ? { terrain } : { terrain, coldLists: null })),
  applyFrame: (incoming) => {
    const state = get();
    const restarted = state.frame !== null && incoming.tick < state.frame.tick;
    const cold = resolveColdLists(restarted ? null : state.coldLists, incoming);
    const frame = cold.frame;
    const selectedStillAlive =
      state.selectedId === null || frame.citizens.some((citizen) => citizen.id === state.selectedId);
    const settlementStillThere =
      state.selectedSettlement === null || frame.settlements.some((entry) => entry.id === state.selectedSettlement);
    const live = state.mode === "live";
    const fresh = freshEvents(state.events, frame.events);
    const shown = withoutCatchUpMoments(fresh, state.catchUpThrough);
    const fast = state.playing && state.speed >= FAST_SPEED_THRESHOLD;
    set({
      frame,
      coldLists: cold.state,
      events: withdrawDepartedWords(appendToEventLog(state.events, frame.events, EVENT_LOG_CAP), live ? fresh : []),
      fresh: shown.length > 0 ? { events: shown, shown: shownEvents(shown, fast), nonce: ++freshCounter } : state.fresh,
      history: nextHistory(state.history, frame),
      departedAgents: live ? nextDepartedAgents(state.departedAgents, fresh, frame) : state.departedAgents,
      presence: fresh.length > 0 ? presenceFrom(state.presence, fresh, state.citizenNames, Date.now()) : state.presence,
      citizenNames: namesFromCitizens(namesFromEvents(state.citizenNames, frame.events), frame),
      ...quietWhileTitled(state.titleOpen, momentsFor(state.frame, frame, shown, state.banners, state.toasts)),
      ...(selectedStillAlive ? {} : { selectedId: null, detail: null, following: false }),
      ...(settlementStillThere ? {} : { selectedSettlement: null }),
    });
  },
  select: (selectedId) =>
    set((state) => ({
      selectedId,
      detail: selectedId === state.selectedId ? state.detail : null,
      selectedSettlement: selectedId === null ? state.selectedSettlement : null,
      following: selectedId === null ? false : state.following && selectedId === state.selectedId,
    })),
  selectSettlement: (selectedSettlement) =>
    set((state) => ({
      selectedSettlement,
      selectedId: selectedSettlement === null ? state.selectedId : null,
      detail: selectedSettlement === null ? state.detail : null,
      following: selectedSettlement === null ? state.following : false,
    })),
  setFollowing: (following) => set((state) => ({ following: following && state.selectedId !== null })),
  setDetail: (detail) => {
    const state = get();
    if (detail && detail.id !== state.selectedId) return;
    set({
      detail,
      citizenNames:
        detail && state.citizenNames[detail.id] !== detail.name
          ? { ...state.citizenNames, [detail.id]: detail.name }
          : state.citizenNames,
    });
  },
  setSpeed: (speed, byUser = true) => set({ speed, speedChange: { nonce: ++speedCounter, byUser } }),
  setPlaying: (playing) => set({ playing }),
  setTool: (tool) => set({ tool }),
  setCamera: (camera) => set({ camera }),
  focusOn: (x, y, smooth = false, offset = { x: 0, y: 0 }, minTilePx = null) =>
    set({ focusRequest: { x, y, nonce: ++focusCounter, smooth, offsetX: offset.x, offsetY: offset.y, minTilePx }, following: false }),
  setSeed: (seed) => set({ seed }),
  setLiveUrl: (liveUrl) => set({ liveUrl }),
  setEventFilter: (eventFilter) => set({ eventFilter }),
  setSettleTarget: (settleTarget) => set({ settleTarget }),
  setWorldSettings: (worldSettings) => set({ worldSettings }),
  setNewWorldOpen: (newWorldOpen) => set({ newWorldOpen }),
  setLabOpen: (labOpen) => set(labOpen ? { labOpen, storyOpen: false } : { labOpen }),
  setStoryOpen: (storyOpen) => set(storyOpen ? { storyOpen, labOpen: false, hudPanel: null } : { storyOpen }),
  setTabletopOpen: (tabletopOpen) => set(tabletopOpen ? { tabletopOpen, hudPanel: null } : { tabletopOpen }),
  setWasmProgress: (loaded, total) => set({ wasmProgress: { loaded: Math.max(0, loaded), total: Math.max(1, total, loaded) } }),
  setSeal: (imports) =>
    set({ seal: imports.length === 0 ? { status: "sealed", imports: [] } : { status: "open", imports } }),
  dismissBanner: (nonce) => set((state) => ({ banners: state.banners.filter((banner) => banner.nonce !== nonce) })),
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
  dismissEscapeMoment: () => set({ escapeMoment: null }),
  setRelationsOverlay: (relationsOverlay) => set({ relationsOverlay }),
  setLogOpen: (logOpen) => set({ logOpen, hudPanel: null }),
  setDevMode: (devMode) => set({ devMode }),
  setSmoothMap: (smoothMap) => set({ smoothMap }),
  setHudPanel: (hudPanel) => set({ hudPanel }),
  toggleHudPanel: (panel) => set((state) => ({ hudPanel: state.hudPanel === panel ? null : panel })),
  setTitleOpen: (titleOpen) => set({ titleOpen }),
  setGuideStep: (guideStep) => set({ guideStep }),
  finishGuide: () => set({ guideStep: null, guideDone: true }),
  dismissCoach: (mark) => set((state) => ({ coachDone: withDone(state.coachDone, mark) })),
  setHudHidden: (hudHidden) => set(hudHidden ? { hudHidden, hudPanel: null } : { hudHidden }),
  openNewWorld: (newWorldIntent) => set({ newWorldIntent, newWorldOpen: true, hudPanel: null }),
  setPlaybackSpeed: (playbackSpeed) => set({ playbackSpeed }),
  setPlaybackBehind: (seconds) => set((state) => (Math.round(state.playbackBehind) === Math.round(seconds) ? {} : { playbackBehind: seconds })),
  prunePresence: (now) => set((state) => {
    const presence = prunePresence(state.presence, now);
    return presence === state.presence ? {} : { presence };
  }),
  noteAgentNotice: (notice) => set((state) => {
    const presence = presenceFromNotice(state.presence, notice, Date.now());
    return presence === state.presence ? {} : { presence };
  }),
  setAgentRoll: (agentRoll) => set({ agentRoll }),
  setRecap: (recap) => set({ recap }),
  setPendingCitizen: (pendingCitizen) => set({ pendingCitizen }),
  setAutoFramed: (autoFramed) => set({ autoFramed }),
  beginOrigin: (settings) => set((state) => ({ origin: { ...idleOrigin(settings, state.origin.speed), active: true } })),
  setOriginReady: (preview) => set((state) => ({ origin: { ...state.origin, preview } })),
  applyOriginFrame: (frame) =>
    set((state) => (state.origin.active ? { origin: withOriginFrame(state.origin, frame) } : {})),
  setOriginTree: (tree) => set((state) => (state.origin.active ? { origin: { ...state.origin, tree } } : {})),
  setOriginField: (field) =>
    set((state) => (state.origin.active && state.origin.fieldKind === field.kind ? { origin: { ...state.origin, field } } : {})),
  setOriginFieldKind: (fieldKind) =>
    set((state) => ({ origin: { ...state.origin, fieldKind, field: fieldKind === null ? null : state.origin.field } })),
  selectOrganism: (x, y) => set((state) => ({ origin: withOrganismSelected(state.origin, x, y) })),
  setOrganismDetail: (detail) => set((state) => ({ origin: withOrganismDetail(state.origin, detail) })),
  clearOrganism: () => set((state) => ({ origin: withoutOrganism(state.origin) })),
  focusSpecies: (species) => set((state) => ({ origin: withSpeciesFocus(state.origin, species) })),
  setOriginPanel: (panel) => set((state) => ({ origin: { ...state.origin, panel } })),
  toggleOriginPanel: (panel) =>
    set((state) => ({ origin: { ...state.origin, panel: state.origin.panel === panel ? null : panel } })),
  setOriginSpeed: (speed) => set((state) => ({ origin: { ...state.origin, speed } })),
  setOriginSettings: (settings) => set((state) => ({ origin: { ...state.origin, settings } })),
  pushMoments: (events) => set((state) => quietWhileTitled(state.titleOpen, momentsFromEvents(events, state.banners, state.toasts))),
}));

if (import.meta.hot) {
  import.meta.hot.accept(() => {
    window.location.reload();
  });
}

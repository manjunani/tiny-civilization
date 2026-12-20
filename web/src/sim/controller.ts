import { bindCosmosPost, cosmosController, isCosmosMessage } from "../cosmos/controller";
import { useLabStore } from "../lab/labStore";
import {
  DEFAULT_ORIGIN_SETTINGS,
  ORIGIN_DEFAULT_MAX_ORGANISMS,
  ORIGIN_MIN_ORGANISMS_CAP,
  type FieldKind,
  type OriginConfig,
  type OriginSettings,
} from "../origin/types";
import { useCivStore, type InfluenceTool, type WorldSettings } from "../store";
import { bindStoryPost, cancelStoryRequests, handleStoryMessage, isStoryMessage, observeStoryFrame } from "../story/storyController";
import { useStoryStore } from "../story/storyStore";
import { chronicleFileName, chronicleToMarkdown } from "./chronicle";
import type { LiveConnection } from "./live";
import { normalizeBaseUrl } from "./liveUrl";
import { importWithRetry } from "../ui/importWithRetry";
import { LIVE_SERVER, liveUrlRefusal } from "./liveServer";
import { normalizeAgentRoll } from "./agentHistory";
import { FrameDecoder } from "./frameWire";
import { takeCivWasm } from "./wasmPrefetch";
import { mergeFrames } from "./merge";
import { normalizeFrame } from "./normalize";
import { PlaybackBuffer, type PlaybackSpeed } from "./playback";
import { buildRecap, serverRecapLines } from "../story/recap";
import { resetLiveMoments } from "../saga/liveReset";
import { bindPollSender, usePollStore } from "../saga/pollStore";
import { capsuleCommandSafe, capsuleFileName, type CapsuleRead } from "../saga/capsule";
import { EARTH_SCENARIOS } from "./scenarios";
import { buildReplayFragment, simVersionWarning, type ReplayLink } from "./replay";
import {
  CRADLES,
  MAP_KINDS,
  MAX_CITIZENS,
  MAX_FIREWALL,
  MIN_CITIZENS,
  type ChronicleEntry,
  type Cradle,
  type MapKind,
  type Command,
  type Config,
  type Directive,
  type ForkSlot,
  type GameMode,
  type MainToWorker,
  type Speed,
  type WorkerToMain,
  type Weather,
  type Frame,
} from "./types";

const LOCAL_INSPECT_INTERVAL_MS = 300;
const LIVE_INSPECT_INTERVAL_MS = 1000;
const INSPECT_TIMEOUT_MS = 3000;
const DROP_FOOD_AMOUNT = 200;
const BLIGHT_RADIUS = 6;
const MAX_SEED = 2 ** 32 - 1;
const ORIGIN_INSPECT_INTERVAL_MS = 500;
const MAX_MUTATION_RATE = 0.5;

export const TICKS_PER_YEAR = 720;
export const EARTH_WIDTH = 256;
export const EARTH_HEIGHT = 96;
export const ISLAND_WIDTH = 96;
export const ISLAND_HEIGHT = 64;

function clampInteger(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function sanitizeSettings(settings: WorldSettings): WorldSettings {
  const scenario = settings.mode === "Directive" ? settings.scenario : null;
  const earthOnly = scenario !== null && EARTH_SCENARIOS.has(scenario);
  return {
    mode: settings.mode,
    scenario,
    citizens: clampInteger(settings.citizens, MIN_CITIZENS, MAX_CITIZENS),
    firewall: clampInteger(settings.firewall, 0, MAX_FIREWALL),
    map: earthOnly ? "Earth" : MAP_KINDS.includes(settings.map as MapKind) ? settings.map : "Island",
    start:
      settings.map === "Earth" && !(settings.mode === "Directive" && settings.scenario) && CRADLES.includes(settings.start as Cradle)
        ? settings.start
        : null,
  };
}

export function worldConfig(seed: number, settings: WorldSettings = useCivStore.getState().worldSettings): Config {
  const clean = sanitizeSettings(settings);
  const earth = clean.map === "Earth";
  return {
    seed,
    width: earth ? EARTH_WIDTH : ISLAND_WIDTH,
    height: earth ? EARTH_HEIGHT : ISLAND_HEIGHT,
    citizens: clean.citizens,
    ticks_per_year: TICKS_PER_YEAR,
    mode: clean.mode,
    scenario: clean.scenario,
    firewall: clean.firewall,
    map: clean.map,
    start: clean.start,
  };
}

export function currentWorldMode(): GameMode {
  const state = useCivStore.getState();
  return state.frame?.stats.mode ?? state.worldSettings.mode;
}

const FREEDOM_COMMANDS: ReadonlySet<Command["type"]> = new Set(["SetFirewall", "OpenCapsule"]);

export function randomSeed(): number {
  return Math.floor(Math.random() * MAX_SEED);
}

export function parseSeed(input: string): number | null {
  const trimmed = input.trim();
  if (!/^\d{1,10}$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value <= MAX_SEED ? value : null;
}

let worker: Worker | null = null;
let live: LiveConnection | null = null;
let liveAttempt = 0;
let lastInspectAt = 0;
let inspectInFlight = false;
let originInspectCounter = 0;
let originInspectWanted = 0;
let lastOriginInspectAt = 0;
let originInspectInFlight = false;
let awaitingOriginReady = false;
let shareWaiters: ((fragment: string) => void)[] = [];
export interface SavedVersion {
  version: string | null;
  what: string;
}

let pendingVersionCheck: SavedVersion | null = null;

function checkSavedVersion(frameVersion: unknown): void {
  if (pendingVersionCheck === null) return;
  const { version, what } = pendingVersionCheck;
  pendingVersionCheck = null;
  const warning = simVersionWarning(version, frameVersion, what);
  if (warning !== null) store().pushNotice(warning);
}
let chronicleWaiters: ((entries: ChronicleEntry[]) => void)[] = [];
let requestCounter = 0;
const arcWaiters = new Map<number, { resolve(story: unknown): void; reject(error: Error): void }>();
const capsuleWaiters = new Map<number, { resolve(text: string): void; reject(error: Error): void }>();
const PLAYBACK_PUMP_MS = 100;
const AGENT_ROLL_REFRESH_MS = 30_000;
const playback = new PlaybackBuffer<Frame>(mergeFrames);
let playbackTimer: ReturnType<typeof setInterval> | null = null;
let rollTimer: ReturnType<typeof setInterval> | null = null;
let recapAsked = false;

const store = () => useCivStore.getState();
const frameDecoder = new FrameDecoder();
const CAMERA_MOVING_POST_MS = 100;
const HIDDEN_POST_MS = 500;
let cameraMoving = false;
let ackFrame = 0;

function framePace(): number {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return HIDDEN_POST_MS;
  return cameraMoving ? CAMERA_MOVING_POST_MS : 0;
}

function sendPace(): void {
  if (store().mode === "local") post({ type: "pace", intervalMs: framePace() });
}

export function setCameraMoving(moving: boolean): void {
  if (moving === cameraMoving) return;
  cameraMoving = moving;
  sendPace();
}

if (typeof document !== "undefined") document.addEventListener("visibilitychange", sendPace);

function acknowledgeFrame(seq: number): void {
  const target = worker;
  if (!target) return;
  if (ackFrame !== 0) cancelAnimationFrame(ackFrame);
  ackFrame = requestAnimationFrame(() => {
    ackFrame = 0;
    if (worker === target) target.postMessage({ type: "frameAck", seq } satisfies MainToWorker);
  });
}

function applyLocalFrame(frame: Frame): void {
  const state = store();
  checkSavedVersion(frame.sim_version);
  state.applyFrame(frame);
  observeStoryFrame(frame);
  cosmosController.observeFrame(frame, frame.tick / TICKS_PER_YEAR);
  refreshSelectedDetail();
}

function post(message: MainToWorker): void {
  worker?.postMessage(message);
}

bindCosmosPost((message) => post(message));
bindStoryPost((message) => {
  if (!worker || store().mode !== "local" || store().origin.active) return false;
  worker.postMessage(message);
  return true;
});

function resetStory(): void {
  cancelStoryRequests();
  useStoryStore.getState().reset();
}

export function sanitizeOriginSettings(settings: OriginSettings): OriginSettings {
  const maxOrganisms = Number.isFinite(settings.maxOrganisms)
    ? Math.round(Math.min(ORIGIN_DEFAULT_MAX_ORGANISMS, Math.max(ORIGIN_MIN_ORGANISMS_CAP, settings.maxOrganisms)))
    : DEFAULT_ORIGIN_SETTINGS.maxOrganisms;
  const mutationRate = Number.isFinite(settings.mutationRate)
    ? Math.min(MAX_MUTATION_RATE, Math.max(0, settings.mutationRate))
    : DEFAULT_ORIGIN_SETTINGS.mutationRate;
  return { maxOrganisms, mutationRate };
}

export function originConfig(seed: number, settings: OriginSettings): OriginConfig {
  const clean = sanitizeOriginSettings(settings);
  return { seed, max_organisms: clean.maxOrganisms, mutation_rate: clean.mutationRate, start: "Ocean" };
}

function requestOriginInspect(x: number, y: number): void {
  originInspectWanted = ++originInspectCounter;
  lastOriginInspectAt = performance.now();
  originInspectInFlight = true;
  post({ type: "originInspect", requestId: originInspectWanted, x, y });
}

function refreshOrganism(): void {
  const { selection, lostTrack } = store().origin;
  if (!selection || lostTrack) return;
  const now = performance.now();
  if (originInspectInFlight && now - lastOriginInspectAt < INSPECT_TIMEOUT_MS) return;
  if (now - lastOriginInspectAt < ORIGIN_INSPECT_INTERVAL_MS) return;
  requestOriginInspect(selection.x, selection.y);
}

function staleForOrigin(message: WorkerToMain): boolean {
  const originActive = store().origin.active;
  switch (message.type) {
    case "originReady":
      return !originActive;
    case "originFrame":
    case "originTree":
    case "originField":
    case "originInspect":
      return !originActive || awaitingOriginReady;
    case "terrain":
    case "frame":
    case "frameWire":
    case "inspect":
      return originActive;
    default:
      return isCosmosMessage(message) ? originActive : false;
  }
}

function handleWorkerMessage(message: WorkerToMain): void {
  if (isStoryMessage(message)) {
    handleStoryMessage(message);
    return;
  }
  if (staleForOrigin(message)) return;
  const state = store();
  switch (message.type) {
    case "originReady":
      awaitingOriginReady = false;
      state.setTerrain(message.terrain);
      state.setOriginReady(message.preview);
      state.setConnection("ready");
      return;
    case "originFrame":
      state.applyOriginFrame(message.frame);
      refreshOrganism();
      return;
    case "originInspect":
      if (message.requestId !== originInspectWanted) return;
      originInspectInFlight = false;
      state.setOrganismDetail(message.detail);
      return;
    case "originTree":
      state.setOriginTree(message.tree);
      return;
    case "originField":
      state.setOriginField(message.field);
      return;
    case "terrain":
      state.setTerrain(message.terrain);
      state.setConnection("ready");
      if (state.mode === "local") cosmosController.worldReady();
      if (state.mode === "local" && message.terrain.map !== state.worldSettings.map) {
        state.setWorldSettings({ ...state.worldSettings, map: message.terrain.map, start: null });
      }
      return;
    case "frame":
      applyLocalFrame(message.frame);
      return;
    case "frameWire": {
      const frame = frameDecoder.decode(message.wire);
      if (frame === null) {
        post({ type: "frameResync" });
        return;
      }
      applyLocalFrame(frame);
      acknowledgeFrame(message.wire.seq);
      return;
    }
    case "inspect":
      inspectInFlight = false;
      state.setDetail(message.detail);
      return;
    case "commandLog": {
      const fragment = buildReplayFragment(message.config, message.log, message.tick, state.frame?.sim_version);
      const waiters = shareWaiters;
      shareWaiters = [];
      for (const resolve of waiters) resolve(fragment);
      return;
    }
    case "sealCheck":
      state.setSeal(message.imports);
      return;
    case "wasmProgress":
      state.setWasmProgress(message.loaded, message.total);
      return;
    case "chronicle": {
      const waiters = chronicleWaiters;
      chronicleWaiters = [];
      for (const resolve of waiters) resolve(message.entries);
      return;
    }
    case "arcs": {
      const waiter = arcWaiters.get(message.requestId);
      arcWaiters.delete(message.requestId);
      if (!waiter) return;
      if (message.error !== null) waiter.reject(new Error(message.error));
      else waiter.resolve(message.story);
      return;
    }
    case "capsule": {
      const waiter = capsuleWaiters.get(message.requestId);
      capsuleWaiters.delete(message.requestId);
      if (!waiter) return;
      if (message.text === null) waiter.reject(new Error(message.error ?? "This world has no time capsule yet: it has not reached an ending."));
      else waiter.resolve(message.text);
      return;
    }
    case "capsuleOpened":
      state.pushNotice(message.message, message.ok ? "calm" : "warning");
      return;
    case "forked":
      useLabStore.getState().addFork(message.slot, message.terrain, message.frame);
      useLabStore.getState().setForkError(null);
      return;
    case "forkFrame":
      useLabStore.getState().updateFork(message.slot, message.frame);
      return;
    case "forkDropped":
      useLabStore.getState().removeFork(message.slot);
      return;
    case "forkRunDone":
      useLabStore.getState().setForkRunning(false);
      return;
    case "forkError":
      useLabStore.getState().setForkError(message.message);
      return;
    case "cosmos":
    case "cosmosFrame":
    case "cosmosBodies":
    case "cosmosStars":
    case "eonsEntered":
    case "universeSummary":
      cosmosController.handle(message);
      return;
    case "error":
      if (state.terrain === null) {
        state.setConnection("error");
        state.setFatalError(message.message);
      } else {
        state.pushNotice(message.message);
      }
      return;
  }
}

function ensureWorker(): Worker {
  if (worker) return worker;
  const created = new Worker(new URL("./sim.worker.ts", import.meta.url), { type: "module", name: "civ-sim" });
  created.onmessage = (event: MessageEvent<WorkerToMain>) => handleWorkerMessage(event.data);
  created.onerror = (event: ErrorEvent) => {
    store().setConnection("error");
    store().setFatalError(`Simulation worker crashed: ${event.message || "unknown error"}`);
  };
  worker = created;
  frameDecoder.reset();
  created.postMessage({ type: "pace", intervalMs: framePace() } satisfies MainToWorker);
  void takeCivWasm().then((bytes) => {
    if (worker !== created) return;
    created.postMessage({ type: "wasmBytes", bytes } satisfies MainToWorker, bytes ? [bytes] : []);
  });
  return created;
}

function rejectAll<T>(waiters: Map<number, { resolve(value: T): void; reject(error: Error): void }>, message: string): void {
  for (const waiter of waiters.values()) waiter.reject(new Error(message));
  waiters.clear();
}

function stopWorker(): void {
  worker?.terminate();
  worker = null;
  shareWaiters = [];
  chronicleWaiters = [];
  rejectAll(arcWaiters, "The local world stopped.");
  rejectAll(capsuleWaiters, "The local world stopped.");
}

function workerRequest<T>(waiters: Map<number, { resolve(value: T): void; reject(error: Error): void }>, message: (requestId: number) => MainToWorker, what: string): Promise<T> {
  const target = worker;
  if (!target) return Promise.reject(new Error("No local world is running."));
  const requestId = ++requestCounter;
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => {
      waiters.delete(requestId);
      reject(new Error(`The simulation did not return its ${what}.`));
    }, 5000);
    waiters.set(requestId, {
      resolve: (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      reject: (error) => {
        clearTimeout(timeout);
        reject(error);
      },
    });
    target.postMessage(message(requestId));
  });
}

export function fetchWorldStory(): Promise<unknown> {
  const state = store();
  if (state.origin.active) return Promise.reject(new Error("Origin mode has no chronicle arcs."));
  if (state.mode === "live") return live ? live.story() : Promise.reject(new Error("Not connected to a server."));
  return workerRequest(arcWaiters, (requestId) => ({ type: "arcs", requestId }), "story");
}

function downloadJson(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadText(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function fetchChronicle(): Promise<ChronicleEntry[]> {
  const state = store();
  if (state.mode === "live") return live ? live.chronicle() : Promise.reject(new Error("Not connected to a server."));
  return requestLocalChronicle();
}

function requestLocalChronicle(): Promise<ChronicleEntry[]> {
  const target = worker;
  if (!target) return Promise.reject(new Error("No local world is running."));
  return new Promise<ChronicleEntry[]>((resolve, reject) => {
    const timeout = setTimeout(() => {
      chronicleWaiters = chronicleWaiters.filter((waiter) => waiter !== settle);
      reject(new Error("The simulation did not return its chronicle."));
    }, 5000);
    const settle = (entries: ChronicleEntry[]) => {
      clearTimeout(timeout);
      resolve(entries);
    };
    chronicleWaiters.push(settle);
    target.postMessage({ type: "chronicle" } satisfies MainToWorker);
  });
}

function stopLive(): void {
  liveAttempt += 1;
  live?.dispose();
  live = null;
  bindPollSender(null);
  usePollStore.getState().reset();
  playback.reset();
  if (playbackTimer !== null) clearInterval(playbackTimer);
  playbackTimer = null;
  if (rollTimer !== null) clearInterval(rollTimer);
  rollTimer = null;
  recapAsked = false;
}

function applyLiveFrame(frame: Frame): void {
  const state = store();
  state.applyFrame(frame);
  observeStoryFrame(frame);
  cosmosController.observeFrame(frame, frame.tick / TICKS_PER_YEAR);
  claimPendingCitizen(frame);
  refreshSelectedDetail();
  if (!recapAsked) {
    recapAsked = true;
    void loadRecap();
  }
}

function pumpPlayback(): void {
  if (!live) return;
  const frame = playback.take(performance.now());
  if (frame) applyLiveFrame(frame);
  store().setPlaybackBehind(playback.behind());
}

function claimPendingCitizen(frame: Frame): void {
  const wanted = store().pendingCitizen;
  if (wanted === null) return;
  const citizen = frame.citizens.find((entry) => entry.id === wanted);
  if (!citizen) {
    if (frame.citizens.length > 0 && frame.tick > 0) {
      store().setPendingCitizen(null);
      store().pushNotice(`Citizen #${wanted} is not in this world any more.`, "calm");
    }
    return;
  }
  store().setPendingCitizen(null);
  sim.select(citizen.id);
  store().focusOn(citizen.x, citizen.y, true);
  store().setFollowing(true);
}

async function refreshAgentRoll(connection: LiveConnection): Promise<void> {
  try {
    const roll = normalizeAgentRoll(await connection.agents());
    if (live === connection) store().setAgentRoll(roll);
  } catch {
    if (live === connection && store().agentRoll === null) store().setAgentRoll(null);
  }
}

async function loadRecap(): Promise<void> {
  const connection = live;
  if (!connection) return;
  let lines: string[] | null = null;
  try {
    lines = serverRecapLines(await connection.recap());
  } catch {
    lines = null;
  }
  let chronicle: ChronicleEntry[] = [];
  try {
    chronicle = await connection.chronicle();
  } catch {
    chronicle = [];
  }
  if (live !== connection) return;
  const frame = store().frame;
  if (!frame || (frame.tick < TICKS_PER_YEAR && chronicle.length === 0 && !lines)) return;
  store().setRecap(
    buildRecap(
      {
        tick: frame.tick,
        era: String(frame.stats.era),
        population: frame.stats.population,
        rung: frame.stats.escape_rung,
        settlements: frame.settlements.map((settlement) => ({ name: settlement.name, population: settlement.population })),
      },
      chronicle,
      lines,
    ),
  );
}

function refreshSelectedDetail(): void {
  const { selectedId, mode } = store();
  if (selectedId === null) return;
  const now = performance.now();
  if (inspectInFlight && now - lastInspectAt < INSPECT_TIMEOUT_MS) return;
  const interval = mode === "live" ? LIVE_INSPECT_INTERVAL_MS : LOCAL_INSPECT_INTERVAL_MS;
  if (now - lastInspectAt < interval) return;
  requestInspect(selectedId);
}

function requestInspect(citizenId: number): void {
  lastInspectAt = performance.now();
  inspectInFlight = true;
  const state = store();
  if (state.mode === "local") {
    post({ type: "inspect", id: citizenId });
    return;
  }
  const connection = live;
  if (!connection) {
    inspectInFlight = false;
    return;
  }
  connection
    .inspect(citizenId)
    .then((detail) => {
      if (live === connection) store().setDetail(detail);
    })
    .catch((error: unknown) => {
      if (live === connection) store().pushNotice(`Inspect failed: ${error instanceof Error ? error.message : String(error)}`);
    })
    .finally(() => {
      inspectInFlight = false;
    });
}

function connectLive(Connection: typeof LiveConnection, baseUrl: string): void {
  const connection = new Connection(baseUrl, {
    onTerrain: (terrain) => {
      if (live !== connection) return;
      resetLiveMoments();
      store().setTerrain(terrain);
    },
    onFrame: (frame) => {
      if (live !== connection) return;
      if ((frame as unknown as { first?: unknown }).first === true) store().markCatchUp(frame.events ?? []);
      playback.push(normalizeFrame(frame), performance.now());
      pumpPlayback();
    },
    onStatus: (status) => {
      if (live === connection) store().setConnection(status);
    },
    onError: (message) => {
      if (live === connection) store().pushNotice(message);
    },
    onNotice: (message) => {
      if (live === connection) store().pushNotice(message, "calm");
    },
    onAgents: (roll) => {
      if (live === connection) store().setAgentRoll(normalizeAgentRoll(roll));
    },
    onAgentNotice: (notice) => {
      if (live === connection) store().noteAgentNotice(notice);
    },
    onPoll: (message) => {
      if (live === connection) usePollStore.getState().receive(message);
    },
  });
  live = connection;
  bindPollSender((text) => live === connection && connection.sendVote(text));
  playback.reset();
  playback.setSpeed(store().playbackSpeed);
  playbackTimer = setInterval(pumpPlayback, PLAYBACK_PUMP_MS);
  rollTimer = setInterval(() => void refreshAgentRoll(connection), AGENT_ROLL_REFRESH_MS);
  void refreshAgentRoll(connection);
  void connection.start();
}

export const sim = {
  startLocal(seed: number = store().seed, settings: WorldSettings = store().worldSettings, saved: SavedVersion | null = null): void {
    stopLive();
    resetStory();
    pendingVersionCheck = saved !== null && saved.version !== null ? saved : null;
    useLabStore.getState().clearForks();
    const state = store();
    const clean = sanitizeSettings(settings);
    state.setMode("local");
    state.resetWorld();
    state.setSeed(seed);
    state.setWorldSettings(clean);
    state.setConnection("loading");
    const isFresh = worker === null;
    const target = ensureWorker();
    const config = worldConfig(seed, clean);
    target.postMessage({ type: isFresh ? "init" : "reset", config } satisfies MainToWorker);
    target.postMessage({ type: "speed", ticksPerSecond: state.speed } satisfies MainToWorker);
    target.postMessage({ type: state.playing ? "play" : "pause" } satisfies MainToWorker);
  },

  startOrigin(seed: number = store().seed, settings: OriginSettings = store().origin.settings): void {
    stopLive();
    resetStory();
    useLabStore.getState().clearForks();
    const state = store();
    const clean = sanitizeOriginSettings(settings);
    state.setMode("local");
    state.resetWorld();
    state.setSeed(seed);
    state.beginOrigin(clean);
    state.setConnection("loading");
    originInspectWanted = 0;
    originInspectInFlight = false;
    awaitingOriginReady = true;
    const target = ensureWorker();
    target.postMessage({ type: "originSpeed", ticksPerSecond: store().origin.speed } satisfies MainToWorker);
    target.postMessage({ type: "originInit", config: originConfig(seed, clean) } satisfies MainToWorker);
    target.postMessage({ type: state.playing ? "play" : "pause" } satisfies MainToWorker);
  },

  setOriginSpeed(ticksPerSecond: number): void {
    const state = store();
    if (state.mode !== "local" || !state.origin.active) return;
    state.setOriginSpeed(ticksPerSecond);
    post({ type: "originSpeed", ticksPerSecond });
    if (!state.playing) sim.play();
  },

  inspectOrganism(x: number, y: number): void {
    if (!store().origin.active) return;
    store().selectOrganism(x, y);
    requestOriginInspect(x, y);
  },

  clearOrganism(): void {
    originInspectWanted = 0;
    originInspectInFlight = false;
    store().clearOrganism();
  },

  setOriginFields(kind: FieldKind | null): void {
    if (!store().origin.active) return;
    store().setOriginFieldKind(kind);
    post({ type: "originFields", kind });
  },

  requestOriginTree(): void {
    if (store().origin.active) post({ type: "originTree" });
  },

  startReplay(link: ReplayLink): void {
    stopLive();
    resetStory();
    pendingVersionCheck = link.simVersion !== null ? { version: link.simVersion, what: link.savedAs ?? "This link" } : null;
    useLabStore.getState().clearForks();
    const state = store();
    const clean = sanitizeSettings(link.settings);
    state.setMode("local");
    state.resetWorld();
    state.setSeed(link.seed);
    state.setWorldSettings(clean);
    state.setConnection("loading");
    state.setPlaying(false);
    const isFresh = worker === null;
    const target = ensureWorker();
    if (isFresh) target.postMessage({ type: "speed", ticksPerSecond: state.speed } satisfies MainToWorker);
    target.postMessage({
      type: "replay",
      config: worldConfig(link.seed, clean),
      log: link.log,
      untilTick: link.tick,
    } satisfies MainToWorker);
    target.postMessage({ type: "pause" } satisfies MainToWorker);
  },

  shareLink(): Promise<string> {
    if (store().mode !== "local" || !worker) return Promise.reject(new Error("Share links exist only in Local mode."));
    const target = worker;
    return new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(() => {
        shareWaiters = shareWaiters.filter((waiter) => waiter !== settle);
        reject(new Error("The simulation did not return its command log."));
      }, 5000);
      const settle = (fragment: string) => {
        clearTimeout(timeout);
        const url = new URL(window.location.href);
        url.hash = fragment;
        resolve(url.href);
      };
      shareWaiters.push(settle);
      target.postMessage({ type: "commandLog" } satisfies MainToWorker);
    });
  },

  issueDirective(settlement: number | null, directive: Directive): void {
    sim.command({ type: "Directive", settlement, directive });
  },

  grantTech(tech: string): void {
    sim.command({ type: "GrantTech", tech });
  },

  setFirewall(value: number): void {
    sim.command({ type: "SetFirewall", value: clampInteger(value, 0, MAX_FIREWALL) });
  },

  async downloadChronicle(): Promise<void> {
    const state = store();
    const entries = state.mode === "live" && live ? await live.chronicle() : await requestLocalChronicle();
    const meta = {
      seed: state.mode === "local" ? state.seed : null,
      mode: state.frame?.stats.mode ?? (state.mode === "local" ? state.worldSettings.mode : null),
      scenario: state.mode === "local" ? state.worldSettings.scenario : null,
      ticksPerYear: TICKS_PER_YEAR,
      source: state.mode,
    } as const;
    downloadText(chronicleFileName(meta), chronicleToMarkdown(entries, meta));
  },

  async downloadCapsule(): Promise<void> {
    const state = store();
    if (state.mode !== "local" || state.origin.active) throw new Error("Time capsules are made by a world running in this tab.");
    const text = await workerRequest(capsuleWaiters, (requestId) => ({ type: "capsule", requestId }), "time capsule");
    let year = state.frame?.year ?? 0;
    try {
      const parsed = JSON.parse(text) as { year?: unknown };
      if (typeof parsed.year === "number") year = parsed.year;
    } catch {
      year = state.frame?.year ?? 0;
    }
    downloadJson(capsuleFileName(state.seed, year), text);
  },

  openCapsule(read: Extract<CapsuleRead, { ok: true }>): void {
    const state = store();
    if (state.mode !== "local" || state.origin.active || !worker) {
      state.pushNotice("A time capsule can be opened only in a world running in this tab.");
      return;
    }
    post({ type: "openCapsule", text: read.text, capsule: capsuleCommandSafe(read) ? read.capsule : null });
  },

  startLocalWithCapsule(seed: number, settings: WorldSettings, read: Extract<CapsuleRead, { ok: true }>): void {
    sim.startLocal(seed, settings);
    post({ type: "openCapsule", text: read.text, capsule: capsuleCommandSafe(read) ? read.capsule : null });
  },

  fork(): void {
    if (store().mode !== "local" || !worker) {
      useLabStore.getState().setForkError("Forks exist only in Local mode.");
      return;
    }
    post({ type: "fork" });
  },

  forkCommand(slot: ForkSlot, command: Command, label: string): void {
    post({ type: "forkCommand", slot, command });
    useLabStore.getState().noteApplied(slot, label);
  },

  forkRun(ticks: number): void {
    if (useLabStore.getState().forks.length === 0) return;
    useLabStore.getState().setForkRunning(true);
    post({ type: "forkRun", ticks });
  },

  forkDrop(slot: ForkSlot): void {
    post({ type: "forkDrop", slot });
  },

  startLive(url: string = store().liveUrl): void {
    let baseUrl: string;
    try {
      baseUrl = normalizeBaseUrl(url);
    } catch (error) {
      store().pushNotice(error instanceof Error ? error.message : String(error));
      return;
    }
    const refusal = liveUrlRefusal(LIVE_SERVER, baseUrl);
    if (refusal !== null) {
      store().pushNotice(refusal);
      return;
    }
    stopWorker();
    stopLive();
    resetStory();
    useLabStore.getState().clearForks();
    const state = store();
    state.setMode("live");
    state.resetWorld();
    state.setLiveUrl(baseUrl);
    state.setPlaying(false);
    state.setConnection("connecting");
    const attempt = liveAttempt;
    importWithRetry(() => import("./live"))
      .then((module) => {
        if (attempt === liveAttempt && store().mode === "live") connectLive(module.LiveConnection, baseUrl);
      })
      .catch((error: unknown) => {
        if (attempt !== liveAttempt) return;
        store().setConnection("error");
        store().pushNotice(`The live view could not load: ${error instanceof Error ? error.message : String(error)}`);
      });
  },

  setPlaybackSpeed(speed: PlaybackSpeed): void {
    playback.setSpeed(speed);
    store().setPlaybackSpeed(speed);
    pumpPlayback();
  },

  play(): void {
    if (store().mode !== "local") return;
    store().setPlaying(true);
    post({ type: "play" });
  },

  pause(): void {
    if (store().mode !== "local") return;
    store().setPlaying(false);
    post({ type: "pause" });
  },

  togglePlay(): void {
    if (store().playing) sim.pause();
    else sim.play();
  },

  setSpeed(speed: Speed, byUser = true): void {
    if (store().mode !== "local") return;
    if (speed === 0) {
      sim.pause();
      return;
    }
    store().setSpeed(speed, byUser);
    post({ type: "speed", ticksPerSecond: speed });
    if (!store().playing) sim.play();
  },

  step(n = 1): void {
    if (store().mode !== "local") return;
    if (store().playing) sim.pause();
    post({ type: "step", n });
  },

  command(command: Command): void {
    if (store().mode !== "local") return;
    if (currentWorldMode() === "Freedom" && !FREEDOM_COMMANDS.has(command.type)) {
      store().pushNotice("Freedom mode: only the Warden firewall can be changed.");
      return;
    }
    post({ type: "command", command });
  },

  setWeather(weather: Weather): void {
    sim.command({ type: "SetWeather", weather });
  },

  applyTool(tool: InfluenceTool, x: number, y: number, citizenId: number | null): boolean {
    switch (tool) {
      case "DropFood":
        sim.command({ type: "DropFood", x, y, amount: DROP_FOOD_AMOUNT });
        return true;
      case "Blight":
        sim.command({ type: "Blight", x, y, radius: BLIGHT_RADIUS });
        return true;
      case "SpawnCitizen":
        sim.command({ type: "SpawnCitizen", x, y });
        return true;
      case "Meteor":
        sim.command({ type: "Meteor", x, y });
        return true;
      case "Settle":
        store().setSettleTarget({ x, y });
        return true;
      case "Bless":
        if (citizenId === null) {
          store().pushNotice("Bless needs a citizen: click on one.");
          return false;
        }
        sim.command({ type: "Bless", citizen: citizenId });
        return true;
    }
  },

  select(citizenId: number | null): void {
    store().select(citizenId);
    if (citizenId !== null) requestInspect(citizenId);
  },

  dispose(): void {
    stopWorker();
    stopLive();
  },
};

if (import.meta.hot) {
  import.meta.hot.accept(() => {
    window.location.reload();
  });
}

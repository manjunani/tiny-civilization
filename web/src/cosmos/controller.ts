import type { CivEvent, Frame } from "../sim/types";
import { useCivStore } from "../store";
import { EONS_SPEEDS, type CosmosEvent, type CosmosMainToWorker, type CosmosWorkerToMain, type EonsLabWorkerToMain, type EonsSpeed } from "./contract";
import { cosmosEventTier } from "./banners";
import { SCALE_INFO, type ScaleView } from "./scale";
import { inEons, useCosmosStore } from "./store";

export const EONS_SLOW_FROM: EonsSpeed = 20;
export const EONS_SLOW_TO: EonsSpeed = 5;
export const EONS_SLOW_MS = 5000;

type Post = (message: CosmosMainToWorker) => void;

let post: Post | null = null;
let slowTimer: ReturnType<typeof setTimeout> | null = null;
let restoreTo: EonsSpeed | null = null;

export function bindCosmosPost(next: Post | null): void {
  post = next;
}

function send(message: CosmosMainToWorker): void {
  post?.(message);
}

export function asCivEvent(event: CosmosEvent): CivEvent {
  return { id: event.id, tick: event.turn, kind: event.kind, text: event.text, citizens: [], x: 0, y: 0 };
}

export function freshCosmosEvents(events: readonly CosmosEvent[], lastSeen: number): CosmosEvent[] {
  return events.filter((event) => event.id > lastSeen).sort((a, b) => a.id - b.id);
}

export function eonsSpeedForKey(key: string): EonsSpeed | null {
  const index = Number.parseInt(key, 10);
  if (!Number.isInteger(index) || String(index) !== key) return null;
  return EONS_SPEEDS[index - 1] ?? null;
}

function clearSlow(): void {
  if (slowTimer !== null) clearTimeout(slowTimer);
  slowTimer = null;
  restoreTo = null;
}

function slowForBanner(): void {
  const state = useCosmosStore.getState();
  if (!useCivStore.getState().playing || state.eonsSpeed < EONS_SLOW_FROM) {
    if (restoreTo === null) return;
  } else {
    restoreTo ??= state.eonsSpeed;
    cosmosController.setEonsSpeed(EONS_SLOW_TO, false);
  }
  if (slowTimer !== null) clearTimeout(slowTimer);
  slowTimer = setTimeout(() => {
    const target = restoreTo;
    clearSlow();
    if (target !== null && useCosmosStore.getState().eonsSpeed === EONS_SLOW_TO) cosmosController.setEonsSpeed(target, false);
  }, EONS_SLOW_MS);
}

function announce(events: readonly CosmosEvent[]): void {
  const cosmos = useCosmosStore.getState();
  const fresh = freshCosmosEvents(events, cosmos.lastEventId);
  if (fresh.length === 0) return;
  cosmos.markEventsSeen((fresh[fresh.length - 1] as CosmosEvent).id);
  useCivStore.getState().pushMoments(fresh.map(asCivEvent));
  if (fresh.some((event) => cosmosEventTier(event.kind) === 1)) slowForBanner();
}

export const cosmosController = {
  handle(message: CosmosWorkerToMain): void {
    const cosmos = useCosmosStore.getState();
    switch (message.type) {
      case "cosmos":
        cosmos.applyView(message.cosmos, message.preview);
        if (message.cosmos.phase === "Eons") announce(message.cosmos.events);
        return;
      case "cosmosFrame":
        cosmos.applyFrame(message.frame);
        if (inEons()) announce(message.frame.tail.events);
        return;
      case "cosmosBodies":
        cosmos.setBodies(message.bodies);
        return;
      case "cosmosStars":
        cosmos.setStars(message.stars);
        return;
      case "eonsEntered":
        cosmosController.requestSummary();
        return;
      case "universeSummary":
        cosmos.setSummary(message.summary, message.preview);
        return;
    }
  },

  observeFrame(frame: Frame, years: number): void {
    if (!frame.kardashev || inEons()) return;
    useCosmosStore.getState().observeEarth(frame.kardashev, years);
  },

  worldReady(): void {
    clearSlow();
    send({ type: "cosmos" });
  },

  refresh(): void {
    send({ type: "cosmos" });
  },

  ensureStatics(view: ScaleView): void {
    const state = useCosmosStore.getState();
    if (view === "system" && !state.bodies) send({ type: "cosmosStatic", kind: "bodies" });
    if (view === "galaxy" && !state.stars) send({ type: "cosmosStatic", kind: "stars" });
  },

  pickView(view: ScaleView): void {
    useCosmosStore.getState().dispatchScale({ type: "pick", view });
    const picked = useCosmosStore.getState().scale.view;
    cosmosController.ensureStatics(picked);
    if (SCALE_INFO[picked].tier >= 1) cosmosController.refresh();
    if (picked === "multiverse" && !useCosmosStore.getState().summary) cosmosController.requestSummary();
  },

  stepView(delta: 1 | -1): void {
    useCosmosStore.getState().dispatchScale({ type: "step", delta });
    cosmosController.ensureStatics(useCosmosStore.getState().scale.view);
  },

  enterEons(): void {
    if (useCivStore.getState().mode !== "local") return;
    send({ type: "enterEons" });
    send({ type: "eonsSpeed", turnsPerSecond: useCosmosStore.getState().eonsSpeed });
  },

  setEonsSpeed(speed: EonsSpeed, byUser = true): void {
    if (byUser) clearSlow();
    useCosmosStore.getState().setEonsSpeed(speed);
    send({ type: "eonsSpeed", turnsPerSecond: speed });
  },

  requestSummary(): void {
    send({ type: "universeSummary" });
  },

  applyLabMessage(message: EonsLabWorkerToMain): void {
    const cosmos = useCosmosStore.getState();
    switch (message.type) {
      case "eonsResult":
        if (message.runId !== cosmos.eonsRun.runId) return;
        cosmos.addUniverse(message.summary, message.preview);
        cosmos.countEonsResult(message.runId);
        return;
      case "eonsDone":
        cosmos.finishEonsRun(message.runId, null);
        return;
      case "eonsError":
        cosmos.finishEonsRun(message.runId, message.message);
        return;
    }
  },

  reset(): void {
    clearSlow();
    useCosmosStore.getState().reset();
  },
};

export function isCosmosMessage(message: { type: string }): message is CosmosWorkerToMain {
  return (
    message.type === "cosmos" ||
    message.type === "cosmosFrame" ||
    message.type === "cosmosBodies" ||
    message.type === "cosmosStars" ||
    message.type === "eonsEntered" ||
    message.type === "universeSummary"
  );
}

import { inEons } from "../cosmos/store";
import { eventFocus, populationCenter } from "../map/geo";
import { lastManualMove, mapApi } from "../map/mapApi";
import { sim, TICKS_PER_YEAR } from "../sim/controller";
import { hasLocation } from "../sim/eventTiers";
import type { CivEvent, Frame, Speed, TerrainView } from "../sim/types";
import { useCivStore } from "../store";
import { humanizeTitle } from "../story/chronicleText";
import { IDLE_GAP_MS, HOLD_MS, initialMachine, skipVerdict, stepDirector, type DirectorAction, type DirectorMachine } from "./core";
import { DramaLedger, dramaTag, eventDrama, type Hotspot, type Located } from "./drama";
import { useDirectorStore } from "./directorStore";

export const DIRECTOR_TICK_MS = 250;
export const SKIP_SPEED: Speed = 256;
const CAPTION_SETTLEMENT_TILES = 14;

type CivSnapshot = ReturnType<typeof useCivStore.getState>;

function wrapWidth(terrain: TerrainView | null): number | null {
  return terrain && terrain.map === "Earth" ? terrain.width : null;
}

function locate(event: CivEvent, frame: Frame | null, terrain: TerrainView | null): Located | null {
  const citizenId = event.citizens[0];
  const citizenHere = citizenId !== undefined && frame !== null && frame.citizens.some((citizen) => citizen.id === citizenId);
  if (!citizenHere && !hasLocation(event)) return null;
  return eventFocus(event, frame, terrain);
}

function nearestSettlementName(frame: Frame | null, terrain: TerrainView | null, x: number, y: number): string | null {
  if (!frame) return null;
  const width = wrapWidth(terrain);
  let best: { name: string; distance: number } | null = null;
  for (const settlement of frame.settlements) {
    let dx = Math.abs(settlement.x - x);
    if (width) dx = Math.min(dx, width - dx);
    const distance = Math.hypot(dx, settlement.y - y);
    if (distance <= CAPTION_SETTLEMENT_TILES && (!best || distance < best.distance)) best = { name: settlement.name, distance };
  }
  return best?.name ?? null;
}

export function captionTitle(kind: string, place: string | null, title: string | null = null): string {
  const what = title !== null && title.trim().length > 0 ? title.trim() : humanizeTitle(kind);
  return place ? `${place} · ${what}` : what;
}

function paused(state: CivSnapshot): boolean {
  return state.titleOpen || state.labOpen || state.storyOpen || state.tabletopOpen || state.origin.active || inEons() || state.frame === null;
}

export function startDirectorRuntime(): () => void {
  const civ = useCivStore.getState;
  const director = useDirectorStore.getState;
  let ledger = new DramaLedger(wrapWidth(civ().terrain));
  let machine: DirectorMachine = initialMachine(performance.now());
  let home: Located | null = null;
  let lastSelectionAt = Number.NEGATIVE_INFINITY;
  let captionTimer: ReturnType<typeof setTimeout> | null = null;
  let skip: { startTick: number; restore: Speed } | null = null;

  const clearCaptionTimer = () => {
    if (captionTimer !== null) clearTimeout(captionTimer);
    captionTimer = null;
  };

  const showHotspot = (hotspot: Hotspot) => {
    const state = civ();
    director().showCaption({
      title: captionTitle(hotspot.event.kind, nearestSettlementName(state.frame, state.terrain, hotspot.x, hotspot.y), typeof hotspot.event.title === "string" ? hotspot.event.title : null),
      text: hotspot.event.text,
      kind: dramaTag(hotspot.event) ?? hotspot.event.kind,
      x: hotspot.x,
      y: hotspot.y,
    });
  };

  const apply = (actions: readonly DirectorAction[]) => {
    for (const action of actions) {
      switch (action.type) {
        case "focus":
          clearCaptionTimer();
          civ().focusOn(action.x, action.y, true);
          director().setTarget({ x: action.x, y: action.y });
          break;
        case "caption":
          showHotspot(action.hotspot);
          break;
        case "clearCaption":
          director().clearCaption();
          break;
        case "return":
          civ().focusOn(action.x, action.y, true);
          director().setTarget(null);
          break;
      }
    }
  };

  const homeFor = (state: CivSnapshot): Located | null => home ?? (state.frame ? populationCenter(state.frame) : null);

  const tick = () => {
    const state = civ();
    const store = director();
    if (!store.directorOn || paused(state)) return;
    const now = performance.now();
    if (machine.phase === "idle" || machine.phase === "manual") home = mapApi.centerTile() ?? home;
    const step = stepDirector(machine, {
      now,
      hotspots: ledger.hotspots(now),
      lastManualMoveAt: Math.max(lastManualMove(), lastSelectionAt),
      following: state.following && state.selectedId !== null,
      home: homeFor(state),
    });
    machine = step.machine;
    apply(step.actions);
    if (store.phase !== machine.phase) store.setPhase(machine.phase);
  };

  const finishSkip = (reason: "spike" | "cap" | "cancel") => {
    const active = skip;
    skip = null;
    if (director().skipping) director().setSkipping(false);
    if (!active || reason === "cancel") return;
    if (civ().mode === "local" && civ().playing) sim.setSpeed(active.restore, false);
    if (reason === "cap") {
      civ().pushNotice("Five quiet years passed with nothing dramatic.", "calm");
      return;
    }
    const now = performance.now();
    const best = ledger.hotspots(now)[0];
    if (!best) return;
    if (director().directorOn) {
      machine = { ...machine, phase: "idle", since: now - IDLE_GAP_MS, visited: {} };
      tick();
      return;
    }
    civ().focusOn(best.x, best.y, true);
    showHotspot(best);
    clearCaptionTimer();
    captionTimer = setTimeout(() => director().clearCaption(), HOLD_MS);
  };

  const beginSkip = () => {
    const state = civ();
    if (state.mode !== "local" || state.connection !== "ready" || !state.frame || state.origin.active || inEons()) {
      director().setSkipping(false);
      return;
    }
    skip = { startTick: state.frame.tick, restore: state.speed };
    sim.setSpeed(SKIP_SPEED, false);
  };

  const onFresh = (events: readonly CivEvent[]) => {
    const state = civ();
    const now = performance.now();
    ledger.add(events, now, (event) => locate(event, state.frame, state.terrain));
    if (!skip || !state.frame) return;
    let peak = 0;
    let sum = 0;
    for (const event of events) {
      const value = eventDrama(event);
      peak = Math.max(peak, value);
      sum += value;
    }
    const verdict = skipVerdict({ startTick: skip.startTick, tick: state.frame.tick, ticksPerYear: TICKS_PER_YEAR, burst: Math.max(peak, sum * 0.5) });
    if (verdict !== "continue") finishSkip(verdict);
  };

  const unsubscribeCiv = useCivStore.subscribe((state, previous) => {
    if (state.terrain !== previous.terrain) {
      ledger = new DramaLedger(wrapWidth(state.terrain));
      machine = initialMachine(performance.now());
      home = null;
      if (skip) finishSkip("cancel");
    }
    if (state.fresh !== previous.fresh && state.fresh.events.length > 0) onFresh(state.fresh.events);
    if ((state.selectedId !== previous.selectedId && state.selectedId !== null) || (state.selectedSettlement !== previous.selectedSettlement && state.selectedSettlement !== null)) {
      lastSelectionAt = performance.now();
    }
    if (skip) {
      const userSpeed = state.speedChange !== previous.speedChange && state.speedChange.byUser;
      if (userSpeed || (previous.playing && !state.playing) || state.mode !== previous.mode) finishSkip("cancel");
    }
  });

  const unsubscribeDirector = useDirectorStore.subscribe((state, previous) => {
    if (state.skipping && !previous.skipping && !skip) beginSkip();
    if (!state.skipping && previous.skipping && skip) {
      const restore = skip.restore;
      skip = null;
      if (civ().mode === "local" && civ().playing) sim.setSpeed(restore, false);
    }
    if (!state.directorOn && previous.directorOn) {
      machine = initialMachine(performance.now());
      clearCaptionTimer();
      director().clearCaption();
    }
  });

  if (director().skipping) beginSkip();
  const timer = setInterval(tick, DIRECTOR_TICK_MS);

  return () => {
    clearInterval(timer);
    unsubscribeCiv();
    unsubscribeDirector();
    const captionLingers = captionTimer !== null;
    if (skip) {
      const restore = skip.restore;
      skip = null;
      if (civ().mode === "local" && civ().playing) sim.setSpeed(restore, false);
    }
    if (director().skipping) director().setSkipping(false);
    if (!captionLingers) director().clearCaption();
    director().setPhase("idle");
    director().setTarget(null);
  };
}

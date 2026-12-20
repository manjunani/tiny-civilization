import { useCivStore } from "../store";
import { achievementById, createTracker, observe, type Unlock } from "./achievements";
import { nextProgress, utcDateKey } from "./daily";
import { DEFAULT_RING_LIMITS, SnapshotRing, type RingLimits } from "./snapshots";
import { useToyboxStore } from "./toyboxStore";

const LOCAL_RING_LIMITS: RingLimits = { maxSnapshots: 1, maxBytes: 512 * 1024, minGapTicks: 720, maxChanges: 20_000 };

const ring = new SnapshotRing(DEFAULT_RING_LIMITS);
let tracker = createTracker();

export function toyboxRing(): SnapshotRing {
  return ring;
}

function limitsFor(mode: "local" | "live"): RingLimits {
  return mode === "live" ? DEFAULT_RING_LIMITS : LOCAL_RING_LIMITS;
}

function unlock(ids: readonly string[]): void {
  if (ids.length === 0) return;
  const civ = useCivStore.getState();
  const toybox = useToyboxStore.getState();
  const known = new Set(toybox.unlocks.map((entry) => entry.id));
  const fresh: Unlock[] = [];
  for (const id of ids) {
    if (known.has(id)) continue;
    fresh.push({
      id,
      year: Math.max(1, Math.floor(civ.frame?.year ?? 1)),
      seed: civ.mode === "local" ? civ.seed : null,
      on: utcDateKey(new Date()),
    });
  }
  if (fresh.length === 0) return;
  toybox.setUnlocks(toybox.unlocks.concat(fresh));
  for (const entry of fresh) {
    const definition = achievementById(entry.id);
    if (definition) civ.pushNotice(`Badge earned: ${definition.title}. ${definition.text}`, "calm");
  }
}

function trackDaily(): void {
  const civ = useCivStore.getState();
  const toybox = useToyboxStore.getState();
  const run = toybox.daily;
  if (!run || !civ.frame || civ.mode !== "local" || civ.seed !== run.challenge.seed) return;
  const progress = nextProgress(run.progress, run.challenge.goal, civ.frame);
  if (progress === run.progress) return;
  toybox.setDaily({ ...run, progress });
  civ.pushNotice(
    progress.state === "met" ? `Daily challenge done in year ${progress.year}. Save the result card from the Toybox.` : `Daily challenge missed in year ${progress.year}.`,
    "calm",
  );
}

export function startToybox(): () => void {
  const initial = useCivStore.getState();
  if (initial.terrain) {
    ring.configure(limitsFor(initial.mode));
    ring.setTerrain(initial.terrain.width, initial.terrain.height, initial.terrain.tiles);
  }
  return useCivStore.subscribe((state, previous) => {
    if (state.terrain !== previous.terrain || state.mode !== previous.mode) {
      ring.configure(limitsFor(state.mode));
      if (state.terrain) ring.setTerrain(state.terrain.width, state.terrain.height, state.terrain.tiles);
      else ring.reset();
    }
    if (state.frame === previous.frame) return;
    if (!state.frame) {
      tracker = createTracker();
      return;
    }
    if (state.origin.active) return;
    ring.observe(state.frame);
    if (state.titleOpen) return;
    const fresh = state.fresh.nonce !== previous.fresh.nonce ? state.fresh.events : [];
    unlock(observe(tracker, { frame: state.frame, fresh, watched: state.selectedId }));
    trackDaily();
  });
}

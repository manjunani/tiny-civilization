import { inEons } from "../cosmos/store";
import { lastManualMove } from "../map/mapApi";
import { eventFocus } from "../map/geo";
import { useCivStore } from "../store";
import { sim } from "./controller";
import { eventDrama } from "../director/drama";
import type { CivEvent } from "./types";
import { useDirectorStore } from "../director/directorStore";
import { bannerReaction, freshDirectorMemory, rarestBannerKind, shouldRestore, SLOW_MOTION_MS, slowMotionReaction, slowMotionTrigger } from "./directorRules";
import { AUTO_SLOW_MS } from "./eventTiers";
import type { PlaySpeed } from "./time";

let slowTimer: ReturnType<typeof setTimeout> | null = null;
let restoreSpeed: PlaySpeed | null = null;
let slowedTo: PlaySpeed | null = null;
let userTouched = false;
const memory = freshDirectorMemory();

function clearSlow(): void {
  if (slowTimer !== null) clearTimeout(slowTimer);
  slowTimer = null;
  restoreSpeed = null;
  slowedTo = null;
  userTouched = false;
}

function scheduleRestore(delayMs: number = AUTO_SLOW_MS): void {
  if (slowTimer !== null) clearTimeout(slowTimer);
  slowTimer = setTimeout(() => {
    const current = useCivStore.getState();
    const target = restoreSpeed;
    const restore = shouldRestore({ userTouched, mode: current.mode, playing: current.playing, speed: current.speed, slowedTo, restoreTo: target });
    clearSlow();
    if (restore && target !== null) sim.setSpeed(target, false);
  }, delayMs);
}

function slowTo(speed: PlaySpeed): void {
  const state = useCivStore.getState();
  if (restoreSpeed === null) {
    restoreSpeed = state.speed;
    userTouched = false;
  }
  slowedTo = speed;
  sim.setSpeed(speed, false);
}

function reactToFresh(events: readonly CivEvent[]): boolean {
  const state = useCivStore.getState();
  if (state.titleOpen || state.labOpen || state.storyOpen || inEons() || state.origin.active) return false;
  const director = useDirectorStore.getState();
  const now = performance.now();
  const context = { mode: state.mode, playing: state.playing, speed: state.speed, enabled: director.slowMotion, skipping: director.skipping, now, lastSlowAt: memory.lastSlowMotionAt, lastUserSpeedAt: memory.lastUserSpeedAt };
  const target = slowMotionReaction(context, true);
  if (target === null || userTouched || !slowMotionTrigger(events, eventDrama)) return false;
  memory.lastSlowMotionAt = now;
  slowTo(target);
  scheduleRestore(SLOW_MOTION_MS);
  return true;
}

export function startDirector(): () => void {
  const unsubscribe = useCivStore.subscribe((state, previous) => {
    if (state.speedChange !== previous.speedChange && state.speedChange.byUser) {
      memory.lastUserSpeedAt = performance.now();
      if (restoreSpeed !== null) userTouched = true;
    }
    if (state.playing !== previous.playing && restoreSpeed !== null) userTouched = true;
    if (state.mode !== previous.mode || state.terrain !== previous.terrain) clearSlow();
    const slowedForMoment = state.fresh !== previous.fresh && state.fresh.shown.length > 0 && reactToFresh(state.fresh.shown);
    if (state.banners === previous.banners || state.banners.length === 0) return;
    const latest = state.banners[state.banners.length - 1];
    const before = previous.banners[previous.banners.length - 1];
    if (!latest || latest.nonce === before?.nonce) return;
    const beforeNonce = before?.nonce ?? Number.NEGATIVE_INFINITY;
    const added = state.banners.filter((banner) => banner.nonce > beforeNonce).map((banner) => banner.event);
    if (state.titleOpen || state.labOpen || state.storyOpen || inEons()) return;
    const reaction = bannerReaction({
      mode: state.mode,
      playing: state.playing,
      speed: state.speed,
      following: state.following,
      now: performance.now(),
      lastManualMoveAt: lastManualMove(),
      kind: rarestBannerKind(added),
      lastAutoSlowAt: memory.lastAutoSlowAt,
      lastUserSpeedAt: memory.lastUserSpeedAt,
    });
    if (reaction.moveCamera && !useDirectorStore.getState().directorOn) {
      const focus = eventFocus(latest.event, state.frame, state.terrain);
      state.focusOn(focus.x, focus.y, true);
    }
    if (slowedForMoment || useDirectorStore.getState().skipping) return;
    if (reaction.slowTo !== null && !userTouched) {
      memory.lastAutoSlowAt = performance.now();
      slowTo(reaction.slowTo);
      scheduleRestore();
    } else if (restoreSpeed !== null && !userTouched) {
      scheduleRestore();
    }
  });
  return () => {
    unsubscribe();
    clearSlow();
  };
}

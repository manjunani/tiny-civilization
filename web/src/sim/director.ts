import { inEons } from "../cosmos/store";
import { lastManualMove } from "../map/mapApi";
import { eventFocus } from "../map/geo";
import { useCivStore } from "../store";
import { sim } from "./controller";
import { bannerReaction, shouldRestore } from "./directorRules";
import { AUTO_SLOW_MS } from "./eventTiers";
import type { PlaySpeed } from "./time";

let slowTimer: ReturnType<typeof setTimeout> | null = null;
let restoreSpeed: PlaySpeed | null = null;
let slowedTo: PlaySpeed | null = null;
let userTouched = false;

function clearSlow(): void {
  if (slowTimer !== null) clearTimeout(slowTimer);
  slowTimer = null;
  restoreSpeed = null;
  slowedTo = null;
  userTouched = false;
}

function scheduleRestore(): void {
  if (slowTimer !== null) clearTimeout(slowTimer);
  slowTimer = setTimeout(() => {
    const current = useCivStore.getState();
    const target = restoreSpeed;
    const restore = shouldRestore({ userTouched, mode: current.mode, playing: current.playing, speed: current.speed, slowedTo, restoreTo: target });
    clearSlow();
    if (restore && target !== null) sim.setSpeed(target, false);
  }, AUTO_SLOW_MS);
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

export function startDirector(): () => void {
  const unsubscribe = useCivStore.subscribe((state, previous) => {
    if (state.speedChange !== previous.speedChange && state.speedChange.byUser && restoreSpeed !== null) userTouched = true;
    if (state.playing !== previous.playing && restoreSpeed !== null) userTouched = true;
    if (state.mode !== previous.mode || state.terrain !== previous.terrain) clearSlow();
    if (state.banners === previous.banners || state.banners.length === 0) return;
    const latest = state.banners[state.banners.length - 1];
    const before = previous.banners[previous.banners.length - 1];
    if (!latest || latest.nonce === before?.nonce) return;
    if (state.titleOpen || state.labOpen || state.storyOpen || inEons()) return;
    const reaction = bannerReaction({
      mode: state.mode,
      playing: state.playing,
      speed: state.speed,
      following: state.following,
      now: performance.now(),
      lastManualMoveAt: lastManualMove(),
    });
    if (reaction.moveCamera) {
      const focus = eventFocus(latest.event, state.frame, state.terrain);
      state.focusOn(focus.x, focus.y, true);
    }
    if (reaction.slowTo !== null && !userTouched) {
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

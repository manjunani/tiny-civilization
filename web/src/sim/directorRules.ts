import type { PlaySpeed } from "./time";

export const MANUAL_CAMERA_QUIET_MS = 10_000;
export const SLOW_FROM_SPEED = 64;
export const SLOW_TO_SPEED: PlaySpeed = 16;

export interface BannerContext {
  mode: "local" | "live";
  playing: boolean;
  speed: number;
  following: boolean;
  now: number;
  lastManualMoveAt: number;
}

export interface BannerReaction {
  moveCamera: boolean;
  slowTo: PlaySpeed | null;
}

export function bannerReaction(context: BannerContext): BannerReaction {
  const quietCamera = context.now - context.lastManualMoveAt >= MANUAL_CAMERA_QUIET_MS;
  const slows = context.mode === "local" && context.playing && context.speed >= SLOW_FROM_SPEED;
  return { moveCamera: !context.following && quietCamera, slowTo: slows ? SLOW_TO_SPEED : null };
}

export interface RestoreContext {
  userTouched: boolean;
  mode: "local" | "live";
  playing: boolean;
  speed: number;
  slowedTo: number | null;
  restoreTo: number | null;
}

export function shouldRestore(context: RestoreContext): boolean {
  if (context.userTouched || context.restoreTo === null || context.slowedTo === null) return false;
  return context.mode === "local" && context.playing && context.speed === context.slowedTo;
}

export const SLOW_MOTION_FROM_SPEED = 16;
export const SLOW_MOTION_SPEED: PlaySpeed = 1;
export const SLOW_MOTION_MS = 2500;
export const SLOW_MOTION_COOLDOWN_MS = 20_000;
export const SLOW_MOTION_DRAMA = 8;

const SLOW_MOTION_KINDS = new Set(["Death", "Discovery"]);

export interface SlowMotionContext {
  mode: "local" | "live";
  playing: boolean;
  speed: number;
  enabled: boolean;
  skipping: boolean;
  now: number;
  lastSlowAt: number;
}

export function slowMotionTrigger<T extends { kind: string }>(events: readonly T[], weigh: (event: T) => number): boolean {
  return events.some((event) => SLOW_MOTION_KINDS.has(event.kind) || weigh(event) >= SLOW_MOTION_DRAMA);
}

export function slowMotionReaction(context: SlowMotionContext, triggered: boolean): PlaySpeed | null {
  if (!triggered || !context.enabled || context.skipping) return null;
  if (context.mode !== "local" || !context.playing || context.speed < SLOW_MOTION_FROM_SPEED) return null;
  if (context.now - context.lastSlowAt < SLOW_MOTION_COOLDOWN_MS) return null;
  return SLOW_MOTION_SPEED;
}

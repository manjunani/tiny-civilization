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

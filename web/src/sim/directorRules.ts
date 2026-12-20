import type { PlaySpeed } from "./time";

export const MANUAL_CAMERA_QUIET_MS = 10_000;
export const SLOW_FROM_SPEED = 64;
export const SLOW_TO_SPEED: PlaySpeed = 16;
export const AUTO_SLOW_COOLDOWN_MS = 60_000;
export const USER_SPEED_RESPECT_MS = 60_000;

export const RARE_SLOW_KINDS: ReadonlySet<string> = new Set(["EraReached", "RungReached", "Escape", "Ending", "Singularity"]);

export interface BannerContext {
  mode: "local" | "live";
  playing: boolean;
  speed: number;
  following: boolean;
  now: number;
  lastManualMoveAt: number;
  kind?: string;
  lastAutoSlowAt?: number;
  lastUserSpeedAt?: number;
}

export interface BannerReaction {
  moveCamera: boolean;
  slowTo: PlaySpeed | null;
}

export function rareEnoughToSlow(context: BannerContext): boolean {
  if (context.kind === undefined || !RARE_SLOW_KINDS.has(context.kind)) return false;
  if (context.now - (context.lastAutoSlowAt ?? Number.NEGATIVE_INFINITY) < AUTO_SLOW_COOLDOWN_MS) return false;
  return context.now - (context.lastUserSpeedAt ?? Number.NEGATIVE_INFINITY) >= USER_SPEED_RESPECT_MS;
}

export function bannerReaction(context: BannerContext): BannerReaction {
  const quietCamera = context.now - context.lastManualMoveAt >= MANUAL_CAMERA_QUIET_MS;
  const slows = context.mode === "local" && context.playing && context.speed >= SLOW_FROM_SPEED && rareEnoughToSlow(context);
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
  lastUserSpeedAt?: number;
}

export function slowMotionTrigger<T extends { kind: string }>(events: readonly T[], weigh: (event: T) => number): boolean {
  return events.some((event) => SLOW_MOTION_KINDS.has(event.kind) || weigh(event) >= SLOW_MOTION_DRAMA);
}

export function slowMotionReaction(context: SlowMotionContext, triggered: boolean): PlaySpeed | null {
  if (!triggered || !context.enabled || context.skipping) return null;
  if (context.mode !== "local" || !context.playing || context.speed < SLOW_MOTION_FROM_SPEED || context.speed >= SLOW_FROM_SPEED) return null;
  if (context.now - context.lastSlowAt < SLOW_MOTION_COOLDOWN_MS) return null;
  if (context.now - (context.lastUserSpeedAt ?? Number.NEGATIVE_INFINITY) < USER_SPEED_RESPECT_MS) return null;
  return SLOW_MOTION_SPEED;
}

export interface DirectorMemory {
  lastSlowMotionAt: number;
  lastAutoSlowAt: number;
  lastUserSpeedAt: number;
}

export function freshDirectorMemory(): DirectorMemory {
  return { lastSlowMotionAt: Number.NEGATIVE_INFINITY, lastAutoSlowAt: Number.NEGATIVE_INFINITY, lastUserSpeedAt: Number.NEGATIVE_INFINITY };
}

export function rarestBannerKind<T extends { kind: string }>(events: readonly T[]): string | undefined {
  for (const event of events) if (RARE_SLOW_KINDS.has(event.kind)) return event.kind;
  return events[events.length - 1]?.kind;
}

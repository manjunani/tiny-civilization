import { FAST_SPEED_THRESHOLD, MAX_TOASTS } from "../sim/eventTiers";

export interface LaneInput<T> {
  bannerShowing: boolean;
  speed: number;
  playing: boolean;
  toasts: readonly T[];
}

export type LaneView<T> = { kind: "banner" } | { kind: "ticker"; item: T } | { kind: "toasts"; items: T[] } | { kind: "empty" };

export function tickerMode(speed: number, playing: boolean): boolean {
  return playing && speed >= FAST_SPEED_THRESHOLD;
}

export function laneView<T>(input: LaneInput<T>): LaneView<T> {
  if (input.bannerShowing) return { kind: "banner" };
  if (input.toasts.length === 0) return { kind: "empty" };
  if (tickerMode(input.speed, input.playing)) return { kind: "ticker", item: input.toasts[input.toasts.length - 1] as T };
  return { kind: "toasts", items: input.toasts.slice(-MAX_TOASTS) };
}

export function remainingAfterPause(totalMs: number, startedAt: number, pausedAt: number, alreadyElapsed = 0): number {
  return Math.max(0, totalMs - alreadyElapsed - Math.max(0, pausedAt - startedAt));
}

export const DRAWER_WIDTH_PX = 340;
export const DRAWER_GAP_PX = 12;
export const SHEET_LAYOUT_MAX_PX = 1000;
export const SHEET_MAX_PX = 440;

export function drawerFocusOffset(view: { width: number; height: number }, drawerOpen: boolean): { x: number; y: number } {
  if (!drawerOpen) return { x: 0, y: 0 };
  if (view.width <= SHEET_LAYOUT_MAX_PX) return { x: 0, y: -Math.min(view.height * 0.52, SHEET_MAX_PX) / 2 };
  return { x: -(DRAWER_WIDTH_PX + DRAWER_GAP_PX) / 2, y: 0 };
}

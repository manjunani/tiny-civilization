import { EONS_SPEEDS } from "../cosmos/contract";

export type DetentKind = "pause" | "speed" | "eons" | "enterEons";

export interface Detent {
  label: string;
  speed: number;
  kind: DetentKind;
  confirm?: boolean;
}

export type DialMode = "human" | "origin" | "eonsReady" | "eons";

export const DIAL_SWEEP_DEGREES = 240;

const PAUSE_DETENT: Detent = { label: "Pause", speed: 0, kind: "pause" };

export const HUMAN_DETENTS: readonly Detent[] = [
  PAUSE_DETENT,
  { label: "Live", speed: 1, kind: "speed" },
  { label: "Days", speed: 16, kind: "speed" },
  { label: "Years", speed: 64, kind: "speed" },
  { label: "Ages", speed: 256, kind: "speed" },
];

export const ORIGIN_DETENTS: readonly Detent[] = [...HUMAN_DETENTS, { label: "Epochs", speed: 2000, kind: "speed" }];

export const ENTER_EONS_DETENT: Detent = { label: "Eons", speed: 0, kind: "enterEons", confirm: true };

export const EONS_READY_DETENTS: readonly Detent[] = [...HUMAN_DETENTS, ENTER_EONS_DETENT];

export function eonsDetentLabel(turnsPerSecond: number): string {
  return `${turnsPerSecond} turn${turnsPerSecond === 1 ? "" : "s"}/s`;
}

export const EONS_DETENTS: readonly Detent[] = [PAUSE_DETENT, ...EONS_SPEEDS.map((speed): Detent => ({ label: eonsDetentLabel(speed), speed, kind: "eons" }))];

export function detentsFor(origin: boolean): readonly Detent[] {
  return origin ? ORIGIN_DETENTS : HUMAN_DETENTS;
}

export interface DialModeInput {
  origin: boolean;
  eons: boolean;
  eonsReady: boolean;
}

export function dialModeFor(input: DialModeInput): DialMode {
  if (input.origin) return "origin";
  if (input.eons) return "eons";
  return input.eonsReady ? "eonsReady" : "human";
}

export function dialDetents(mode: DialMode): readonly Detent[] {
  switch (mode) {
    case "origin":
      return ORIGIN_DETENTS;
    case "eons":
      return EONS_DETENTS;
    case "eonsReady":
      return EONS_READY_DETENTS;
    default:
      return HUMAN_DETENTS;
  }
}

export function detentAngle(index: number, count: number, sweep = DIAL_SWEEP_DEGREES): number {
  if (count <= 1) return 0;
  const clamped = Math.min(count - 1, Math.max(0, Math.round(index)));
  return -sweep / 2 + (sweep * clamped) / (count - 1);
}

export function detentAtAngle(angle: number, count: number, sweep = DIAL_SWEEP_DEGREES): number {
  if (count <= 1 || !Number.isFinite(angle)) return 0;
  const step = sweep / (count - 1);
  const index = Math.round((angle + sweep / 2) / step);
  return Math.min(count - 1, Math.max(0, index));
}

function isRunningDetent(detent: Detent): boolean {
  return detent.kind === "speed" || detent.kind === "eons";
}

export function detentForState(detents: readonly Detent[], speed: number, playing: boolean): number {
  const pause = detents.findIndex((detent) => detent.kind === "pause");
  if (!playing) return Math.max(0, pause);
  let best = -1;
  let bestGap = Number.POSITIVE_INFINITY;
  detents.forEach((detent, index) => {
    if (!isRunningDetent(detent)) return;
    const gap = Math.abs(Math.log2(detent.speed) - Math.log2(Math.max(1, speed)));
    if (gap < bestGap) {
      best = index;
      bestGap = gap;
    }
  });
  return best < 0 ? Math.max(0, pause) : best;
}

export function stepDetent(index: number, delta: number, count: number): number {
  return Math.min(count - 1, Math.max(0, index + delta));
}

export function crossedDetents(fromAngle: number, toAngle: number, count: number, sweep = DIAL_SWEEP_DEGREES): number {
  return Math.abs(detentAtAngle(toAngle, count, sweep) - detentAtAngle(fromAngle, count, sweep));
}

export function pointerAngle(centerX: number, centerY: number, pointerX: number, pointerY: number): number {
  return (Math.atan2(pointerX - centerX, centerY - pointerY) * 180) / Math.PI;
}

export function wrapDegrees(angle: number): number {
  const wrapped = (((angle + 180) % 360) + 360) % 360;
  return wrapped - 180;
}

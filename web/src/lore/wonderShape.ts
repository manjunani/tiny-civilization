import type { WonderKind, WonderPhase } from "../sim/types";

export interface WonderShape {
  width: number;
  height: number;
  fullHeight: number;
  built: number;
  stones: number;
  scaffold: boolean;
  complete: boolean;
  ruined: boolean;
  glow: boolean;
}

interface KindSize {
  width: number;
  height: number;
  stones: number;
}

export const WONDER_SIZES: Readonly<Record<WonderKind, KindSize>> = {
  GreatGranary: { width: 1.9, height: 1.3, stones: 0 },
  StoneCircle: { width: 2.2, height: 0.8, stones: 9 },
  Lighthouse: { width: 1.0, height: 2.8, stones: 0 },
  Library: { width: 1.7, height: 1.5, stones: 0 },
};

const PHASE_RANGES: Readonly<Record<WonderPhase, readonly [number, number]>> = {
  Foundations: [0.06, 1 / 3],
  Rising: [1 / 3, 2 / 3],
  Crowning: [2 / 3, 0.97],
  Complete: [1, 1],
  Ruin: [0.42, 0.42],
};

export const RUIN_HEIGHT = 0.42;

export function builtFraction(phase: WonderPhase, progress: number): number {
  const [low, high] = PHASE_RANGES[phase];
  const share = Number.isFinite(progress) ? Math.min(100, Math.max(0, progress)) / 100 : low;
  return Math.min(high, Math.max(low, share));
}

export function wonderShape(kind: WonderKind, phase: WonderPhase, progress: number, tilePx: number): WonderShape {
  const size = WONDER_SIZES[kind];
  const built = builtFraction(phase, progress);
  const width = size.width * tilePx;
  const fullHeight = size.height * tilePx;
  const complete = phase === "Complete";
  const ruined = phase === "Ruin";
  return {
    width,
    height: Math.max(1, fullHeight * built),
    fullHeight,
    built,
    stones: size.stones === 0 ? 0 : ruined ? Math.max(1, Math.floor(size.stones * 0.4)) : Math.max(1, Math.round(size.stones * built)),
    scaffold: !complete && !ruined,
    complete,
    ruined,
    glow: complete && kind === "Lighthouse",
  };
}

export function ringPoints(count: number, radius: number, cx: number, cy: number, missing: number = 0): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  const total = Math.max(1, count + missing);
  for (let index = 0; index < count; index += 1) {
    const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
    points.push({ x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius * 0.55 });
  }
  return points;
}

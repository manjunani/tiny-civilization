import type { Rivalry } from "../sim/types";

export const MAX_RIVALRY_LINES = 8;
export const RIVALRY_SCORE_FULL = 100;

export interface Point {
  x: number;
  y: number;
}

export interface RivalryLine {
  a: number;
  b: number;
  from: Point;
  to: Point;
  strength: number;
  focus: boolean;
}

export interface RivalryLineOptions {
  near: boolean;
  selectedId: number | null;
  wrapWidth: number;
  max?: number;
}

export function rivalryStrength(score: number): number {
  if (!Number.isFinite(score)) return 0.3;
  return Math.min(1, Math.max(0.3, Math.abs(score) / RIVALRY_SCORE_FULL));
}

function nearestCopy(from: Point, to: Point, wrapWidth: number): Point {
  if (!(wrapWidth > 0)) return to;
  const dx = to.x - from.x;
  return { x: to.x - Math.round(dx / wrapWidth) * wrapWidth, y: to.y };
}

export function selectRivalryLines(rivalries: readonly Rivalry[], positionOf: (id: number) => Point | null, options: RivalryLineOptions): RivalryLine[] {
  if (!options.near || rivalries.length === 0) return [];
  const limit = Math.max(0, options.max ?? MAX_RIVALRY_LINES);
  const seen = new Set<string>();
  const candidates: { rivalry: Rivalry; from: Point; to: Point; focus: boolean }[] = [];
  for (const rivalry of rivalries) {
    const key = rivalry.a < rivalry.b ? `${rivalry.a}-${rivalry.b}` : `${rivalry.b}-${rivalry.a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const from = positionOf(rivalry.a);
    const to = positionOf(rivalry.b);
    if (from === null || to === null) continue;
    const focus = options.selectedId !== null && (rivalry.a === options.selectedId || rivalry.b === options.selectedId);
    candidates.push({ rivalry, from, to: nearestCopy(from, to, options.wrapWidth), focus });
  }
  candidates.sort((left, right) => Number(right.focus) - Number(left.focus) || Math.abs(right.rivalry.score) - Math.abs(left.rivalry.score) || left.rivalry.a - right.rivalry.a);
  return candidates.slice(0, limit).map((entry) => ({
    a: entry.rivalry.a,
    b: entry.rivalry.b,
    from: entry.from,
    to: entry.to,
    strength: rivalryStrength(entry.rivalry.score),
    focus: entry.focus,
  }));
}

export function rivalsOf(rivalries: readonly Rivalry[], citizen: number): Rivalry[] {
  return rivalries.filter((rivalry) => rivalry.a === citizen || rivalry.b === citizen);
}

export function otherSide(rivalry: Rivalry, citizen: number): number {
  return rivalry.a === citizen ? rivalry.b : rivalry.a;
}

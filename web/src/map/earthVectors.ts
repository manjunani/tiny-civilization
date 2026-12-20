import type { EarthLine } from "./earthAssets";

export interface StrokePiece {
  points: Float32Array;
  closed: boolean;
}

export interface ClipRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function clipSegment(x0: number, y0: number, x1: number, y1: number, rect: ClipRect): [number, number] | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const edges: ReadonlyArray<readonly [number, number]> = [
    [-dx, x0 - rect.left],
    [dx, rect.right - x0],
    [-dy, y0 - rect.top],
    [dy, rect.bottom - y0],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return null;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return null;
      if (r < t1) t1 = r;
    }
  }
  return t0 <= t1 ? [t0, t1] : null;
}

export function clipPolyline(points: ArrayLike<number>, closed: boolean, rect: ClipRect, offsetX = 0): StrokePiece[] {
  const count = Math.floor(points.length / 2);
  if (count < 2) return [];
  const segments = closed ? count : count - 1;
  const pieces: number[][] = [];
  let current: number[] | null = null;
  let clipped = false;
  let firstStartsAtVertex = false;
  let lastEndsAtVertex = false;
  for (let index = 0; index < segments; index += 1) {
    const next = (index + 1) % count;
    const x0 = (points[index * 2] as number) + offsetX;
    const y0 = points[index * 2 + 1] as number;
    const x1 = (points[next * 2] as number) + offsetX;
    const y1 = points[next * 2 + 1] as number;
    const result = clipSegment(x0, y0, x1, y1, rect);
    if (!result) {
      clipped = true;
      if (current) pieces.push(current);
      current = null;
      continue;
    }
    const [t0, t1] = result;
    if (t0 > 0 || t1 < 1) clipped = true;
    if (index === 0) firstStartsAtVertex = t0 === 0;
    const sx = x0 + (x1 - x0) * t0;
    const sy = y0 + (y1 - y0) * t0;
    const ex = x0 + (x1 - x0) * t1;
    const ey = y0 + (y1 - y0) * t1;
    if (current && t0 === 0) {
      current.push(ex, ey);
    } else {
      if (current) pieces.push(current);
      current = [sx, sy, ex, ey];
    }
    if (index === segments - 1) lastEndsAtVertex = t1 === 1;
    if (t1 < 1) {
      pieces.push(current);
      current = null;
    }
  }
  if (closed && !clipped) {
    const all: number[] = [];
    for (let index = 0; index < count * 2; index += 1) all.push(points[index] as number);
    if (offsetX !== 0) for (let index = 0; index < all.length; index += 2) all[index] = (all[index] as number) + offsetX;
    return [{ points: Float32Array.from(all), closed: true }];
  }
  if (current) pieces.push(current);
  if (closed && pieces.length > 1 && firstStartsAtVertex && lastEndsAtVertex && current) {
    const first = pieces.shift() as number[];
    const last = pieces.pop() as number[];
    pieces.push(last.concat(first.slice(2)));
  }
  return pieces.filter((piece) => piece.length >= 4).map((piece) => ({ points: Float32Array.from(piece), closed: false }));
}

function xRange(points: ArrayLike<number>): [number, number] {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < points.length; index += 2) {
    const x = points[index] as number;
    if (x < low) low = x;
    if (x > high) high = x;
  }
  return [low, high];
}

export function wrapOffsets(low: number, high: number, worldWidth: number): number[] {
  const offsets: number[] = [];
  for (const offset of [-worldWidth, 0, worldWidth]) {
    if (high + offset >= 0 && low + offset <= worldWidth) offsets.push(offset);
  }
  return offsets;
}

export function strokePieces(line: EarthLine, worldWidth: number, worldHeight: number): StrokePiece[] {
  const rect = { left: 0, top: 0, right: worldWidth, bottom: worldHeight };
  const ringClosed = line.closed && line.runs.length === 1;
  const pieces: StrokePiece[] = [];
  for (const run of line.runs) {
    const [low, high] = xRange(run);
    for (const offset of wrapOffsets(low, high, worldWidth)) pieces.push(...clipPolyline(run, ringClosed, rect, offset));
  }
  return pieces;
}

export function fillRing(line: EarthLine): Float32Array {
  const total = line.runs.reduce((sum, run) => sum + run.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const run of line.runs) {
    out.set(run, offset);
    offset += run.length;
  }
  return out;
}

export type StrokeKind = "coast" | "lake" | "river1" | "river2" | "river3";

const STROKE_SCALE: Readonly<Record<StrokeKind, number>> = {
  coast: 1,
  lake: 0.8,
  river1: 1.7,
  river2: 1.35,
  river3: 1.05,
};

export const ZOOM_BUCKETS_PER_OCTAVE = 2;

export function zoomBucket(zoom: number): number {
  return Math.round(Math.log2(Math.max(zoom, 1e-4)) * ZOOM_BUCKETS_PER_OCTAVE);
}

export function bucketZoom(bucket: number): number {
  return 2 ** (bucket / ZOOM_BUCKETS_PER_OCTAVE);
}

export function strokeScreenPx(kind: StrokeKind, screenTilePx: number): number {
  const base = Math.min(1.8, Math.max(0.8, 0.8 + 0.3 * Math.log2(Math.max(1, screenTilePx) / 4)));
  return base * STROKE_SCALE[kind];
}

export function riverKind(rank: number): StrokeKind {
  if (rank <= 1) return "river1";
  if (rank === 2) return "river2";
  return "river3";
}

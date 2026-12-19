export const TRAIL_POINTS = 8;
export const TRAIL_JUMP_TILES = 6;
export const TRAIL_MIN_STEP_TILES = 0.25;

interface Trail {
  xs: number[];
  ys: number[];
}

export interface TrailSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  fade: number;
}

export class TrailBuffer {
  private readonly trails = new Map<number, Trail>();

  constructor(private readonly length: number = TRAIL_POINTS) {}

  get size(): number {
    return this.trails.size;
  }

  push(id: number, x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const trail = this.trails.get(id);
    if (!trail) {
      this.trails.set(id, { xs: [x], ys: [y] });
      return;
    }
    const lastX = trail.xs[trail.xs.length - 1] as number;
    const lastY = trail.ys[trail.ys.length - 1] as number;
    const step = Math.hypot(x - lastX, y - lastY);
    if (step > TRAIL_JUMP_TILES) {
      trail.xs = [x];
      trail.ys = [y];
      return;
    }
    if (step < TRAIL_MIN_STEP_TILES) return;
    trail.xs.push(x);
    trail.ys.push(y);
    if (trail.xs.length > this.length) {
      trail.xs.shift();
      trail.ys.shift();
    }
  }

  keepOnly(ids: ReadonlySet<number>): void {
    for (const id of this.trails.keys()) if (!ids.has(id)) this.trails.delete(id);
  }

  clear(): void {
    this.trails.clear();
  }

  points(id: number): number {
    return this.trails.get(id)?.xs.length ?? 0;
  }

  forEachSegment(visit: (segment: TrailSegment) => void): number {
    let count = 0;
    for (const trail of this.trails.values()) {
      const total = trail.xs.length - 1;
      for (let index = 0; index < total; index += 1) {
        visit({
          x0: trail.xs[index] as number,
          y0: trail.ys[index] as number,
          x1: trail.xs[index + 1] as number,
          y1: trail.ys[index + 1] as number,
          fade: (index + 1) / total,
        });
        count += 1;
      }
    }
    return count;
  }
}

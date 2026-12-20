import { Container, Graphics } from "pixi.js";
import type { EarthVectors } from "./earthAssets";
import { bucketZoom, riverKind, strokePieces, strokeScreenPx, zoomBucket, type StrokeKind, type StrokePiece } from "./earthVectors";
import { RIVER_COLOR, TILE_PX } from "./palette";

const COAST_COLOR = 0x0b2536;
const COAST_ALPHA = 0.55;
const LAKE_ALPHA = 0.45;
const RIVER_ALPHA = 0.9;
const CACHE_LIMIT = 6;
const FORCE_REBUILD_BUCKETS = 4;
const IDLE_FALLBACK_MS = 120;

function whenIdle(task: () => void): () => void {
  if (typeof requestIdleCallback === "function") {
    const handle = requestIdleCallback(task, { timeout: 1000 });
    return () => cancelIdleCallback(handle);
  }
  const handle = setTimeout(task, IDLE_FALLBACK_MS);
  return () => clearTimeout(handle);
}

interface StrokeGroup {
  kind: StrokeKind;
  color: number;
  alpha: number;
  pieces: StrokePiece[];
}

function tracePieces(graphics: Graphics, pieces: readonly StrokePiece[]): void {
  for (const piece of pieces) {
    const points = piece.points;
    graphics.moveTo((points[0] as number) * TILE_PX, (points[1] as number) * TILE_PX);
    for (let index = 2; index < points.length; index += 2) graphics.lineTo((points[index] as number) * TILE_PX, (points[index + 1] as number) * TILE_PX);
    if (piece.closed) graphics.closePath();
  }
}

export class CoastLayer {
  readonly world = new Container();
  private groups: StrokeGroup[] = [];
  private readonly cache = new Map<number, Graphics>();
  private bucket: number | null = null;
  private cancelIdle: (() => void) | null = null;

  constructor() {
    this.world.visible = false;
  }

  setData(vectors: EarthVectors | null, worldWidth: number, worldHeight: number): void {
    this.clearCache();
    this.groups = [];
    this.world.visible = vectors !== null;
    if (!vectors) return;
    const piecesOf = (lines: EarthVectors["land"]) => lines.flatMap((line) => strokePieces(line, worldWidth, worldHeight));
    const rivers = new Map<StrokeKind, StrokePiece[]>();
    for (const line of vectors.rivers) {
      const kind = riverKind(line.rank);
      const list = rivers.get(kind) ?? [];
      list.push(...strokePieces(line, worldWidth, worldHeight));
      rivers.set(kind, list);
    }
    this.groups.push({ kind: "lake", color: COAST_COLOR, alpha: LAKE_ALPHA, pieces: piecesOf(vectors.lakes) });
    for (const kind of ["river3", "river2", "river1"] as const) {
      const pieces = rivers.get(kind);
      if (pieces && pieces.length > 0) this.groups.push({ kind, color: RIVER_COLOR, alpha: RIVER_ALPHA, pieces });
    }
    this.groups.push({ kind: "coast", color: COAST_COLOR, alpha: COAST_ALPHA, pieces: piecesOf(vectors.land) });
  }

  layout(zoom: number, settled: boolean): void {
    if (!this.world.visible || this.groups.length === 0 || !(zoom > 0)) return;
    const bucket = zoomBucket(zoom);
    if (bucket === this.bucket) return;
    const far = this.bucket === null || Math.abs(bucket - this.bucket) >= FORCE_REBUILD_BUCKETS;
    if (!settled && !far && !this.cache.has(bucket)) return;
    const previous = this.bucket === null ? undefined : this.cache.get(this.bucket);
    if (previous) previous.visible = false;
    this.bucket = bucket;
    let graphics = this.cache.get(bucket);
    if (!graphics) {
      graphics = this.build(bucketZoom(bucket));
      this.cache.set(bucket, graphics);
      this.world.addChild(graphics);
      this.trimCache(bucket);
    }
    graphics.visible = true;
    this.prebuildNeighbours(bucket);
  }

  private prebuildNeighbours(bucket: number): void {
    this.cancelIdle?.();
    this.cancelIdle = null;
    const wanted = [bucket + 1, bucket - 1].filter((candidate) => !this.cache.has(candidate));
    const next = wanted[0];
    if (next === undefined) return;
    this.cancelIdle = whenIdle(() => {
      this.cancelIdle = null;
      if (this.bucket !== bucket || this.groups.length === 0 || this.cache.has(next)) return;
      const graphics = this.build(bucketZoom(next));
      graphics.visible = false;
      this.cache.set(next, graphics);
      this.world.addChild(graphics);
      this.trimCache(bucket);
      this.prebuildNeighbours(bucket);
    });
  }

  private build(zoom: number): Graphics {
    const graphics = new Graphics();
    const screenTilePx = TILE_PX * zoom;
    for (const group of this.groups) {
      if (group.pieces.length === 0) continue;
      tracePieces(graphics, group.pieces);
      const round = group.kind !== "coast" && group.kind !== "lake";
      graphics.stroke({
        width: strokeScreenPx(group.kind, screenTilePx) / zoom,
        color: group.color,
        alpha: group.alpha,
        cap: round ? "round" : "butt",
        join: round ? "round" : "bevel",
      });
    }
    return graphics;
  }

  private trimCache(keep: number): void {
    while (this.cache.size > CACHE_LIMIT) {
      let farthest: number | null = null;
      for (const bucket of this.cache.keys()) {
        if (bucket === keep) continue;
        if (farthest === null || Math.abs(bucket - keep) > Math.abs(farthest - keep)) farthest = bucket;
      }
      if (farthest === null) return;
      this.cache.get(farthest)?.destroy();
      this.cache.delete(farthest);
    }
  }

  private clearCache(): void {
    this.cancelIdle?.();
    this.cancelIdle = null;
    for (const graphics of this.cache.values()) graphics.destroy();
    this.cache.clear();
    this.bucket = null;
  }

  destroy(): void {
    this.clearCache();
    this.groups = [];
    this.world.destroy({ children: true });
  }
}

import { TILE_FLAG_RIVER, type TerrainView, type TileChange } from "../sim/types";
import { CHUNK_TILES, chunkGrid, chunkRects, latitudeAt, type ChunkRect } from "./geo";
import { FALLBACK_LATITUDE, smoothstep } from "./seasons";
import { TILE_PX, TILE_STYLES, UNKNOWN_TILE_STYLE, SNOW_COLOR, hexColor, mixColor, type TileStyle } from "./palette";

const WATER = 0;
const SHALLOWS = 9;
const MAX_DEPTH_STEPS = 10;
const FAR_OCEAN = 0x0f2c45;

function tileHash(x: number, y: number, salt: number): number {
  let h = Math.imul(x + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(y + salt, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x27d4eb2f);
  h ^= h >>> 13;
  return (h >>> 0) / 0xffffffff;
}

function scaled(color: number, factor: number): string {
  const r = Math.min(255, Math.max(0, Math.round(((color >> 16) & 0xff) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((color >> 8) & 0xff) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((color & 0xff) * factor)));
  return `rgb(${r},${g},${b})`;
}

function styleFor(kind: number): TileStyle {
  return TILE_STYLES[kind] ?? UNKNOWN_TILE_STYLE;
}

export interface TileContext {
  latitude: number | null;
  depth: number;
  winter: boolean;
}

const DRY_TARGETS: Readonly<Record<number, { color: number; amount: number }>> = {
  1: { color: 0xeedba8, amount: 0.25 },
  2: { color: 0xcdb46a, amount: 0.62 },
  3: { color: 0x7d7a43, amount: 0.32 },
  4: { color: 0xbfa070, amount: 0.25 },
  8: { color: 0x6f7a3a, amount: 0.22 },
};

const SNOW_AMOUNTS: Readonly<Record<number, number>> = {
  1: 0.45,
  2: 0.82,
  3: 0.55,
  4: 0.65,
  5: 0.88,
  6: 0.3,
  7: 0.85,
  8: 0.35,
};

const SNOW_SHADE = 0xc9d3d9;
const ICE_COLOR = 0xdbe8ef;

function mixStyle(style: TileStyle, base: number, shade: number, light: number, amount: number): TileStyle {
  if (amount <= 0) return style;
  return { base: mixColor(style.base, base, amount), shade: mixColor(style.shade, shade, amount), light: mixColor(style.light, light, amount) };
}

export function winterStyle(kind: number, latitude: number | null): TileStyle {
  const style = latitudeStyle(kind, latitude);
  if (kind === WATER) return style;
  const absLat = Math.abs(latitude ?? FALLBACK_LATITUDE);
  if (kind === SHALLOWS) {
    const ice = smoothstep(52, 64, absLat) * 0.6;
    return mixStyle(style, ICE_COLOR, SNOW_SHADE, SNOW_COLOR, ice);
  }
  const dry = 1 - smoothstep(18, 30, absLat);
  const snow = smoothstep(22, 34, absLat);
  const target = DRY_TARGETS[kind];
  const dried = target ? mixStyle(style, target.color, mixColor(target.color, 0x000000, 0.15), mixColor(target.color, 0xffffff, 0.2), dry * target.amount) : style;
  return mixStyle(dried, SNOW_COLOR, SNOW_SHADE, SNOW_COLOR, snow * (SNOW_AMOUNTS[kind] ?? 0.6));
}

export function latitudeStyle(kind: number, latitude: number | null): TileStyle {
  const style = styleFor(kind);
  if (latitude === null) return style;
  const absLat = Math.abs(latitude);
  if (kind === 2) {
    if (absLat > 15 && absLat < 35) {
      return { base: mixColor(style.base, 0xc8b56a, 0.45), shade: mixColor(style.shade, 0xb09a55, 0.45), light: style.light };
    }
    if (absLat >= 50) {
      return { base: mixColor(style.base, 0x6f8f62, 0.4), shade: mixColor(style.shade, 0x5d7a52, 0.4), light: style.light };
    }
  }
  if (kind === 3 && absLat >= 48) {
    return { base: mixColor(style.base, 0x2d4f3c, 0.55), shade: mixColor(style.shade, 0x1f3a2c, 0.55), light: mixColor(style.light, 0x4d7360, 0.5) };
  }
  if (kind === 7 && absLat >= 70) {
    return { base: mixColor(style.base, SNOW_COLOR, 0.6), shade: mixColor(style.shade, 0xc9d3d9, 0.6), light: SNOW_COLOR };
  }
  return style;
}

function speckle(ctx: CanvasRenderingContext2D, px: number, py: number, x: number, y: number, color: number, count: number): void {
  ctx.fillStyle = hexColor(color);
  for (let i = 0; i < count; i += 1) {
    const sx = Math.floor(tileHash(x, y, 101 + i * 7) * TILE_PX);
    const sy = Math.floor(tileHash(x, y, 211 + i * 13) * TILE_PX);
    ctx.fillRect(px + sx, py + sy, 1, 1);
  }
}

function paintTile(ctx: CanvasRenderingContext2D, px: number, py: number, x: number, y: number, kind: number, context: TileContext): void {
  const style = context.winter ? winterStyle(kind, context.latitude) : latitudeStyle(kind, context.latitude);
  const jitter = 0.95 + tileHash(x, y, 17) * 0.08;
  if (kind === WATER) {
    const t = Math.min(1, context.depth / MAX_DEPTH_STEPS);
    ctx.fillStyle = scaled(mixColor(style.base, FAR_OCEAN, t), 0.98 + tileHash(x, y, 17) * 0.04);
    ctx.fillRect(px, py, TILE_PX, TILE_PX);
    if (context.depth <= 2 && tileHash(x, y, 3) > 0.6) {
      ctx.fillStyle = hexColor(style.light);
      const wx = Math.floor(tileHash(x, y, 5) * (TILE_PX - 3));
      const wy = 1 + Math.floor(tileHash(x, y, 9) * (TILE_PX - 2));
      ctx.fillRect(px + wx, py + wy, 3, 1);
    }
    return;
  }
  ctx.fillStyle = scaled(style.base, jitter);
  ctx.fillRect(px, py, TILE_PX, TILE_PX);
  const polar = context.latitude !== null && Math.abs(context.latitude) >= 62;
  switch (kind) {
    case 1:
      speckle(ctx, px, py, x, y, style.shade, 2);
      return;
    case 2:
      speckle(ctx, px, py, x, y, style.shade, 3);
      speckle(ctx, px, py, x, y + 977, style.light, 1);
      return;
    case 3:
    case 8: {
      const trees = kind === 8 ? 3 : 2;
      for (let i = 0; i < trees; i += 1) {
        const tx = px + 1 + Math.floor(tileHash(x, y, 31 + i) * (TILE_PX - 4));
        const ty = py + 1 + Math.floor(tileHash(x, y, 47 + i) * (TILE_PX - 4));
        ctx.fillStyle = hexColor(style.shade);
        ctx.fillRect(tx, ty, 3, 3);
        ctx.fillStyle = hexColor(style.light);
        ctx.fillRect(tx, ty, 1, 1);
      }
      return;
    }
    case 4: {
      ctx.fillStyle = hexColor(style.light);
      ctx.fillRect(px + 2, py + 3, 4, 1);
      ctx.fillRect(px + 3, py + 2, 2, 1);
      ctx.fillStyle = hexColor(style.shade);
      ctx.fillRect(px + 1, py + 4, 6, 1);
      return;
    }
    case 5: {
      ctx.fillStyle = hexColor(style.shade);
      for (let row = 0; row < 5; row += 1) {
        ctx.fillRect(px + 3 - Math.floor(row / 2), py + 2 + row, 2 + Math.floor(row / 2) * 2, 1);
      }
      ctx.fillStyle = hexColor(polar ? SNOW_COLOR : style.light);
      ctx.fillRect(px + 3, py + 2, 2, 1);
      ctx.fillRect(px + 3, py + 3, polar ? 2 : 1, 1);
      return;
    }
    case 6: {
      ctx.fillStyle = hexColor(style.shade);
      for (let row = 1; row < TILE_PX; row += 2) ctx.fillRect(px, py + row, TILE_PX, 1);
      if (tileHash(x, y, 61) > 0.5) speckle(ctx, px, py, x, y + 331, 0x6e9a3e, 2);
      return;
    }
    case 7:
      speckle(ctx, px, py, x, y, style.shade, 2);
      speckle(ctx, px, py, x, y + 503, style.light, 2);
      return;
    case SHALLOWS:
      if (tileHash(x, y, 7) > 0.5) speckle(ctx, px, py, x, y, style.light, 2);
      return;
    default:
      return;
  }
}

export function waterDepths(tiles: readonly number[], width: number, height: number): Uint8Array {
  const depth = new Uint8Array(tiles.length).fill(255);
  const queue: number[] = [];
  for (let index = 0; index < tiles.length; index += 1) {
    if (tiles[index] !== WATER) {
      depth[index] = 0;
      queue.push(index);
    }
  }
  for (let head = 0; head < queue.length; head += 1) {
    const index = queue[head] as number;
    const current = depth[index] as number;
    if (current >= MAX_DEPTH_STEPS) continue;
    const x = index % width;
    const y = (index - x) / width;
    const neighbors = [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, y > 0 ? index - width : -1, y < height - 1 ? index + width : -1];
    for (const next of neighbors) {
      if (next < 0 || (depth[next] as number) <= current + 1) continue;
      depth[next] = current + 1;
      queue.push(next);
    }
  }
  return depth;
}

export interface TerrainChunk {
  rect: ChunkRect;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  winterCanvas: HTMLCanvasElement;
  winterCtx: CanvasRenderingContext2D;
  dirty: boolean;
}

export interface MapPainter {
  readonly smooth: boolean;
  readonly chunks: readonly TerrainChunk[];
  readonly width: number;
  readonly height: number;
  readonly tileKinds: readonly number[];
  riverAt(x: number, y: number): boolean;
  applyChanges(changes: readonly TileChange[]): TerrainChunk[];
}

function chunkCanvas(rect: ChunkRect): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = rect.width * TILE_PX;
  canvas.height = rect.height * TILE_PX;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is not available");
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

export function createTerrainChunk(rect: ChunkRect): TerrainChunk {
  const summer = chunkCanvas(rect);
  const winter = chunkCanvas(rect);
  return { rect, canvas: summer.canvas, ctx: summer.ctx, winterCanvas: winter.canvas, winterCtx: winter.ctx, dirty: false };
}

export class TerrainPainter implements MapPainter {
  readonly smooth = false;
  readonly chunks: TerrainChunk[];
  private tiles: number[];
  private depths: Uint8Array;
  private readonly columns: number;

  constructor(
    readonly terrain: TerrainView,
    tiles: readonly number[] = terrain.tiles,
  ) {
    this.tiles = tiles.slice();
    this.depths = waterDepths(this.tiles, terrain.width, terrain.height);
    this.columns = chunkGrid(terrain.width, terrain.height).columns;
    this.chunks = chunkRects(terrain.width, terrain.height).map(createTerrainChunk);
    for (const chunk of this.chunks) this.paintChunk(chunk);
  }

  get width(): number {
    return this.terrain.width;
  }

  get height(): number {
    return this.terrain.height;
  }

  get tileKinds(): readonly number[] {
    return this.tiles;
  }

  kindAt(x: number, y: number): number | undefined {
    if (x < 0 || y < 0 || x >= this.terrain.width || y >= this.terrain.height) return undefined;
    return this.tiles[y * this.terrain.width + x];
  }

  riverAt(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.terrain.width || y >= this.terrain.height) return false;
    return ((this.terrain.flags[y * this.terrain.width + x] ?? 0) & TILE_FLAG_RIVER) !== 0;
  }

  private paintTileAt(chunk: TerrainChunk, x: number, y: number): void {
    const index = y * this.terrain.width + x;
    const kind = this.tiles[index] ?? WATER;
    const px = (x - chunk.rect.x) * TILE_PX;
    const py = (y - chunk.rect.y) * TILE_PX;
    const latitude = latitudeAt(this.terrain, y);
    const depth = this.depths[index] ?? 0;
    paintTile(chunk.ctx, px, py, x, y, kind, { latitude, depth, winter: false });
    paintTile(chunk.winterCtx, px, py, x, y, kind, { latitude, depth, winter: true });
  }

  private paintChunk(chunk: TerrainChunk): void {
    const { rect } = chunk;
    for (let y = rect.y; y < rect.y + rect.height; y += 1) {
      for (let x = rect.x; x < rect.x + rect.width; x += 1) this.paintTileAt(chunk, x, y);
    }
  }

  private chunkAt(x: number, y: number): TerrainChunk | undefined {
    return this.chunks[Math.floor(y / CHUNK_TILES) * this.columns + Math.floor(x / CHUNK_TILES)];
  }

  applyChanges(changes: readonly TileChange[]): TerrainChunk[] {
    const touched = new Set<TerrainChunk>();
    const { width, height } = this.terrain;
    for (const change of changes) {
      if (change.x < 0 || change.y < 0 || change.x >= width || change.y >= height) continue;
      const index = change.y * width + change.x;
      if (this.tiles[index] === change.kind) continue;
      this.tiles[index] = change.kind;
      const chunk = this.chunkAt(change.x, change.y);
      if (!chunk) continue;
      this.paintTileAt(chunk, change.x, change.y);
      touched.add(chunk);
    }
    return Array.from(touched);
  }
}

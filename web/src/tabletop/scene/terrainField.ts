import { latitudeAt } from "../../map/geo";
import { DEEP_OCEAN, mixColor } from "../../map/palette";
import { winterWeight } from "../../map/seasons";
import { latitudeStyle, waterDepths, winterStyle } from "../../map/terrainPainter";
import type { TerrainView, TileChange } from "../../sim/types";
import { reliefScale, type TableLayout } from "../layout";

const WATER = 0;
const MAX_DEPTH_STEPS = 10;
export const WATER_LEVEL_M = 0.0013;
const TILE_HEIGHTS_M = [0, 0.0022, 0.0026, 0.003, 0.0048, 0.0095, 0.0025, 0.0026, 0.003, 0.0009];
const DEFAULT_HEIGHT_M = 0.0024;

export function tileHeight(kind: number): number {
  return TILE_HEIGHTS_M[kind] ?? DEFAULT_HEIGHT_M;
}

export class TerrainField {
  readonly width: number;
  readonly height: number;
  readonly tiles: Uint8Array;
  readonly relief: number;
  readonly waterLevel: number;
  private readonly summer: Uint32Array;
  private readonly winter: Uint32Array;
  private readonly rowWeight: Float32Array;
  private readonly latitudes: (number | null)[];

  constructor(private readonly view: TerrainView, readonly layout: TableLayout) {
    this.width = view.width;
    this.height = view.height;
    this.tiles = Uint8Array.from(view.tiles.slice(0, view.width * view.height));
    this.relief = reliefScale(layout);
    this.waterLevel = WATER_LEVEL_M * this.relief;
    this.summer = new Uint32Array(this.tiles.length);
    this.winter = new Uint32Array(this.tiles.length);
    this.rowWeight = new Float32Array(this.height);
    this.latitudes = Array.from({ length: this.height }, (_, row) => latitudeAt(view, row));
    this.paintAll();
  }

  private paintAll(): void {
    const depths = waterDepths(Array.from(this.tiles), this.width, this.height);
    for (let index = 0; index < this.tiles.length; index += 1) this.paintTile(index, depths[index] ?? 0);
  }

  private paintTile(index: number, depth: number): void {
    const kind = this.tiles[index] ?? WATER;
    const latitude = this.latitudes[Math.floor(index / this.width)] ?? null;
    const summer = latitudeStyle(kind, latitude).base;
    const winter = winterStyle(kind, latitude).base;
    if (kind === WATER) {
      const t = Math.min(1, depth / MAX_DEPTH_STEPS);
      this.summer[index] = mixColor(summer, DEEP_OCEAN, t);
      this.winter[index] = mixColor(winter, DEEP_OCEAN, t);
      return;
    }
    this.summer[index] = summer;
    this.winter[index] = winter;
  }

  applyChanges(changes: readonly TileChange[]): boolean {
    let changed = false;
    for (const change of changes) {
      if (change.x < 0 || change.y < 0 || change.x >= this.width || change.y >= this.height) continue;
      const index = change.y * this.width + change.x;
      if (this.tiles[index] === change.kind) continue;
      this.tiles[index] = change.kind;
      this.paintTile(index, change.kind === WATER ? 1 : 0);
      changed = true;
    }
    return changed;
  }

  setSeasonPhase(phase: number): boolean {
    let changed = false;
    for (let row = 0; row < this.height; row += 1) {
      const weight = Math.round(winterWeight(this.latitudes[row] ?? null, phase) * 32) / 32;
      if (this.rowWeight[row] !== weight) {
        this.rowWeight[row] = weight;
        changed = true;
      }
    }
    return changed;
  }

  colorAt(index: number): number {
    const row = Math.floor(index / this.width);
    return mixColor(this.summer[index] ?? 0, this.winter[index] ?? 0, this.rowWeight[row] ?? 0);
  }

  kindAt(x: number, y: number): number {
    const cx = Math.min(this.width - 1, Math.max(0, Math.floor(x)));
    const cy = Math.min(this.height - 1, Math.max(0, Math.floor(y)));
    return this.tiles[cy * this.width + cx] ?? WATER;
  }

  groundAt(x: number, y: number): number {
    return tileHeight(this.kindAt(x, y)) * this.relief;
  }

  surfaceAt(x: number, y: number): number {
    return Math.max(this.groundAt(x, y), this.waterLevel);
  }

  get map(): TerrainView["map"] {
    return this.view.map;
  }
}

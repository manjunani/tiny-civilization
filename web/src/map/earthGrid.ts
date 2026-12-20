import type { TerrainView } from "../sim/types";
import { altitudeOfCode, type ElevationGrid } from "./earthAssets";

export const METERS_PER_DEGREE = 111_320;

export interface GridSpec {
  width: number;
  height: number;
  lon0: number;
  latTop: number;
  degPerTile: number;
}

export function earthSpec(terrain: Pick<TerrainView, "map" | "width" | "height" | "lon0" | "lat_top" | "deg_per_tile">): GridSpec | null {
  if (terrain.map !== "Earth" || !(terrain.deg_per_tile > 0)) return null;
  return { width: terrain.width, height: terrain.height, lon0: terrain.lon0, latTop: terrain.lat_top, degPerTile: terrain.deg_per_tile };
}

export function wrapLon(lon: number): number {
  const wrapped = (((lon + 180) % 360) + 360) % 360;
  return wrapped - 180;
}

export function wrapIndex(index: number, period: number): number {
  const wrapped = index % period;
  return wrapped < 0 ? wrapped + period : wrapped;
}

export function lonLatToTile(spec: GridSpec, lon: number, lat: number): { x: number; y: number } {
  const span = spec.width * spec.degPerTile;
  const along = (((lon - spec.lon0) % span) + span) % span;
  return { x: along / spec.degPerTile, y: (spec.latTop - lat) / spec.degPerTile };
}

export function tileToLonLat(spec: GridSpec, x: number, y: number): { lon: number; lat: number } {
  return { lon: wrapLon(spec.lon0 + x * spec.degPerTile), lat: spec.latTop - y * spec.degPerTile };
}

export function sampleBilinear(grid: ArrayLike<number>, width: number, height: number, u: number, v: number, wrapX: boolean): number {
  const fx = u - 0.5;
  const fy = v - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const left = wrapX ? wrapIndex(x0, width) : Math.min(width - 1, Math.max(0, x0));
  const right = wrapX ? wrapIndex(x0 + 1, width) : Math.min(width - 1, Math.max(0, x0 + 1));
  const top = Math.min(height - 1, Math.max(0, y0));
  const bottom = Math.min(height - 1, Math.max(0, y0 + 1));
  const a = grid[top * width + left] as number;
  const b = grid[top * width + right] as number;
  const c = grid[bottom * width + left] as number;
  const d = grid[bottom * width + right] as number;
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

export interface SampleAxis {
  first: Int32Array;
  second: Int32Array;
  weight: Float32Array;
}

export function sampleAxis(start: number, count: number, cellsPerSample: number, cells: number, wrap: boolean): SampleAxis {
  const first = new Int32Array(count);
  const second = new Int32Array(count);
  const weight = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    const f = (start + index + 0.5) * cellsPerSample - 0.5;
    const base = Math.floor(f);
    weight[index] = f - base;
    if (wrap) {
      first[index] = wrapIndex(base, cells);
      second[index] = wrapIndex(base + 1, cells);
    } else {
      first[index] = Math.min(cells - 1, Math.max(0, base));
      second[index] = Math.min(cells - 1, Math.max(0, base + 1));
    }
  }
  return { first, second, weight };
}

export interface HillshadeOptions {
  cellDeg: number;
  latTop: number;
  wrapX: boolean;
  exaggeration: number;
  azimuthDeg?: number;
  altitudeDeg?: number;
}

export function hillshade(field: ArrayLike<number>, width: number, height: number, options: HillshadeOptions): Float32Array {
  const azimuth = ((options.azimuthDeg ?? 315) * Math.PI) / 180;
  const altitude = ((options.altitudeDeg ?? 45) * Math.PI) / 180;
  const lx = Math.sin(azimuth) * Math.cos(altitude);
  const ly = -Math.cos(azimuth) * Math.cos(altitude);
  const lz = Math.sin(altitude);
  const out = new Float32Array(width * height);
  const dy = options.cellDeg * METERS_PER_DEGREE;
  for (let row = 0; row < height; row += 1) {
    const latitude = options.latTop - (row + 0.5) * options.cellDeg;
    const dx = dy * Math.max(0.15, Math.cos((latitude * Math.PI) / 180));
    const up = Math.max(0, row - 1);
    const down = Math.min(height - 1, row + 1);
    const rowSpan = (down - up) * dy;
    for (let column = 0; column < width; column += 1) {
      const leftColumn = options.wrapX ? wrapIndex(column - 1, width) : Math.max(0, column - 1);
      const rightColumn = options.wrapX ? wrapIndex(column + 1, width) : Math.min(width - 1, column + 1);
      const columnSpan = options.wrapX ? 2 : rightColumn - leftColumn;
      const dzdx = columnSpan > 0 ? (((field[row * width + rightColumn] as number) - (field[row * width + leftColumn] as number)) / (columnSpan * dx)) * options.exaggeration : 0;
      const dzdy = rowSpan > 0 ? (((field[down * width + column] as number) - (field[up * width + column] as number)) / rowSpan) * options.exaggeration : 0;
      const length = Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1);
      out[row * width + column] = (-dzdx * lx - dzdy * ly + lz) / length / lz;
    }
  }
  return out;
}

export function shadeFactor(relative: number, strength: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, 1 + strength * (relative - 1)));
}

export function elevationFields(grid: ElevationGrid): { altitude: Float32Array; depth: Float32Array } {
  const count = grid.width * grid.height;
  const altitude = new Float32Array(count);
  const depth = new Float32Array(count);
  const lookup = new Float32Array(256);
  for (let code = 0; code < 256; code += 1) lookup[code] = altitudeOfCode(grid, code);
  for (let index = 0; index < count; index += 1) {
    const value = lookup[grid.codes[index] as number] as number;
    if (value >= 0) altitude[index] = value;
    else depth[index] = -value;
  }
  return { altitude, depth };
}

const NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

export function dilateChannels(values: Float32Array, known: Uint8Array, width: number, height: number, channels: number, wrapX: boolean): void {
  const filled = Uint8Array.from(known);
  let frontier: number[] = [];
  for (let index = 0; index < width * height; index += 1) if (filled[index]) frontier.push(index);
  if (frontier.length === 0) return;
  const sums = new Float64Array(channels);
  while (frontier.length > 0) {
    const candidates = new Set<number>();
    for (const index of frontier) {
      const x = index % width;
      const y = (index - x) / width;
      for (const [dx, dy] of NEIGHBORS) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        const nx = wrapX ? wrapIndex(x + dx, width) : x + dx;
        if (nx < 0 || nx >= width) continue;
        const next = ny * width + nx;
        if (!filled[next]) candidates.add(next);
      }
    }
    const next: number[] = [];
    for (const index of candidates) {
      const x = index % width;
      const y = (index - x) / width;
      sums.fill(0);
      let count = 0;
      for (const [dx, dy] of NEIGHBORS) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        const nx = wrapX ? wrapIndex(x + dx, width) : x + dx;
        if (nx < 0 || nx >= width) continue;
        const source = ny * width + nx;
        if (!filled[source]) continue;
        for (let channel = 0; channel < channels; channel += 1) sums[channel] = (sums[channel] as number) + (values[source * channels + channel] as number);
        count += 1;
      }
      for (let channel = 0; channel < channels; channel += 1) values[index * channels + channel] = (sums[channel] as number) / count;
      next.push(index);
    }
    for (const index of next) filled[index] = 1;
    frontier = next;
  }
}

const DEPTH_STOPS: ReadonlyArray<readonly [number, number]> = [
  [0, 0x4f9fbf],
  [60, 0x3a8aac],
  [200, 0x2c6f93],
  [1000, 0x1e537a],
  [3000, 0x163f60],
  [5500, 0x0f2c45],
];

function channelMix(a: number, b: number, t: number): number {
  const r = ((a >> 16) & 0xff) * (1 - t) + ((b >> 16) & 0xff) * t;
  const g = ((a >> 8) & 0xff) * (1 - t) + ((b >> 8) & 0xff) * t;
  const bl = (a & 0xff) * (1 - t) + (b & 0xff) * t;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
}

export function depthColor(depth: number): number {
  const d = Math.max(0, depth);
  for (let index = 1; index < DEPTH_STOPS.length; index += 1) {
    const [d1, c1] = DEPTH_STOPS[index] as readonly [number, number];
    if (d <= d1) {
      const [d0, c0] = DEPTH_STOPS[index - 1] as readonly [number, number];
      const t = (Math.sqrt(d) - Math.sqrt(d0)) / (Math.sqrt(d1) - Math.sqrt(d0));
      return channelMix(c0, c1, t);
    }
  }
  return (DEPTH_STOPS[DEPTH_STOPS.length - 1] as readonly [number, number])[1];
}

export function snowLineMeters(absLatitude: number, winter: boolean): number {
  const summer = absLatitude <= 28 ? 5600 : absLatitude >= 72 ? 600 : 5600 - ((absLatitude - 28) / 44) * 5000;
  if (!winter) return summer;
  const drop = absLatitude <= 28 ? 0 : absLatitude >= 40 ? 1600 : ((absLatitude - 28) / 12) * 1600;
  return Math.max(0, summer - drop);
}

export function blurChannels(values: Float32Array, width: number, height: number, channels: number, wrapX: boolean, passes: number): void {
  const scratch = new Float32Array(values.length);
  for (let pass = 0; pass < passes; pass += 1) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const left = wrapX ? wrapIndex(x - 1, width) : Math.max(0, x - 1);
        const right = wrapX ? wrapIndex(x + 1, width) : Math.min(width - 1, x + 1);
        for (let channel = 0; channel < channels; channel += 1) {
          const at = (column: number) => values[(y * width + column) * channels + channel] as number;
          scratch[(y * width + x) * channels + channel] = (at(left) + 2 * at(x) + at(right)) / 4;
        }
      }
    }
    for (let y = 0; y < height; y += 1) {
      const up = Math.max(0, y - 1);
      const down = Math.min(height - 1, y + 1);
      for (let x = 0; x < width; x += 1) {
        for (let channel = 0; channel < channels; channel += 1) {
          const at = (row: number) => scratch[(row * width + x) * channels + channel] as number;
          values[(y * width + x) * channels + channel] = (at(up) + 2 * at(y) + at(down)) / 4;
        }
      }
    }
  }
}

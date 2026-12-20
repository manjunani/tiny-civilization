import { TILE_FLAG_RIVER, type TerrainView, type TileChange } from "../sim/types";
import type { EarthAssets, EarthLine } from "./earthAssets";
import { blurChannels, depthColor, dilateChannels, elevationFields, hillshade, sampleAxis, shadeFactor, snowLineMeters, wrapIndex, type SampleAxis } from "./earthGrid";
import { fillRing } from "./earthVectors";
import { CHUNK_TILES, chunkGrid, chunkRects, latitudeAt } from "./geo";
import { SNOW_COLOR, TILE_PX } from "./palette";
import { smoothstep } from "./seasons";
import { createTerrainChunk, latitudeStyle, winterStyle, type MapPainter, type TerrainChunk } from "./terrainPainter";

const WATER = 0;
const GRASS = 2;
const FARM = 6;
const SHALLOWS = 9;
const LAND_EXAGGERATION = 24;
const SEA_EXAGGERATION = 6;
const LAND_SHADE_STRENGTH = 0.8;
const LAND_SHADE_MIN = 0.55;
const LAND_SHADE_MAX = 1.35;
const SEA_SHADE_STRENGTH = 0.35;
const SEA_SHADE_MIN = 0.82;
const SEA_SHADE_MAX = 1.18;
const SHALLOW_TINT = 0x4a9cbd;
const SHALLOW_TINT_AMOUNT = 0.45;
const LAKE_COLOR = 0x2f7ba3;
const ICE_COLOR = 0xdbe8ef;
const SNOW_BAND_M = 1000;
const SNOW_MAX = 0.85;
const COLOR_BLUR_PASSES = 2;
const REPAINT_RADIUS = COLOR_BLUR_PASSES + 2;
const FARM_EDGE_WEIGHT = 0.5;
const FARM_FILL_WEIGHT = 0.9;

function isWaterKind(kind: number): boolean {
  return kind === WATER || kind === SHALLOWS;
}

function colorKindOf(kind: number): number {
  if (isWaterKind(kind)) return WATER;
  return kind === FARM ? GRASS : kind;
}

function red(color: number): number {
  return (color >> 16) & 0xff;
}

function green(color: number): number {
  return (color >> 8) & 0xff;
}

function blue(color: number): number {
  return color & 0xff;
}

function linesPath(lines: readonly EarthLine[]): Path2D {
  const path = new Path2D();
  for (const line of lines) {
    const ring = fillRing(line);
    if (ring.length < 6) continue;
    path.moveTo(ring[0] as number, ring[1] as number);
    for (let index = 2; index < ring.length; index += 2) path.lineTo(ring[index] as number, ring[index + 1] as number);
    path.closePath();
  }
  return path;
}

export function rasterizeMasks(assets: EarthAssets, width: number, height: number): { land: Uint8Array; lake: Uint8Array } {
  const pixelWidth = width * TILE_PX;
  const pixelHeight = height * TILE_PX;
  const canvas = document.createElement("canvas");
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D canvas is not available");
  const read = (lines: readonly EarthLine[]): Uint8Array => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pixelWidth, pixelHeight);
    ctx.fillStyle = "#ffffff";
    const path = linesPath(lines);
    for (const offset of [-width, 0, width]) {
      ctx.setTransform(TILE_PX, 0, 0, TILE_PX, offset * TILE_PX, 0);
      ctx.fill(path, "evenodd");
    }
    const data = ctx.getImageData(0, 0, pixelWidth, pixelHeight).data;
    const mask = new Uint8Array(pixelWidth * pixelHeight);
    for (let index = 0; index < mask.length; index += 1) mask[index] = data[index * 4 + 3] as number;
    return mask;
  };
  const land = read(assets.vectors.land);
  const lake = read(assets.vectors.lakes);
  canvas.width = 1;
  canvas.height = 1;
  return { land, lake };
}

const CELL_STRIDE = 6;
const CELL_ALTITUDE = 0;
const CELL_LAND_FACTOR = 1;
const CELL_WATER_R = 2;
const CELL_WATER_G = 3;
const CELL_WATER_B = 4;
const CELL_SHELF = 5;
const SHALLOW_R = red(SHALLOW_TINT);
const SHALLOW_G = green(SHALLOW_TINT);
const SHALLOW_B = blue(SHALLOW_TINT);
const LAKE_R = red(LAKE_COLOR);
const LAKE_G = green(LAKE_COLOR);
const LAKE_B = blue(LAKE_COLOR);

function cellData(assets: EarthAssets, terrain: Pick<TerrainView, "lat_top" | "deg_per_tile">): Float32Array {
  const { elevation } = assets;
  const { altitude, depth } = elevationFields(elevation);
  const shadeOptions = { cellDeg: terrain.deg_per_tile / elevation.sub, latTop: terrain.lat_top, wrapX: true };
  const landShade = hillshade(altitude, elevation.width, elevation.height, { ...shadeOptions, exaggeration: LAND_EXAGGERATION });
  const seabed = new Float32Array(depth.length);
  for (let index = 0; index < seabed.length; index += 1) seabed[index] = -(depth[index] as number);
  const seaShade = hillshade(seabed, elevation.width, elevation.height, { ...shadeOptions, exaggeration: SEA_EXAGGERATION });
  const data = new Float32Array(altitude.length * CELL_STRIDE);
  for (let index = 0; index < altitude.length; index += 1) {
    const water = depthColor(depth[index] as number);
    const seaFactor = shadeFactor(seaShade[index] as number, SEA_SHADE_STRENGTH, SEA_SHADE_MIN, SEA_SHADE_MAX);
    const base = index * CELL_STRIDE;
    data[base + CELL_ALTITUDE] = altitude[index] as number;
    data[base + CELL_LAND_FACTOR] = shadeFactor(landShade[index] as number, LAND_SHADE_STRENGTH, LAND_SHADE_MIN, LAND_SHADE_MAX);
    data[base + CELL_WATER_R] = red(water) * seaFactor;
    data[base + CELL_WATER_G] = green(water) * seaFactor;
    data[base + CELL_WATER_B] = blue(water) * seaFactor;
    data[base + CELL_SHELF] = 1 - smoothstep(100, 600, depth[index] as number);
  }
  return data;
}

export interface SmoothMasks {
  land: Uint8Array;
  lake: Uint8Array;
}

export type SmoothTerrain = Pick<TerrainView, "map" | "width" | "height" | "lat_top" | "lon0" | "deg_per_tile">;

export class SmoothSurface {
  readonly tiles: number[];
  private readonly landMask: Uint8Array;
  private readonly lakeMask: Uint8Array;
  private readonly cellData: Float32Array;
  private readonly elevationWidth: number;
  private readonly summerColors: Float32Array;
  private readonly winterColors: Float32Array;
  private readonly shallow: Float32Array;
  private readonly tileX: SampleAxis;
  private readonly tileY: SampleAxis;
  private readonly cellX: SampleAxis;
  private readonly cellY: SampleAxis;

  constructor(
    readonly terrain: SmoothTerrain,
    assets: EarthAssets,
    masks: SmoothMasks,
    tiles: readonly number[],
  ) {
    const { width, height } = terrain;
    const { elevation } = assets;
    if (tiles.length !== width * height) throw new Error("tile count does not match the terrain");
    if (masks.land.length !== width * height * TILE_PX * TILE_PX || masks.lake.length !== masks.land.length) throw new Error("mask size does not match the terrain");
    this.tiles = tiles.slice();
    this.landMask = masks.land;
    this.lakeMask = masks.lake;
    this.elevationWidth = elevation.width;
    this.cellData = cellData(assets, terrain);
    const pixelWidth = width * TILE_PX;
    const pixelHeight = height * TILE_PX;
    this.tileX = sampleAxis(0, pixelWidth, 1 / TILE_PX, width, true);
    this.tileY = sampleAxis(0, pixelHeight, 1 / TILE_PX, height, false);
    this.cellX = sampleAxis(0, pixelWidth, elevation.sub / TILE_PX, elevation.width, true);
    this.cellY = sampleAxis(0, pixelHeight, elevation.sub / TILE_PX, elevation.height, false);
    this.summerColors = new Float32Array(width * height * 3);
    this.winterColors = new Float32Array(width * height * 3);
    this.shallow = new Float32Array(width * height);
    this.rebuildColors();
  }

  private rebuildColors(): void {
    const { width, height } = this.terrain;
    const known = new Uint8Array(width * height);
    for (let y = 0; y < height; y += 1) {
      const latitude = latitudeAt(this.terrain, y);
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        const kind = this.tiles[index] ?? WATER;
        this.shallow[index] = kind === SHALLOWS ? 1 : 0;
        if (isWaterKind(kind)) continue;
        known[index] = 1;
        const colorKind = kind === FARM ? GRASS : kind;
        const summer = latitudeStyle(colorKind, latitude).base;
        const winter = winterStyle(colorKind, latitude).base;
        this.summerColors.set([red(summer), green(summer), blue(summer)], index * 3);
        this.winterColors.set([red(winter), green(winter), blue(winter)], index * 3);
      }
    }
    for (const colors of [this.summerColors, this.winterColors]) {
      dilateChannels(colors, known, width, height, 3, true);
      blurChannels(colors, width, height, 3, true, COLOR_BLUR_PASSES);
    }
  }

  setTiles(changes: readonly TileChange[]): Array<{ x: number; y: number }> {
    const { width, height } = this.terrain;
    const changed: Array<{ x: number; y: number }> = [];
    let colorsMoved = false;
    for (const change of changes) {
      if (change.x < 0 || change.y < 0 || change.x >= width || change.y >= height) continue;
      const index = change.y * width + change.x;
      const before = this.tiles[index] ?? WATER;
      if (before === change.kind) continue;
      this.tiles[index] = change.kind;
      this.shallow[index] = change.kind === SHALLOWS ? 1 : 0;
      if (colorKindOf(before) !== colorKindOf(change.kind)) colorsMoved = true;
      changed.push({ x: change.x, y: change.y });
    }
    if (colorsMoved) this.rebuildColors();
    return changed;
  }

  paint(summerOut: Uint8ClampedArray, winterOut: Uint8ClampedArray, originX: number, originY: number, regionWidth: number, regionHeight: number): void {
    const worldWidth = this.terrain.width;
    const pixelWidth = worldWidth * TILE_PX;
    const cells = this.elevationWidth;
    const { tileX, tileY, cellX, cellY, summerColors, winterColors, shallow, cellData, landMask, lakeMask, tiles } = this;
    for (let row = 0; row < regionHeight; row += 1) {
      const gy = originY + row;
      const tileRow = Math.floor(gy / TILE_PX);
      const localRow = gy - tileRow * TILE_PX;
      const latitude = latitudeAt(this.terrain, tileRow);
      const absLat = Math.abs(this.terrain.lat_top - ((gy + 0.5) / TILE_PX) * this.terrain.deg_per_tile);
      const lakeIce = smoothstep(45, 60, absLat) * 0.75;
      const shelfIce = smoothstep(55, 68, absLat) * 0.6;
      const deepIce = smoothstep(68, 78, absLat) * 0.45;
      const snowSummer = snowLineMeters(absLat, false);
      const snowWinter = snowLineMeters(absLat, true);
      const farmSummer = latitudeStyle(FARM, latitude);
      const farmWinter = winterStyle(FARM, latitude);
      const farmSummerColor = localRow % 2 === 1 ? farmSummer.shade : farmSummer.base;
      const farmWinterColor = localRow % 2 === 1 ? farmWinter.shade : farmWinter.base;
      const ty0 = (tileY.first[gy] as number) * worldWidth;
      const ty1 = (tileY.second[gy] as number) * worldWidth;
      const twy = tileY.weight[gy] as number;
      const cy0 = (cellY.first[gy] as number) * cells;
      const cy1 = (cellY.second[gy] as number) * cells;
      const cwy = cellY.weight[gy] as number;
      for (let column = 0; column < regionWidth; column += 1) {
        const gx = originX + column;
        const pixel = gy * pixelWidth + gx;
        const twx = tileX.weight[gx] as number;
        const ta = ty0 + (tileX.first[gx] as number);
        const tb = ty0 + (tileX.second[gx] as number);
        const tc = ty1 + (tileX.first[gx] as number);
        const td = ty1 + (tileX.second[gx] as number);
        const w00 = (1 - twx) * (1 - twy);
        const w10 = twx * (1 - twy);
        const w01 = (1 - twx) * twy;
        const w11 = twx * twy;
        const cwx = cellX.weight[gx] as number;
        const ca = (cy0 + (cellX.first[gx] as number)) * CELL_STRIDE;
        const cb = (cy0 + (cellX.second[gx] as number)) * CELL_STRIDE;
        const cc = (cy1 + (cellX.first[gx] as number)) * CELL_STRIDE;
        const cd = (cy1 + (cellX.second[gx] as number)) * CELL_STRIDE;
        const c00 = (1 - cwx) * (1 - cwy);
        const c10 = cwx * (1 - cwy);
        const c01 = (1 - cwx) * cwy;
        const c11 = cwx * cwy;

        const alt = (cellData[ca + CELL_ALTITUDE] as number) * c00 + (cellData[cb + CELL_ALTITUDE] as number) * c10 + (cellData[cc + CELL_ALTITUDE] as number) * c01 + (cellData[cd + CELL_ALTITUDE] as number) * c11;
        const landFactor = (cellData[ca + CELL_LAND_FACTOR] as number) * c00 + (cellData[cb + CELL_LAND_FACTOR] as number) * c10 + (cellData[cc + CELL_LAND_FACTOR] as number) * c01 + (cellData[cd + CELL_LAND_FACTOR] as number) * c11;
        const shallowWeight = (shallow[ta] as number) * w00 + (shallow[tb] as number) * w10 + (shallow[tc] as number) * w01 + (shallow[td] as number) * w11;
        const shallowMix = shallowWeight * SHALLOW_TINT_AMOUNT;
        const lake = (lakeMask[pixel] as number) / 255;
        let waterR = ((cellData[ca + CELL_WATER_R] as number) * c00 + (cellData[cb + CELL_WATER_R] as number) * c10 + (cellData[cc + CELL_WATER_R] as number) * c01 + (cellData[cd + CELL_WATER_R] as number) * c11) * (1 - shallowMix) + SHALLOW_R * shallowMix;
        let waterG = ((cellData[ca + CELL_WATER_G] as number) * c00 + (cellData[cb + CELL_WATER_G] as number) * c10 + (cellData[cc + CELL_WATER_G] as number) * c01 + (cellData[cd + CELL_WATER_G] as number) * c11) * (1 - shallowMix) + SHALLOW_G * shallowMix;
        let waterB = ((cellData[ca + CELL_WATER_B] as number) * c00 + (cellData[cb + CELL_WATER_B] as number) * c10 + (cellData[cc + CELL_WATER_B] as number) * c01 + (cellData[cd + CELL_WATER_B] as number) * c11) * (1 - shallowMix) + SHALLOW_B * shallowMix;
        waterR = waterR * (1 - lake) + LAKE_R * lake;
        waterG = waterG * (1 - lake) + LAKE_G * lake;
        waterB = waterB * (1 - lake) + LAKE_B * lake;
        const shelf = Math.max(shallowWeight, (cellData[ca + CELL_SHELF] as number) * c00 + (cellData[cb + CELL_SHELF] as number) * c10 + (cellData[cc + CELL_SHELF] as number) * c01 + (cellData[cd + CELL_SHELF] as number) * c11);
        const ice = Math.min(0.85, lake * lakeIce + (1 - lake) * Math.max(shelfIce * shelf, deepIce));

        const land = ((landMask[pixel] as number) / 255) * (1 - lake);
        const snowS = smoothstep(snowSummer, snowSummer + SNOW_BAND_M, alt) * SNOW_MAX;
        const snowW = smoothstep(snowWinter, snowWinter + SNOW_BAND_M, alt) * SNOW_MAX;

        let summerR = (summerColors[ta * 3] as number) * w00 + (summerColors[tb * 3] as number) * w10 + (summerColors[tc * 3] as number) * w01 + (summerColors[td * 3] as number) * w11;
        let summerG = (summerColors[ta * 3 + 1] as number) * w00 + (summerColors[tb * 3 + 1] as number) * w10 + (summerColors[tc * 3 + 1] as number) * w01 + (summerColors[td * 3 + 1] as number) * w11;
        let summerB = (summerColors[ta * 3 + 2] as number) * w00 + (summerColors[tb * 3 + 2] as number) * w10 + (summerColors[tc * 3 + 2] as number) * w01 + (summerColors[td * 3 + 2] as number) * w11;
        let winterR = (winterColors[ta * 3] as number) * w00 + (winterColors[tb * 3] as number) * w10 + (winterColors[tc * 3] as number) * w01 + (winterColors[td * 3] as number) * w11;
        let winterG = (winterColors[ta * 3 + 1] as number) * w00 + (winterColors[tb * 3 + 1] as number) * w10 + (winterColors[tc * 3 + 1] as number) * w01 + (winterColors[td * 3 + 1] as number) * w11;
        let winterB = (winterColors[ta * 3 + 2] as number) * w00 + (winterColors[tb * 3 + 2] as number) * w10 + (winterColors[tc * 3 + 2] as number) * w01 + (winterColors[td * 3 + 2] as number) * w11;
        summerR += (red(SNOW_COLOR) - summerR) * snowS;
        summerG += (green(SNOW_COLOR) - summerG) * snowS;
        summerB += (blue(SNOW_COLOR) - summerB) * snowS;
        winterR += (red(SNOW_COLOR) - winterR) * snowW;
        winterG += (green(SNOW_COLOR) - winterG) * snowW;
        winterB += (blue(SNOW_COLOR) - winterB) * snowW;

        let landWeight = land;
        const tileColumn = Math.floor(gx / TILE_PX);
        if (tiles[tileRow * worldWidth + tileColumn] === FARM) {
          const localColumn = gx - tileColumn * TILE_PX;
          const edge = localColumn === 0 || localColumn === TILE_PX - 1 || localRow === 0 || localRow === TILE_PX - 1;
          const farmWeight = edge ? FARM_EDGE_WEIGHT : FARM_FILL_WEIGHT;
          summerR += (red(farmSummerColor) - summerR) * farmWeight;
          summerG += (green(farmSummerColor) - summerG) * farmWeight;
          summerB += (blue(farmSummerColor) - summerB) * farmWeight;
          winterR += (red(farmWinterColor) - winterR) * farmWeight;
          winterG += (green(farmWinterColor) - winterG) * farmWeight;
          winterB += (blue(farmWinterColor) - winterB) * farmWeight;
          landWeight = Math.max(landWeight, farmWeight);
        }

        const water = 1 - landWeight;
        const o = (row * regionWidth + column) * 4;
        summerOut[o] = waterR * water + summerR * landFactor * landWeight;
        summerOut[o + 1] = waterG * water + summerG * landFactor * landWeight;
        summerOut[o + 2] = waterB * water + summerB * landFactor * landWeight;
        summerOut[o + 3] = 255;
        const iceR = waterR + (red(ICE_COLOR) - waterR) * ice;
        const iceG = waterG + (green(ICE_COLOR) - waterG) * ice;
        const iceB = waterB + (blue(ICE_COLOR) - waterB) * ice;
        winterOut[o] = iceR * water + winterR * landFactor * landWeight;
        winterOut[o + 1] = iceG * water + winterG * landFactor * landWeight;
        winterOut[o + 2] = iceB * water + winterB * landFactor * landWeight;
        winterOut[o + 3] = 255;
      }
    }
  }
}

const PAINT_BAND_PX = 64;

export class SmoothPainter implements MapPainter {
  readonly smooth = true;
  readonly chunks: TerrainChunk[];
  private readonly surface: SmoothSurface;
  private readonly columns: number;
  private nextChunk = 0;
  private nextBand = 0;

  constructor(
    readonly terrain: TerrainView,
    assets: EarthAssets,
    tiles: readonly number[] = terrain.tiles,
    deferred = false,
  ) {
    this.surface = new SmoothSurface(terrain, assets, rasterizeMasks(assets, terrain.width, terrain.height), tiles);
    this.columns = chunkGrid(terrain.width, terrain.height).columns;
    this.chunks = chunkRects(terrain.width, terrain.height).map(createTerrainChunk);
    if (!deferred) this.paintFor(Number.POSITIVE_INFINITY);
  }

  get painted(): boolean {
    return this.nextChunk >= this.chunks.length;
  }

  paintFor(budgetMs: number): boolean {
    const started = performance.now();
    while (this.nextChunk < this.chunks.length) {
      const chunk = this.chunks[this.nextChunk] as TerrainChunk;
      const width = chunk.rect.width * TILE_PX;
      const height = chunk.rect.height * TILE_PX;
      const top = this.nextBand * PAINT_BAND_PX;
      this.paintRect(chunk, 0, top, width, Math.min(height, top + PAINT_BAND_PX));
      if (top + PAINT_BAND_PX >= height) {
        this.nextChunk += 1;
        this.nextBand = 0;
      } else {
        this.nextBand += 1;
      }
      if (performance.now() - started >= budgetMs) break;
    }
    return this.painted;
  }

  get width(): number {
    return this.terrain.width;
  }

  get height(): number {
    return this.terrain.height;
  }

  get tileKinds(): readonly number[] {
    return this.surface.tiles;
  }

  riverAt(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.terrain.width || y >= this.terrain.height) return false;
    return ((this.terrain.flags[y * this.terrain.width + x] ?? 0) & TILE_FLAG_RIVER) !== 0;
  }

  private paintRect(chunk: TerrainChunk, x0: number, y0: number, x1: number, y1: number): void {
    const regionWidth = x1 - x0;
    const regionHeight = y1 - y0;
    if (regionWidth <= 0 || regionHeight <= 0) return;
    const summer = chunk.ctx.createImageData(regionWidth, regionHeight);
    const winter = chunk.winterCtx.createImageData(regionWidth, regionHeight);
    this.surface.paint(summer.data, winter.data, chunk.rect.x * TILE_PX + x0, chunk.rect.y * TILE_PX + y0, regionWidth, regionHeight);
    chunk.ctx.putImageData(summer, x0, y0);
    chunk.winterCtx.putImageData(winter, x0, y0);
  }

  private chunkAt(x: number, y: number): TerrainChunk | undefined {
    return this.chunks[Math.floor(y / CHUNK_TILES) * this.columns + Math.floor(x / CHUNK_TILES)];
  }

  applyChanges(changes: readonly TileChange[]): TerrainChunk[] {
    const { width, height } = this.terrain;
    const changed = this.surface.setTiles(changes);
    if (changed.length === 0) return [];
    const bounds = new Map<TerrainChunk, { left: number; top: number; right: number; bottom: number }>();
    for (const { x, y } of changed) {
      for (let dy = -REPAINT_RADIUS; dy <= REPAINT_RADIUS; dy += 1) {
        const ty = y + dy;
        if (ty < 0 || ty >= height) continue;
        for (let dx = -REPAINT_RADIUS; dx <= REPAINT_RADIUS; dx += 1) {
          const tx = wrapIndex(x + dx, width);
          const chunk = this.chunkAt(tx, ty);
          if (!chunk) continue;
          const box = bounds.get(chunk);
          if (!box) bounds.set(chunk, { left: tx, top: ty, right: tx, bottom: ty });
          else {
            box.left = Math.min(box.left, tx);
            box.top = Math.min(box.top, ty);
            box.right = Math.max(box.right, tx);
            box.bottom = Math.max(box.bottom, ty);
          }
        }
      }
    }
    for (const [chunk, box] of bounds) {
      this.paintRect(
        chunk,
        (box.left - chunk.rect.x) * TILE_PX,
        (box.top - chunk.rect.y) * TILE_PX,
        (box.right + 1 - chunk.rect.x) * TILE_PX,
        (box.bottom + 1 - chunk.rect.y) * TILE_PX,
      );
    }
    return Array.from(bounds.keys());
  }
}

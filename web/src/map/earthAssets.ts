import type { TerrainView } from "../sim/types";

export const ASSET_VERSION = 1;
export const ELEVATION_FILE = "earth/earth-elevation.bin";
export const VECTORS_FILE = "earth/earth-vectors.bin";

export interface ElevationGrid {
  width: number;
  height: number;
  sub: number;
  lon0: number;
  latTop: number;
  landMax: number;
  seaMax: number;
  codes: Uint8Array;
}

export interface EarthLine {
  closed: boolean;
  rank: number;
  runs: Float32Array[];
}

export interface EarthVectors {
  width: number;
  height: number;
  quant: number;
  lon0: number;
  latTop: number;
  land: EarthLine[];
  lakes: EarthLine[];
  rivers: EarthLine[];
}

export interface EarthAssets {
  elevation: ElevationGrid;
  vectors: EarthVectors;
}

class ByteReader {
  private offset = 0;
  private readonly view: DataView;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get position(): number {
    return this.offset;
  }

  get remaining(): number {
    return this.bytes.length - this.offset;
  }

  private need(count: number): void {
    if (this.offset + count > this.bytes.length) throw new Error("earth asset is truncated");
  }

  magic(expected: string): void {
    this.need(4);
    const found = String.fromCharCode(...this.bytes.subarray(this.offset, this.offset + 4));
    if (found !== expected) throw new Error(`earth asset magic ${found} is not ${expected}`);
    this.offset += 4;
  }

  u8(): number {
    this.need(1);
    return this.bytes[this.offset++] as number;
  }

  u16(): number {
    this.need(2);
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }

  i16(): number {
    this.need(2);
    const value = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return value;
  }

  u32(): number {
    this.need(4);
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  varint(): number {
    let value = 0;
    let scale = 1;
    for (let index = 0; index < 6; index += 1) {
      const byte = this.u8();
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
      scale *= 128;
    }
    throw new Error("earth asset varint is too long");
  }

  slice(count: number): Uint8Array {
    this.need(count);
    const out = this.bytes.subarray(this.offset, this.offset + count);
    this.offset += count;
    return out;
  }
}

export function unzigzag(value: number): number {
  return value % 2 === 0 ? value / 2 : -(value + 1) / 2;
}

export function unfilterRows(filtered: Uint8Array, width: number, height: number): Uint8Array {
  if (filtered.length !== (width + 1) * height) throw new Error("earth elevation rows do not match the header");
  const out = new Uint8Array(width * height);
  for (let row = 0; row < height; row += 1) {
    const kind = filtered[row * (width + 1)] as number;
    const source = row * (width + 1) + 1;
    const target = row * width;
    for (let column = 0; column < width; column += 1) {
      const raw = filtered[source + column] as number;
      let predictor = 0;
      if (kind === 1) predictor = column > 0 ? (out[target + column - 1] as number) : 0;
      else if (kind === 2) predictor = row > 0 ? (out[target - width + column] as number) : 0;
      else if (kind !== 0) throw new Error(`unknown earth elevation row filter ${kind}`);
      out[target + column] = (raw + predictor) & 0xff;
    }
  }
  return out;
}

export function decodeElevation(bytes: Uint8Array): ElevationGrid {
  const reader = new ByteReader(bytes);
  reader.magic("TCEL");
  const version = reader.u16();
  if (version !== ASSET_VERSION) throw new Error(`earth elevation version ${version} is not supported`);
  const width = reader.u16();
  const height = reader.u16();
  const sub = reader.u16();
  const lon0 = reader.i16() / 10;
  const latTop = reader.i16() / 10;
  const landMax = reader.u16();
  const seaMax = reader.u16();
  const codes = unfilterRows(reader.slice(reader.remaining), width, height);
  return { width, height, sub, lon0, latTop, landMax, seaMax, codes };
}

function readLines(reader: ByteReader, quant: number): EarthLine[] {
  const count = reader.u32();
  const lines: EarthLine[] = [];
  for (let index = 0; index < count; index += 1) {
    const flags = reader.u8();
    const runCount = reader.varint();
    const runs: Float32Array[] = [];
    let x = 0;
    let y = 0;
    for (let run = 0; run < runCount; run += 1) {
      const points = reader.varint();
      const coords = new Float32Array(points * 2);
      for (let point = 0; point < points; point += 1) {
        x += unzigzag(reader.varint());
        y += unzigzag(reader.varint());
        coords[point * 2] = x / quant;
        coords[point * 2 + 1] = y / quant;
      }
      runs.push(coords);
    }
    lines.push({ closed: (flags & 1) === 1, rank: flags >> 4, runs });
  }
  return lines;
}

export function decodeVectors(bytes: Uint8Array): EarthVectors {
  const reader = new ByteReader(bytes);
  reader.magic("TCEV");
  const version = reader.u16();
  if (version !== ASSET_VERSION) throw new Error(`earth vectors version ${version} is not supported`);
  const width = reader.u16();
  const height = reader.u16();
  const quant = reader.u16();
  const lon0 = reader.i16() / 10;
  const latTop = reader.i16() / 10;
  const sections = reader.u16();
  if (sections !== 3 || quant <= 0) throw new Error("earth vectors header is not valid");
  const land = readLines(reader, quant);
  const lakes = readLines(reader, quant);
  const rivers = readLines(reader, quant);
  return { width, height, quant, lon0, latTop, land, lakes, rivers };
}

export function altitudeOfCode(grid: Pick<ElevationGrid, "landMax" | "seaMax">, code: number): number {
  if (code >= 128) {
    const t = (code - 128) / 127;
    return grid.landMax * t * t;
  }
  const t = (127 - code) / 127;
  return -grid.seaMax * t * t;
}

const HEADER_TOLERANCE_DEG = 0.06;

export function assetsMatchTerrain(assets: EarthAssets, terrain: Pick<TerrainView, "map" | "width" | "height" | "lon0" | "lat_top" | "deg_per_tile">): boolean {
  if (terrain.map !== "Earth" || !(terrain.deg_per_tile > 0)) return false;
  const { elevation, vectors } = assets;
  if (Math.abs(terrain.deg_per_tile * terrain.width - 360) > 0.01) return false;
  if (vectors.width !== terrain.width || vectors.height !== terrain.height) return false;
  if (elevation.width !== terrain.width * elevation.sub || elevation.height !== terrain.height * elevation.sub) return false;
  for (const header of [elevation, vectors]) {
    if (Math.abs(header.lon0 - terrain.lon0) > HEADER_TOLERANCE_DEG || Math.abs(header.latTop - terrain.lat_top) > HEADER_TOLERANCE_DEG) return false;
  }
  return true;
}

export async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function decodeEarthAssets(elevationZ: Uint8Array, vectorsZ: Uint8Array): Promise<EarthAssets> {
  const [elevationBytes, vectorBytes] = await Promise.all([inflate(elevationZ), inflate(vectorsZ)]);
  return { elevation: decodeElevation(elevationBytes), vectors: decodeVectors(vectorBytes) };
}

async function fetchBytes(url: string): Promise<Uint8Array> {
  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

let pending: Promise<EarthAssets | null> | null = null;

export function earthAssetsSupported(): boolean {
  return typeof DecompressionStream === "function" && typeof fetch === "function" && typeof Blob === "function";
}

export function loadEarthAssets(base: string = import.meta.env.BASE_URL): Promise<EarthAssets | null> {
  if (pending) return pending;
  if (!earthAssetsSupported()) {
    pending = Promise.resolve(null);
    return pending;
  }
  const root = base.endsWith("/") ? base : `${base}/`;
  const version = typeof __EARTH_ASSETS_HASH__ === "undefined" ? "" : __EARTH_ASSETS_HASH__;
  const url = (file: string) => (version.length > 0 ? `${root}${file}?v=${version}` : `${root}${file}`);
  pending = Promise.all([fetchBytes(url(ELEVATION_FILE)), fetchBytes(url(VECTORS_FILE))])
    .then(([elevation, vectors]) => decodeEarthAssets(elevation, vectors))
    .catch((error: unknown) => {
      console.warn("Smooth map assets could not be loaded; using classic tiles.", error);
      return null;
    });
  return pending;
}

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  altitudeOfCode,
  assetsMatchTerrain,
  decodeEarthAssets,
  decodeElevation,
  decodeVectors,
  inflate,
  unfilterRows,
  unzigzag,
  type EarthAssets,
} from "./earthAssets";
import { lonLatToTile } from "./earthGrid";

const EARTH_TERRAIN = { map: "Earth" as const, width: 256, height: 96, lon0: -30, lat_top: 78, deg_per_tile: 1.40625 };

function asset(path: string): Uint8Array {
  return readFileSync(new URL(path, import.meta.url));
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function header(magic: string, values: Array<[number, "u16" | "i16"]>): number[] {
  const bytes = [...magic].map((char) => char.charCodeAt(0));
  for (const [value, kind] of values) {
    const raw = kind === "i16" && value < 0 ? value + 0x10000 : value;
    bytes.push(raw & 0xff, (raw >> 8) & 0xff);
  }
  return bytes;
}

function varint(value: number, out: number[]): void {
  let rest = value;
  while (rest >= 0x80) {
    out.push((rest & 0x7f) | 0x80);
    rest = Math.floor(rest / 128);
  }
  out.push(rest);
}

function zigzag(value: number): number {
  return value >= 0 ? value * 2 : -value * 2 - 1;
}

let realAssets: Promise<EarthAssets> | null = null;

function loadReal(): Promise<EarthAssets> {
  realAssets ??= decodeEarthAssets(asset("../../public/earth/earth-elevation.bin"), asset("../../public/earth/earth-vectors.bin"));
  return realAssets;
}

function codeAt(assets: EarthAssets, lon: number, lat: number): number {
  const { elevation } = assets;
  const tile = lonLatToTile({ width: 256, height: 96, lon0: -30, latTop: 78, degPerTile: 1.40625 }, lon, lat);
  const column = Math.floor(tile.x * elevation.sub);
  const row = Math.floor(tile.y * elevation.sub);
  return elevation.codes[row * elevation.width + column] as number;
}

describe("earth asset decoding", () => {
  it("undoes zigzag encoding", () => {
    expect([0, 1, 2, 3, 4, 199].map(unzigzag)).toEqual([0, -1, 1, -2, 2, -100]);
  });

  it("undoes the none, sub and up row filters", () => {
    const filtered = Uint8Array.from([0, 10, 20, 30, 1, 5, 1, 255, 2, 1, 2, 3]);
    expect(Array.from(unfilterRows(filtered, 3, 3))).toEqual([10, 20, 30, 5, 6, 5, 6, 8, 8]);
  });

  it("rejects rows that do not match the header", () => {
    expect(() => unfilterRows(new Uint8Array(5), 3, 2)).toThrow();
    expect(() => unfilterRows(Uint8Array.from([7, 1, 2]), 2, 1)).toThrow();
  });

  it("maps codes to metres above and below sea level", () => {
    const grid = { landMax: 7000, seaMax: 8000 };
    expect(altitudeOfCode(grid, 128)).toBe(0);
    expect(altitudeOfCode(grid, 255)).toBe(7000);
    expect(altitudeOfCode(grid, 127)).toBe(-0);
    expect(altitudeOfCode(grid, 0)).toBe(-8000);
    expect(altitudeOfCode(grid, 200)).toBeGreaterThan(altitudeOfCode(grid, 150));
  });

  it("round-trips a small elevation grid through deflate", async () => {
    const bytes = header("TCEL", [
      [1, "u16"],
      [2, "u16"],
      [2, "u16"],
      [1, "u16"],
      [-300, "i16"],
      [780, "i16"],
      [7000, "u16"],
      [8000, "u16"],
    ]);
    bytes.push(0, 128, 255, 2, 0, 1);
    const grid = decodeElevation(await inflate(await deflate(Uint8Array.from(bytes))));
    expect(grid).toMatchObject({ width: 2, height: 2, sub: 1, lon0: -30, latTop: 78, landMax: 7000, seaMax: 8000 });
    expect(Array.from(grid.codes)).toEqual([128, 255, 128, 0]);
  });

  it("decodes runs of delta-coded points in tile units", () => {
    const bytes = header("TCEV", [
      [1, "u16"],
      [256, "u16"],
      [96, "u16"],
      [64, "u16"],
      [-300, "i16"],
      [780, "i16"],
      [3, "u16"],
    ]);
    const body: number[] = [1, 0, 0, 0, 1 | (2 << 4), 2];
    varint(2, body);
    for (const delta of [64, 128, 64, 0]) varint(zigzag(delta), body);
    varint(1, body);
    for (const delta of [-192, 64]) varint(zigzag(delta), body);
    body.push(0, 0, 0, 0, 0, 0, 0, 0);
    const vectors = decodeVectors(Uint8Array.from([...bytes, ...body]));
    expect(vectors.land).toHaveLength(1);
    const line = vectors.land[0]!;
    expect(line.closed).toBe(true);
    expect(line.rank).toBe(2);
    expect(Array.from(line.runs[0]!)).toEqual([1, 2, 2, 2]);
    expect(Array.from(line.runs[1]!)).toEqual([-1, 3]);
    expect(vectors.lakes).toEqual([]);
    expect(vectors.rivers).toEqual([]);
  });

  it("rejects the wrong magic and truncated data", () => {
    expect(() => decodeVectors(Uint8Array.from([1, 2, 3, 4, 5, 6]))).toThrow();
    expect(() => decodeElevation(Uint8Array.from(header("TCEL", [[1, "u16"]])))).toThrow();
  });
});

describe("committed earth render assets", () => {
  it("use the same grid as the simulation's Earth asset", async () => {
    const sim = asset("../../../crates/civ-core/assets/earth_256x96.bin");
    const view = new DataView(sim.buffer, sim.byteOffset, sim.byteLength);
    expect(String.fromCharCode(...sim.subarray(0, 4))).toBe("TCEA");
    const simGrid = { width: view.getUint16(6, true), height: view.getUint16(8, true), lon0: view.getInt16(10, true) / 10, latTop: view.getInt16(12, true) / 10 };
    const { elevation, vectors } = await loadReal();
    expect(simGrid).toEqual({ width: 256, height: 96, lon0: -30, latTop: 78 });
    expect({ width: vectors.width, height: vectors.height, lon0: vectors.lon0, latTop: vectors.latTop }).toEqual(simGrid);
    expect({ width: elevation.width / elevation.sub, height: elevation.height / elevation.sub, lon0: elevation.lon0, latTop: elevation.latTop }).toEqual(simGrid);
    expect(elevation.sub).toBe(4);
  });

  it("agree with the simulation's land and water tiles", async () => {
    const sim = asset("../../../crates/civ-core/assets/earth_256x96.bin");
    const { elevation } = await loadReal();
    let agree = 0;
    let total = 0;
    for (let y = 0; y < 96; y += 1) {
      for (let x = 0; x < 256; x += 1) {
        const kind = (sim[16 + y * 256 + x] as number) & 0x0f;
        const simLand = kind !== 0 && kind !== 9;
        let landCells = 0;
        for (let dy = 0; dy < 4; dy += 1) {
          for (let dx = 0; dx < 4; dx += 1) {
            if ((elevation.codes[(y * 4 + dy) * elevation.width + x * 4 + dx] as number) >= 128) landCells += 1;
          }
        }
        if (simLand === landCells >= 8) agree += 1;
        total += 1;
      }
    }
    expect(agree / total).toBeGreaterThan(0.95);
  });

  it("place mountains, oceans and deltas where they are", async () => {
    const assets = await loadReal();
    const grid = assets.elevation;
    expect(altitudeOfCode(grid, codeAt(assets, 86.9, 28.0))).toBeGreaterThan(3000);
    expect(altitudeOfCode(grid, codeAt(assets, -150, 0))).toBeLessThan(-3000);
    expect(codeAt(assets, 31.2, 30.5)).toBeGreaterThanOrEqual(128);
    expect(altitudeOfCode(grid, codeAt(assets, -68, -18))).toBeGreaterThan(2500);
    expect(codeAt(assets, -40, 40)).toBeLessThan(128);
  });

  it("carry coastlines, lakes and ranked rivers inside the map", async () => {
    const { vectors } = await loadReal();
    expect(vectors.land.length).toBeGreaterThan(500);
    expect(vectors.lakes.length).toBeGreaterThan(100);
    expect(vectors.rivers.length).toBeGreaterThan(50);
    expect(vectors.rivers.every((line) => !line.closed && line.rank >= 1 && line.rank <= 3)).toBe(true);
    expect(vectors.land.every((line) => line.closed)).toBe(true);
    for (const line of vectors.land) {
      for (const run of line.runs) {
        for (let index = 0; index < run.length; index += 2) {
          expect(run[index]).toBeGreaterThanOrEqual(-0.001);
          expect(run[index]).toBeLessThan(512);
        }
      }
    }
  });

  it("match an Earth terrain and refuse any other grid", async () => {
    const assets = await loadReal();
    expect(assetsMatchTerrain(assets, EARTH_TERRAIN)).toBe(true);
    expect(assetsMatchTerrain(assets, { ...EARTH_TERRAIN, map: "Island" })).toBe(false);
    expect(assetsMatchTerrain(assets, { ...EARTH_TERRAIN, lon0: -20 })).toBe(false);
    expect(assetsMatchTerrain(assets, { ...EARTH_TERRAIN, width: 128, deg_per_tile: 2.8125 })).toBe(false);
  });
});

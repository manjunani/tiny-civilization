import { describe, expect, it } from "vitest";
import {
  depthColor,
  dilateChannels,
  earthSpec,
  elevationFields,
  hillshade,
  lonLatToTile,
  sampleAxis,
  sampleBilinear,
  shadeFactor,
  snowLineMeters,
  tileToLonLat,
  wrapIndex,
  wrapLon,
  type GridSpec,
} from "./earthGrid";
import { latitudeAt } from "./geo";

const SPEC: GridSpec = { width: 256, height: 96, lon0: -30, latTop: 78, degPerTile: 1.40625 };
const TERRAIN = { map: "Earth" as const, width: 256, height: 96, lon0: -30, lat_top: 78, deg_per_tile: 1.40625 };

function pythonTileCenter(x: number, y: number): { lat: number; lon: number } {
  const deg = 360 / 256;
  const lon = ((((-30 + (x + 0.5) * deg + 180) % 360) + 360) % 360) - 180;
  return { lat: 78 - (y + 0.5) * deg, lon };
}

describe("earth projection", () => {
  it("reads the grid from an Earth terrain only", () => {
    expect(earthSpec(TERRAIN)).toEqual(SPEC);
    expect(earthSpec({ ...TERRAIN, map: "Island" })).toBeNull();
    expect(earthSpec({ ...TERRAIN, deg_per_tile: 0 })).toBeNull();
  });

  it("puts tile centres where the generator and the simulation put them", () => {
    for (const [x, y] of [
      [0, 0],
      [21, 34],
      [127, 50],
      [255, 95],
    ] as const) {
      const expected = pythonTileCenter(x, y);
      const center = tileToLonLat(SPEC, x + 0.5, y + 0.5);
      expect(center.lon).toBeCloseTo(expected.lon, 9);
      expect(center.lat).toBeCloseTo(expected.lat, 9);
      expect(center.lat).toBeCloseTo(latitudeAt(TERRAIN, y) as number, 9);
      const back = lonLatToTile(SPEC, center.lon, center.lat);
      expect(back.x).toBeCloseTo(x + 0.5, 9);
      expect(back.y).toBeCloseTo(y + 0.5, 9);
    }
  });

  it("starts columns at 30 W and runs rows from 78 N to 57 S", () => {
    expect(lonLatToTile(SPEC, -30, 78)).toEqual({ x: 0, y: 0 });
    expect(lonLatToTile(SPEC, 150, -57)).toEqual({ x: 128, y: 96 });
    expect(lonLatToTile(SPEC, 180, 0).x).toBeCloseTo(149.333, 3);
    expect(lonLatToTile(SPEC, -180, 0).x).toBeCloseTo(149.333, 3);
  });

  it("wraps at the mid-Atlantic seam", () => {
    expect(lonLatToTile(SPEC, -30.001, 0).x).toBeCloseTo(255.9993, 3);
    expect(lonLatToTile(SPEC, -29.999, 0).x).toBeCloseTo(0.0007, 3);
    expect(lonLatToTile(SPEC, 330, 0).x).toBeCloseTo(0, 9);
    expect(wrapLon(190)).toBe(-170);
    expect(wrapLon(-190)).toBe(170);
    expect(wrapIndex(-1, 256)).toBe(255);
    expect(wrapIndex(256, 256)).toBe(0);
  });
});

describe("bilinear sampling", () => {
  const grid = Float32Array.from([0, 10, 20, 30, 40, 50, 60, 70]);

  it("returns cell values at cell centres and blends between them", () => {
    expect(sampleBilinear(grid, 4, 2, 1.5, 0.5, false)).toBe(10);
    expect(sampleBilinear(grid, 4, 2, 2, 0.5, false)).toBe(15);
    expect(sampleBilinear(grid, 4, 2, 1.5, 1, false)).toBe(30);
    expect(sampleBilinear(grid, 4, 2, 2, 1, false)).toBe(35);
  });

  it("clamps at the edges without wrap and wraps across the seam with it", () => {
    expect(sampleBilinear(grid, 4, 2, 0, 0.5, false)).toBe(0);
    expect(sampleBilinear(grid, 4, 2, 0, 0.5, true)).toBe(15);
    expect(sampleBilinear(grid, 4, 2, 4, 0.5, true)).toBe(15);
    expect(sampleBilinear(grid, 4, 2, 1.5, -3, true)).toBe(10);
  });

  it("precomputed axes give the same samples as direct sampling", () => {
    const pixels = 32;
    const axisX = sampleAxis(0, pixels, 4 / pixels, 4, true);
    const axisY = sampleAxis(0, 16, 2 / 16, 2, false);
    for (const px of [0, 3, 15, 16, 31]) {
      for (const py of [0, 7, 15]) {
        const tx = axisX.weight[px] as number;
        const ty = axisY.weight[py] as number;
        const at = (column: number, row: number) => grid[row * 4 + column] as number;
        const value =
          (at(axisX.first[px] as number, axisY.first[py] as number) * (1 - tx) + at(axisX.second[px] as number, axisY.first[py] as number) * tx) * (1 - ty) +
          (at(axisX.first[px] as number, axisY.second[py] as number) * (1 - tx) + at(axisX.second[px] as number, axisY.second[py] as number) * tx) * ty;
        expect(value).toBeCloseTo(sampleBilinear(grid, 4, 2, ((px + 0.5) * 4) / pixels, ((py + 0.5) * 2) / 16, true), 4);
      }
    }
  });
});

describe("hillshade", () => {
  const options = { cellDeg: 0.35, latTop: 10, wrapX: false, exaggeration: 20 };

  it("leaves flat ground at exactly one", () => {
    const flat = new Float32Array(16).fill(500);
    for (const value of hillshade(flat, 4, 4, options)) expect(value).toBeCloseTo(1, 9);
  });

  it("lights slopes that face the north-west and darkens those that face the south-east", () => {
    const width = 5;
    const risingToSouthEast = new Float32Array(25);
    const risingToNorthWest = new Float32Array(25);
    for (let y = 0; y < 5; y += 1) {
      for (let x = 0; x < width; x += 1) {
        risingToSouthEast[y * width + x] = (x + y) * 100;
        risingToNorthWest[y * width + x] = (8 - x - y) * 100;
      }
    }
    const lit = hillshade(risingToSouthEast, width, 5, options)[12] as number;
    const dark = hillshade(risingToNorthWest, width, 5, options)[12] as number;
    expect(lit).toBeGreaterThan(1);
    expect(dark).toBeLessThan(1);
  });

  it("reads the far column across the seam when the map wraps", () => {
    const field = new Float32Array(12);
    for (let y = 0; y < 3; y += 1) field[y * 4 + 3] = 1000;
    const wrapped = hillshade(field, 4, 3, { ...options, wrapX: true });
    const clamped = hillshade(field, 4, 3, options);
    expect(wrapped[4]).toBeLessThan(1);
    expect(clamped[4]).toBeCloseTo(1, 9);
    expect(wrapped[6]).toBeGreaterThan(1);
  });

  it("turns relief into a bounded brightness factor", () => {
    expect(shadeFactor(1, 0.8, 0.5, 1.5)).toBe(1);
    expect(shadeFactor(2, 0.8, 0.5, 1.5)).toBe(1.5);
    expect(shadeFactor(0.5, 0.8, 0.5, 1.5)).toBeCloseTo(0.6, 9);
    expect(shadeFactor(-3, 0.8, 0.5, 1.5)).toBe(0.5);
  });
});

describe("earth fields and colours", () => {
  it("splits elevation codes into altitude and depth", () => {
    const grid = { width: 3, height: 1, sub: 1, lon0: -30, latTop: 78, landMax: 7000, seaMax: 8000, codes: Uint8Array.from([255, 128, 0]) };
    const { altitude, depth } = elevationFields(grid);
    expect(Array.from(altitude)).toEqual([7000, 0, 0]);
    expect(Array.from(depth)).toEqual([0, 0, 8000]);
  });

  it("fills unknown cells from their nearest known neighbours, across the seam", () => {
    const values = Float32Array.from([10, 0, 0, 30]);
    const known = Uint8Array.from([1, 0, 0, 1]);
    dilateChannels(values, known, 4, 1, 1, false);
    expect(Array.from(values)).toEqual([10, 10, 30, 30]);
    const wrapped = Float32Array.from([0, 20, 0, 0, 0]);
    dilateChannels(wrapped, Uint8Array.from([0, 1, 0, 0, 0]), 5, 1, 1, true);
    expect(Array.from(wrapped)).toEqual([20, 20, 20, 20, 20]);
  });

  it("darkens water with depth", () => {
    const brightness = (color: number) => ((color >> 16) & 0xff) + ((color >> 8) & 0xff) + (color & 0xff);
    const depths = [0, 30, 150, 800, 2500, 5000, 9000];
    for (let index = 1; index < depths.length; index += 1) {
      expect(brightness(depthColor(depths[index] as number))).toBeLessThanOrEqual(brightness(depthColor(depths[index - 1] as number)));
    }
    expect(depthColor(9000)).toBe(depthColor(5500));
  });

  it("lowers the snow line toward the poles and in winter outside the tropics", () => {
    expect(snowLineMeters(10, false)).toBe(5600);
    expect(snowLineMeters(45, false)).toBeLessThan(snowLineMeters(30, false));
    expect(snowLineMeters(75, false)).toBe(600);
    expect(snowLineMeters(10, true)).toBe(5600);
    expect(snowLineMeters(50, true)).toBeLessThan(snowLineMeters(50, false));
  });
});

import { describe, expect, it } from "vitest";
import { normalizeFrame, normalizeTerrain } from "./normalize";
import type { Frame } from "./types";

describe("normalizeTerrain", () => {
  it("gives an old Island terrain the new fields", () => {
    expect(normalizeTerrain({ width: 2, height: 1, tiles: [0, 2] })).toEqual({
      width: 2,
      height: 1,
      tiles: [0, 2],
      map: "Island",
      flags: [0, 0],
      labels: [],
      lat_top: 0,
      lon0: 0,
      deg_per_tile: 0,
    });
  });

  it("keeps Earth fields and drops broken labels", () => {
    const terrain = normalizeTerrain({
      width: 2,
      height: 1,
      tiles: [9, 8],
      map: "Earth",
      flags: [1],
      labels: [{ name: "Deep", kind: "Ocean", x: 1, y: 0, radius: 9 }, { kind: "Sea" }, { name: "Odd", kind: "Continent", x: 0, y: 0, radius: 1 }],
      lat_top: 78,
      lon0: -30,
      deg_per_tile: 1.40625,
    });
    expect(terrain.map).toBe("Earth");
    expect(terrain.flags).toEqual([1, 0]);
    expect(terrain.labels.map((label) => label.kind)).toEqual(["Ocean", "Region"]);
    expect(terrain.lon0).toBe(-30);
  });
});

describe("normalizeFrame", () => {
  it("leaves weather cells and local season optional", () => {
    expect(normalizeFrame({ tick: 1 } as Frame).weather_cells).toBeUndefined();
    const withCells = normalizeFrame({ tick: 1, weather_cells: ["Rain"], local_season: "Summer" } as unknown as Frame);
    expect(withCells.weather_cells).toEqual(["Rain"]);
    expect(withCells.local_season).toBe("Summer");
  });
});

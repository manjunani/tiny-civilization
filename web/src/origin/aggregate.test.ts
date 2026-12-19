import { describe, expect, it } from "vitest";
import { countSpecies, densestTileOf, populationOf, summarizeTiles } from "./aggregate";
import { emptyColumns } from "./frameCodec";

function columnsOf(rows: [x: number, y: number, species: number, hue: number][]) {
  const columns = emptyColumns(rows.length);
  rows.forEach(([x, y, species, hue], index) => {
    columns.x[index] = x;
    columns.y[index] = y;
    columns.species[index] = species;
    columns.hue[index] = hue;
  });
  return columns;
}

describe("summarizeTiles", () => {
  it("counts organisms per tile and picks the most common species with its hue", () => {
    const columns = columnsOf([
      [0, 0, 3, 10],
      [1, 2, 7, 70],
      [3, 3, 7, 71],
      [4, 0, 9, 90],
      [7, 7, 2, 20],
    ]);
    const tiles = summarizeTiles(columns, 5, 2, 2);
    expect(Array.from(tiles.density)).toEqual([3, 1, 0, 1]);
    expect(tiles.dominantSpecies[0]).toBe(7);
    expect(tiles.dominantHue[0]).toBe(70);
    expect(tiles.dominantSpecies[1]).toBe(9);
    expect(tiles.dominantSpecies[3]).toBe(2);
  });

  it("breaks ties toward the lower species id and ignores organisms off the grid", () => {
    const columns = columnsOf([
      [0, 0, 8, 80],
      [1, 1, 4, 40],
      [400, 0, 1, 1],
    ]);
    const tiles = summarizeTiles(columns, 3, 2, 1);
    expect(tiles.dominantSpecies[0]).toBe(4);
    expect(tiles.dominantHue[0]).toBe(40);
    expect(Array.from(tiles.density)).toEqual([2, 0]);
  });
});

describe("countSpecies", () => {
  it("returns species sorted with their counts and looks them up", () => {
    const counts = countSpecies(columnsOf([[0, 0, 9, 0], [0, 0, 2, 0], [0, 0, 9, 0]]), 3);
    expect(Array.from(counts.species)).toEqual([2, 9]);
    expect(Array.from(counts.count)).toEqual([1, 2]);
    expect(populationOf(counts, 9)).toBe(2);
    expect(populationOf(counts, 5)).toBe(0);
  });
});

describe("densestTileOf", () => {
  it("finds the tile where a species is most numerous", () => {
    const columns = columnsOf([
      [40, 8, 6, 0],
      [41, 9, 6, 0],
      [0, 0, 6, 0],
      [42, 10, 1, 0],
    ]);
    expect(densestTileOf(columns, 4, 6)).toEqual({ x: 10, y: 2 });
    expect(densestTileOf(columns, 4, 99)).toBeNull();
  });
});

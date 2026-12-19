import { describe, expect, it } from "vitest";
import {
  distanceToTable,
  EARTH_TABLE_DEPTH_M,
  EARTH_TABLE_WIDTH_M,
  fitLayoutToSurface,
  ISLAND_TABLE_SIDE_M,
  layoutFor,
  localToTile,
  MIN_TABLE_WIDTH_M,
  rayPlaneHit,
  rayToTile,
  reliefScale,
  SURFACE_MARGIN_M,
  tileToLocal,
} from "./layout";

describe("layoutFor", () => {
  it("lays Earth out as a 0.96 m by 0.36 m diorama with 3.75 mm tiles", () => {
    const layout = layoutFor(256, 96, true);
    expect(layout.width).toBeCloseTo(EARTH_TABLE_WIDTH_M, 6);
    expect(layout.depth).toBeCloseTo(EARTH_TABLE_DEPTH_M, 6);
    expect(layout.tile).toBeCloseTo(0.00375, 6);
  });

  it("fits an island map inside a 0.5 m square", () => {
    const layout = layoutFor(64, 48, false);
    expect(layout.width).toBeCloseTo(ISLAND_TABLE_SIDE_M, 6);
    expect(layout.depth).toBeLessThan(ISLAND_TABLE_SIDE_M);
    expect(layout.depth / layout.width).toBeCloseTo(48 / 64, 6);
  });
});

describe("tile and table transforms", () => {
  const layout = layoutFor(256, 96, true);

  it("puts tile centres symmetric about the table centre", () => {
    const first = tileToLocal(layout, 0, 0);
    const last = tileToLocal(layout, 255, 95);
    expect(first.x).toBeCloseTo(-last.x, 9);
    expect(first.z).toBeCloseTo(-last.z, 9);
    expect(first.x).toBeCloseTo(-layout.width / 2 + layout.tile / 2, 9);
  });

  it("round-trips every corner and the middle tile", () => {
    for (const [x, y] of [
      [0, 0],
      [255, 0],
      [0, 95],
      [255, 95],
      [128, 48],
    ] as const) {
      const local = tileToLocal(layout, x, y);
      expect(localToTile(layout, local.x, local.z)).toEqual({ x, y });
    }
  });

  it("returns null off the table edge", () => {
    expect(localToTile(layout, layout.width / 2 + 0.001, 0)).toBeNull();
    expect(localToTile(layout, 0, -layout.depth / 2 - 0.001)).toBeNull();
  });

  it("finds the tile under a ray from above", () => {
    const target = tileToLocal(layout, 40, 20);
    const tile = rayToTile(layout, { x: target.x, y: 0.5, z: target.z + 0.25 }, { x: 0, y: -0.5, z: -0.25 }, 0);
    expect(tile).toEqual({ x: 40, y: 20 });
  });

  it("ignores rays that are parallel to the table or point away from it", () => {
    expect(rayPlaneHit({ x: 0, y: 0.5, z: 0 }, { x: 1, y: 0, z: 0 }, 0)).toBeNull();
    expect(rayPlaneHit({ x: 0, y: 0.5, z: 0 }, { x: 0, y: 1, z: 0 }, 0)).toBeNull();
  });

  it("measures the distance from a head to the nearest point of the table", () => {
    expect(distanceToTable(layout, { x: 0, y: 0.4, z: 0 })).toBeCloseTo(0.4, 9);
    expect(distanceToTable(layout, { x: layout.width / 2 + 0.3, y: 0.4, z: 0 })).toBeCloseTo(0.5, 9);
  });
});

describe("fitLayoutToSurface", () => {
  const layout = layoutFor(256, 96, true);

  it("keeps the default size on a big table", () => {
    expect(fitLayoutToSurface(layout, 2, 1)).toBe(layout);
  });

  it("shrinks to the surface minus a margin, keeping the aspect", () => {
    const fitted = fitLayoutToSurface(layout, 0.7, 0.6);
    expect(fitted.width).toBeCloseTo(0.7 - SURFACE_MARGIN_M * 2, 6);
    expect(fitted.depth / fitted.width).toBeCloseTo(layout.depth / layout.width, 6);
    expect(fitted.tilesX).toBe(256);
  });

  it("never shrinks below the minimum width", () => {
    expect(fitLayoutToSurface(layout, 0.1, 0.1).width).toBeCloseTo(MIN_TABLE_WIDTH_M, 6);
  });

  it("raises relief only for maps with bigger tiles", () => {
    expect(reliefScale(layout)).toBe(1);
    expect(reliefScale(layoutFor(32, 32, false))).toBe(2);
  });
});

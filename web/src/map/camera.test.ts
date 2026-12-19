import { describe, expect, it } from "vitest";
import {
  coverClamp,
  fillZoom,
  nearestCopyX,
  normalizeWrappedCamera,
  shortestWrapTarget,
  viewCoverage,
  visibleTileSpan,
  wrapCopies,
  wrapValue,
} from "./camera";

const EARTH = { width: 256 * 8, height: 96 * 8 };
const ISLAND = { width: 96 * 8, height: 64 * 8 };
const SIZES = [
  { width: 800, height: 600 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 655, height: 704 },
];

describe("wrap math", () => {
  it("wraps values into one period", () => {
    expect(wrapValue(5, 4)).toBe(1);
    expect(wrapValue(-1, 4)).toBe(3);
    expect(wrapValue(8, 4)).toBe(0);
    expect(wrapValue(3, 0)).toBe(3);
  });

  it("draws enough copies to cover the view", () => {
    for (const cameraX of [-3000, -1500, -10, 0, 200, 700]) {
      const offsets = wrapCopies(cameraX, 2048, 1440);
      const left = cameraX + (offsets[0] ?? 0);
      const right = cameraX + (offsets[offsets.length - 1] ?? 0) + 2048;
      expect(left).toBeLessThanOrEqual(0);
      expect(right).toBeGreaterThanOrEqual(1440);
      expect(offsets.length).toBeLessThanOrEqual(3);
    }
  });

  it("needs three copies when the world is narrower than the view", () => {
    const offsets = wrapCopies(-100, 800, 1920);
    expect(offsets.length).toBeGreaterThanOrEqual(3);
    expect(-100 + (offsets[0] ?? 0)).toBeLessThanOrEqual(0);
  });

  it("puts a screen point on the copy nearest the view centre", () => {
    expect(nearestCopyX(-1900, 2048, 1440)).toBe(148);
    expect(nearestCopyX(2600, 2048, 1440)).toBe(552);
    expect(nearestCopyX(500, 2048, 1440)).toBe(500);
    expect(nearestCopyX(500, 0, 1440)).toBe(500);
  });

  it("keeps the camera centre inside one world width", () => {
    const camera = normalizeWrappedCamera({ x: 5000, y: 0, zoom: 1 }, 1000, 2048);
    const center = (500 - camera.x) / camera.zoom;
    expect(center).toBeGreaterThanOrEqual(0);
    expect(center).toBeLessThan(2048);
    expect(wrapValue(center, 2048)).toBeCloseTo(wrapValue(500 - 5000, 2048));
  });

  it("flies the short way round the seam", () => {
    const from = { x: 500 - 2000, y: 0, zoom: 1 };
    const to = { x: 500 - 40, y: 0, zoom: 1 };
    const target = shortestWrapTarget(from, to, 1000, 2048);
    const fromCenter = 500 - from.x;
    const targetCenter = 500 - target.x;
    expect(Math.abs(targetCenter - fromCenter)).toBeLessThan(1024);
    expect(wrapValue(targetCenter, 2048)).toBeCloseTo(40);
  });
});

describe("fill zoom", () => {
  it("fills the height on a wrapping Earth and leaves no letterbox", () => {
    for (const view of SIZES) {
      const zoom = fillZoom(view, EARTH, true);
      expect(EARTH.height * zoom).toBeCloseTo(view.height);
      const camera = coverClamp({ x: 0, y: 0, zoom }, view, EARTH, true);
      expect(viewCoverage(camera, view, EARTH, true)).toBeCloseTo(1);
    }
  });

  it("covers both axes on the Island", () => {
    for (const view of SIZES) {
      const zoom = fillZoom(view, ISLAND, false);
      expect(ISLAND.width * zoom).toBeGreaterThanOrEqual(view.width - 1e-6);
      expect(ISLAND.height * zoom).toBeGreaterThanOrEqual(view.height - 1e-6);
      const camera = coverClamp({ x: 400, y: 400, zoom }, view, ISLAND, false);
      expect(viewCoverage(camera, view, ISLAND, false)).toBeCloseTo(1);
    }
  });

  it("clamps vertically so no ocean band shows above or below", () => {
    const view = { width: 1440, height: 900 };
    const zoom = fillZoom(view, EARTH, true) * 2;
    expect(coverClamp({ x: 0, y: 300, zoom }, view, EARTH, true).y).toBe(0);
    expect(coverClamp({ x: 0, y: -99999, zoom }, view, EARTH, true).y).toBeCloseTo(900 - EARTH.height * zoom);
  });

  it("culls by rows only when the view crosses the seam", () => {
    const view = { width: 1000, height: 600 };
    const inside = visibleTileSpan({ x: -800, y: 0, zoom: 1 }, view, 8, 256, true);
    expect(inside.left).toBe(100);
    expect(inside.right).toBe(225);
    const seam = visibleTileSpan({ x: 200, y: 0, zoom: 1 }, view, 8, 256, true);
    expect(seam.left).toBe(Number.NEGATIVE_INFINITY);
    expect(seam.right).toBe(Number.POSITIVE_INFINITY);
    const island = visibleTileSpan({ x: 200, y: 0, zoom: 1 }, view, 8, 96, false);
    expect(island.left).toBe(-25);
  });
});

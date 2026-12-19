import { describe, expect, it } from "vitest";
import {
  chunkGrid,
  chunkIndex,
  chunkRects,
  clampCamera,
  eventFocus,
  geoLabelVisible,
  latitudeAt,
  resizeCamera,
  revealAround,
  visibleGeoLabels,
  zoomTier,
} from "./geo";
import type { GeoLabel } from "../sim/types";

describe("chunk math", () => {
  it("splits Earth into 4 by 2 chunks of 64 tiles", () => {
    expect(chunkGrid(256, 96)).toEqual({ columns: 4, rows: 2 });
    const rects = chunkRects(256, 96);
    expect(rects).toHaveLength(8);
    expect(rects[7]).toEqual({ cx: 3, cy: 1, x: 192, y: 64, width: 64, height: 32 });
  });

  it("splits the Island into 2 chunks with a short last column", () => {
    expect(chunkRects(96, 64).map((rect) => rect.width)).toEqual([64, 32]);
  });

  it("finds the chunk index of a tile", () => {
    expect(chunkIndex(0, 0, 256)).toBe(0);
    expect(chunkIndex(200, 70, 256)).toBe(7);
  });
});

describe("latitude", () => {
  it("is null on the Island", () => {
    expect(latitudeAt({ map: "Island", lat_top: 0, deg_per_tile: 0 }, 10)).toBeNull();
  });

  it("runs south from lat_top on Earth", () => {
    expect(latitudeAt({ map: "Earth", lat_top: 78, deg_per_tile: 1.40625 }, 0)).toBeCloseTo(77.3, 1);
    expect(latitudeAt({ map: "Earth", lat_top: 78, deg_per_tile: 1.40625 }, 95)).toBeCloseTo(-56.3, 1);
  });
});

describe("labels by zoom", () => {
  const labels: GeoLabel[] = [
    { name: "Great Ocean", kind: "Ocean", x: 10, y: 10, radius: 20 },
    { name: "Long River", kind: "River", x: 12, y: 12, radius: 3 },
  ];
  const view = { left: 0, top: 0, right: 1000, bottom: 800 };

  it("picks tiers by on-screen tile size", () => {
    expect(zoomTier(4)).toBe("far");
    expect(zoomTier(10)).toBe("mid");
    expect(zoomTier(24)).toBe("near");
  });

  it("shows oceans far and rivers only mid", () => {
    expect(geoLabelVisible("Ocean", "far")).toBe(true);
    expect(geoLabelVisible("River", "far")).toBe(false);
    expect(geoLabelVisible("River", "mid")).toBe(true);
    expect(geoLabelVisible("Ocean", "near")).toBe(false);
    expect(visibleGeoLabels(labels, { x: 0, y: 0, zoom: 0.5 }, 8, view).map((label) => label.kind)).toEqual(["Ocean"]);
    expect(visibleGeoLabels(labels, { x: 0, y: 0, zoom: 1.5 }, 8, view).map((label) => label.kind)).toEqual(["Ocean", "River"]);
  });

  it("culls labels off screen", () => {
    expect(visibleGeoLabels(labels, { x: -5000, y: 0, zoom: 1.5 }, 8, view)).toEqual([]);
  });
});

describe("explored veil", () => {
  it("reveals a disc once", () => {
    const mask = new Uint8Array(100);
    expect(revealAround(mask, 10, 10, 5, 5, 2)).toBe(true);
    expect(mask[55]).toBe(1);
    expect(mask[0]).toBe(0);
    expect(revealAround(mask, 10, 10, 5, 5, 2)).toBe(false);
  });
});

describe("camera", () => {
  it("keeps part of the world on screen", () => {
    const clamped = clampCamera({ x: -100000, y: 50000, zoom: 1 }, 800, 600, 2048, 768);
    expect(clamped.x).toBeGreaterThan(-2048);
    expect(clamped.y).toBeLessThan(600);
  });

  it("keeps the centre world point and the zoom relative to fit across a resize", () => {
    const camera = { x: -300, y: -100, zoom: 2 };
    const oldView = { width: 1000, height: 800 };
    const newView = { width: 1600, height: 1000 };
    const next = resizeCamera(camera, oldView, newView, 0.5, 0.8);
    expect(next.zoom).toBeCloseTo(3.2);
    const before = { x: (oldView.width / 2 - camera.x) / camera.zoom, y: (oldView.height / 2 - camera.y) / camera.zoom };
    const after = { x: (newView.width / 2 - next.x) / next.zoom, y: (newView.height / 2 - next.y) / next.zoom };
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("ignores a minimised zero-size view and bad fits", () => {
    const camera = { x: 10, y: 20, zoom: 2 };
    expect(resizeCamera(camera, { width: 1000, height: 800 }, { width: 0, height: 0 }, 0.5, 0)).toBe(camera);
    expect(resizeCamera(camera, { width: 0, height: 0 }, { width: 1000, height: 800 }, 0.5, 0.5)).toBe(camera);
    expect(resizeCamera(camera, { width: 1000, height: 800 }, { width: 900, height: 700 }, Number.NaN, 0.5)).toBe(camera);
  });
});

describe("eventFocus", () => {
  const frame = { citizens: [{ id: 3, x: 40, y: 20 } as never], settlements: [] };

  it("follows the first citizen of an event", () => {
    expect(eventFocus({ id: 1, tick: 0, kind: "Birth", text: "", citizens: [3], x: 0, y: 0 }, frame, { width: 256, height: 96 })).toEqual({ x: 40, y: 20 });
  });

  it("moves map-centre events to where people are", () => {
    expect(eventFocus({ id: 1, tick: 0, kind: "Season", text: "", citizens: [], x: 128, y: 48 }, frame, { width: 256, height: 96 })).toEqual({ x: 40, y: 20 });
  });
});

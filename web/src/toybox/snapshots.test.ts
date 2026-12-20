import { describe, expect, it } from "vitest";
import type { Frame, TileChange } from "../sim/types";
import { CITIZEN_STRIDE, compactFrame, FLAG_AGENT, SnapshotRing, snapshotBytes, thin } from "./snapshots";

function frame(tick: number, changes: TileChange[] = [], citizens = 3): Frame {
  return {
    tick,
    day: 0,
    season: "Spring",
    year: Math.floor(tick / 720) + 1,
    weather: "Clear",
    citizens: Array.from({ length: citizens }, (_, index) => ({
      id: index + 1,
      x: index,
      y: tick % 7,
      occupation: index === 0 ? "Farmer" : "Gatherer",
      goal: "Idle",
      health: 100,
      hunger: 0,
      energy: 100,
      age: 20,
      settlement: null,
      agent: index === 2,
    })),
    buildings: [],
    settlements: [{ id: 1, name: "Thornmoor", x: 4, y: 4, population: citizens } as Frame["settlements"][number]],
    tile_changes: changes,
    stats: { population: citizens, era: "Stone" } as Frame["stats"],
    events: [],
    directives: [],
    shock: null,
    net_questions: [],
  };
}

describe("compact frames", () => {
  it("packs citizens five numbers each with occupation and agent flags", () => {
    const snapshot = compactFrame(frame(10));
    expect(snapshot.citizens.length).toBe(3 * CITIZEN_STRIDE);
    expect(Array.from(snapshot.citizens.slice(0, 5))).toEqual([1, 0, 3, 1, 0]);
    expect(snapshot.citizens[2 * CITIZEN_STRIDE + 4]).toBe(FLAG_AGENT);
    expect(snapshot.settlements).toEqual([{ name: "Thornmoor", x: 4, y: 4, population: 3 }]);
    expect(snapshotBytes(snapshot)).toBeGreaterThan(snapshot.citizens.byteLength);
  });
});

describe("snapshot ring buffer", () => {
  it("never holds more snapshots than its count limit", () => {
    const ring = new SnapshotRing({ maxSnapshots: 5, maxBytes: 1e9, minGapTicks: 1, maxChanges: 1000 });
    ring.setTerrain(4, 4, new Array(16).fill(2));
    for (let tick = 0; tick < 50; tick += 1) ring.observe(frame(tick));
    expect(ring.size()).toBe(5);
    expect(ring.span()).toEqual({ fromTick: 45, toTick: 49 });
  });

  it("never holds more bytes than its byte limit", () => {
    const one = snapshotBytes(compactFrame(frame(0, [], 40)));
    const ring = new SnapshotRing({ maxSnapshots: 1e6, maxBytes: one * 3.5, minGapTicks: 1, maxChanges: 1000 });
    ring.setTerrain(4, 4, new Array(16).fill(2));
    for (let tick = 0; tick < 200; tick += 1) ring.observe(frame(tick, [], 40));
    expect(ring.size()).toBe(3);
    expect(ring.byteSize()).toBeLessThanOrEqual(one * 3.5);
  });

  it("samples no closer than the minimum tick gap and restarts when time goes backwards", () => {
    const ring = new SnapshotRing({ maxSnapshots: 100, maxBytes: 1e9, minGapTicks: 10, maxChanges: 1000 });
    ring.setTerrain(2, 2, [0, 0, 0, 0]);
    for (let tick = 0; tick < 35; tick += 1) ring.observe(frame(tick));
    expect(ring.snapshots().map((snapshot) => snapshot.tick)).toEqual([0, 10, 20, 30]);
    ring.observe(frame(3));
    expect(ring.snapshots().map((snapshot) => snapshot.tick)).toEqual([3]);
  });

  it("rebuilds the tiles as they were at any held snapshot by undoing later changes", () => {
    const ring = new SnapshotRing({ maxSnapshots: 100, maxBytes: 1e9, minGapTicks: 1, maxChanges: 1000 });
    ring.setTerrain(3, 1, [2, 2, 2]);
    ring.observe(frame(0));
    ring.observe(frame(1, [{ x: 0, y: 0, kind: 6 }]));
    ring.observe(frame(2, [{ x: 1, y: 0, kind: 6 }, { x: 0, y: 0, kind: 3 }]));
    ring.observe(frame(3, [{ x: 9, y: 9, kind: 6 }]));
    expect(Array.from(ring.tilesAt(0) ?? [])).toEqual([2, 2, 2]);
    expect(Array.from(ring.tilesAt(1) ?? [])).toEqual([6, 2, 2]);
    expect(Array.from(ring.tilesAt(2) ?? [])).toEqual([3, 6, 2]);
    expect(Array.from(ring.tilesAt(3) ?? [])).toEqual([3, 6, 2]);
    expect(ring.tilesAt(9)).toBeNull();
  });

  it("drops history rather than growing past the change limit", () => {
    const ring = new SnapshotRing({ maxSnapshots: 100, maxBytes: 1e9, minGapTicks: 1, maxChanges: 4 });
    ring.setTerrain(8, 1, new Array(8).fill(0));
    ring.observe(frame(0));
    ring.observe(frame(1, [0, 1, 2].map((x) => ({ x, y: 0, kind: 5 }))));
    ring.observe(frame(2, [3, 4, 5].map((x) => ({ x, y: 0, kind: 5 }))));
    expect(ring.size()).toBeLessThanOrEqual(2);
    const oldest = ring.tilesAt(0);
    expect(oldest).not.toBeNull();
  });

  it("cuts a clip around a moment and refuses moments it no longer holds", () => {
    const ring = new SnapshotRing({ maxSnapshots: 100, maxBytes: 1e9, minGapTicks: 1, maxChanges: 1000 });
    ring.setTerrain(2, 2, [1, 1, 1, 1]);
    for (let tick = 100; tick <= 200; tick += 5) ring.observe(frame(tick));
    const clip = ring.clip(150, 20, 10, 30);
    expect(clip?.frames.map((snapshot) => snapshot.tick)).toEqual([130, 135, 140, 145, 150, 155, 160]);
    expect(clip?.tiles.length).toBe(4);
    expect(ring.clip(20, 20, 10, 30)).toBeNull();
    expect(ring.clip(150, 50, 50, 30, 4)?.frames).toHaveLength(4);
  });

  it("thins long lists evenly and keeps the ends", () => {
    expect(thin([1, 2, 3, 4, 5, 6, 7, 8, 9], 3)).toEqual([1, 5, 9]);
    expect(thin([1, 2], 5)).toEqual([1, 2]);
  });
});

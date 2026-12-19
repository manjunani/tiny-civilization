import { describe, expect, it } from "vitest";
import {
  clampTransform,
  easeTransform,
  fromWorld,
  IDENTITY_TRANSFORM,
  MAX_WORLD_SCALE,
  MIN_WORLD_SCALE,
  panBy,
  scaleAbout,
  toWorld,
  TRANSFORM_EASE_MS,
  twoHandTransform,
  withinTableReach,
  type PlanePoint,
  type TableRect,
  type WorldTransform,
} from "./worldTransform";

const RECT: TableRect = { halfWidth: 0.48, halfDepth: 0.18 };

function close(a: PlanePoint, b: PlanePoint, digits = 9): void {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.z).toBeCloseTo(b.z, digits);
}

describe("world transform", () => {
  it("maps world points to the table and back", () => {
    const transform: WorldTransform = { scale: 2.5, x: 0.05, z: -0.03, yaw: 0.7 };
    const world = { x: 0.11, z: -0.04 };
    close(toWorld(transform, fromWorld(transform, world)), world);
  });

  it("rotates like three.js does about the vertical axis", () => {
    const quarter = { ...IDENTITY_TRANSFORM, yaw: Math.PI / 2 };
    close(fromWorld(quarter, { x: 1, z: 0 }), { x: 0, z: -1 });
  });

  it("pans with two hands moving together", () => {
    const next = twoHandTransform(IDENTITY_TRANSFORM, { x: -0.1, z: 0 }, { x: 0.1, z: 0 }, { x: -0.05, z: 0.02 }, { x: 0.15, z: 0.02 }, RECT);
    expect(next.scale).toBeCloseTo(1, 9);
    expect(next.yaw).toBeCloseTo(0, 9);
    expect(next.x).toBeCloseTo(0.05, 9);
    expect(next.z).toBeCloseTo(0.02, 9);
  });

  it("scales by the change in hand span and keeps the point between the hands still", () => {
    const a0 = { x: 0.02, z: 0.01 };
    const b0 = { x: 0.12, z: 0.01 };
    const anchor = toWorld(IDENTITY_TRANSFORM, { x: 0.07, z: 0.01 });
    const next = twoHandTransform(IDENTITY_TRANSFORM, a0, b0, { x: -0.03, z: 0.01 }, { x: 0.17, z: 0.01 }, RECT);
    expect(next.scale).toBeCloseTo(2, 9);
    close(fromWorld(next, anchor), { x: 0.07, z: 0.01 });
  });

  it("rotates by the turn of the line between the hands", () => {
    const next = twoHandTransform(IDENTITY_TRANSFORM, { x: -0.1, z: 0 }, { x: 0.1, z: 0 }, { x: 0, z: 0.1 }, { x: 0, z: -0.1 }, RECT);
    expect(next.yaw).toBeCloseTo(Math.PI / 2, 9);
    expect(next.scale).toBeCloseTo(1, 9);
    close(fromWorld(next, { x: 0.1, z: 0 }), { x: 0, z: -0.1 });
  });

  it("clamps the scale to 0.5x to 4x", () => {
    const grown = twoHandTransform(IDENTITY_TRANSFORM, { x: -0.05, z: 0 }, { x: 0.05, z: 0 }, { x: -0.5, z: 0 }, { x: 0.5, z: 0 }, RECT);
    expect(grown.scale).toBe(MAX_WORLD_SCALE);
    const shrunk = twoHandTransform(IDENTITY_TRANSFORM, { x: -0.3, z: 0 }, { x: 0.3, z: 0 }, { x: -0.03, z: 0 }, { x: 0.03, z: 0 }, RECT);
    expect(shrunk.scale).toBe(MIN_WORLD_SCALE);
  });

  it("ignores hands too close together to read", () => {
    const start = { scale: 1.5, x: 0.01, z: 0, yaw: 0.2 };
    expect(twoHandTransform(start, { x: 0, z: 0 }, { x: 0.01, z: 0 }, { x: 0, z: 0 }, { x: 0.2, z: 0 }, RECT)).toBe(start);
  });

  it("keeps the table centre over the world", () => {
    const far = clampTransform({ scale: 1, x: 3, z: -2, yaw: 0 }, RECT);
    const center = toWorld(far, { x: 0, z: 0 });
    expect(center.x).toBeCloseTo(-RECT.halfWidth, 9);
    expect(center.z).toBeCloseTo(RECT.halfDepth, 9);
    expect(panBy(IDENTITY_TRANSFORM, 0.1, 0, RECT).x).toBeCloseTo(0.1, 9);
  });

  it("scales about a pivot without moving it", () => {
    const pivot = { x: 0.2, z: -0.1 };
    const start = { scale: 1.2, x: 0.02, z: 0.01, yaw: 0.3 };
    const anchor = toWorld(start, pivot);
    const next = scaleAbout(start, 1.5, pivot, RECT);
    expect(next.scale).toBeCloseTo(1.8, 9);
    close(fromWorld(next, anchor), pivot);
  });

  it("eases most of the way in 150 ms and lands exactly", () => {
    const target = { scale: 3, x: 0.1, z: -0.05, yaw: 1 };
    let current: WorldTransform = { ...IDENTITY_TRANSFORM };
    current = easeTransform(current, target, TRANSFORM_EASE_MS);
    expect((current.scale - 1) / 2).toBeGreaterThan(0.9);
    expect((current.scale - 1) / 2).toBeLessThan(1);
    for (let frame = 0; frame < 60; frame += 1) current = easeTransform(current, target, 14);
    expect(current).toEqual(target);
  });

  it("only starts two-hand gestures over or near the table", () => {
    expect(withinTableReach(RECT, { x: 0.5, z: 0.1 })).toBe(true);
    expect(withinTableReach(RECT, { x: 0.7, z: 0 })).toBe(false);
    expect(withinTableReach(RECT, { x: 0, z: -0.4 })).toBe(false);
  });

  it("eases the turn the short way round", () => {
    const next = easeTransform({ ...IDENTITY_TRANSFORM, yaw: 3 }, { ...IDENTITY_TRANSFORM, yaw: -3 }, 14);
    expect(next.yaw).toBeGreaterThan(3);
  });
});

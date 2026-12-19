import { describe, expect, it } from "vitest";
import {
  choosePlane,
  facingYaw,
  HIT_TEST_WAIT_MS,
  MANUAL_AHEAD_M,
  MANUAL_HEIGHT_M,
  manualPosition,
  PLANE_WAIT_MS,
  placementRung,
  polygonExtent,
  snapYawToPlane,
  wrapAngle,
  yawOfForward,
  type PlaneCandidate,
} from "./placementPlan";

function plane(overrides: Partial<PlaneCandidate<string>>): PlaneCandidate<string> {
  return { ref: "plane", orientation: "horizontal", label: null, height: 0.74, width: 1.2, depth: 0.7, area: 0.84, distance: 0.8, ...overrides };
}

describe("choosePlane", () => {
  it("prefers the nearest plane labelled table", () => {
    const chosen = choosePlane([
      plane({ ref: "floor", label: "floor", height: 0, area: 12 }),
      plane({ ref: "far table", label: "table", distance: 2.5 }),
      plane({ ref: "near table", label: "TABLE", distance: 0.9 }),
    ]);
    expect(chosen?.ref).toBe("near table");
  });

  it("otherwise takes the largest horizontal plane at table height within reach", () => {
    const chosen = choosePlane([
      plane({ ref: "floor", height: 0.02, area: 9 }),
      plane({ ref: "shelf", height: 1.6, area: 0.5 }),
      plane({ ref: "wall", orientation: "vertical", area: 6 }),
      plane({ ref: "desk", height: 0.72, area: 1.1 }),
      plane({ ref: "side table", height: 0.55, area: 0.3 }),
      plane({ ref: "kitchen", height: 0.9, area: 2.4, distance: 3 }),
    ]);
    expect(chosen?.ref).toBe("desk");
  });

  it("returns null when nothing qualifies", () => {
    expect(choosePlane([plane({ height: 0.1 }), plane({ area: 0.01 })])).toBeNull();
    expect(choosePlane([])).toBeNull();
  });
});

describe("polygonExtent", () => {
  it("measures a rectangle's size, area and centre in plane space", () => {
    const extent = polygonExtent([
      { x: -0.5, z: -0.2 },
      { x: 0.7, z: -0.2 },
      { x: 0.7, z: 0.4 },
      { x: -0.5, z: 0.4 },
    ]);
    expect(extent.width).toBeCloseTo(1.2, 9);
    expect(extent.depth).toBeCloseTo(0.6, 9);
    expect(extent.area).toBeCloseTo(0.72, 9);
    expect(extent.centerX).toBeCloseTo(0.1, 9);
    expect(extent.centerZ).toBeCloseTo(0.1, 9);
  });
});

describe("placementRung", () => {
  const both = { planes: true, hitTest: true };

  it("waits for planes first, then falls to hit test, then to manual", () => {
    expect(placementRung(both, { elapsedMs: 100, planeFound: false, hitSeen: false })).toBe("planes");
    expect(placementRung(both, { elapsedMs: PLANE_WAIT_MS + 10, planeFound: true, hitSeen: false })).toBe("planes");
    expect(placementRung(both, { elapsedMs: PLANE_WAIT_MS + 10, planeFound: false, hitSeen: false })).toBe("hitTest");
    expect(placementRung(both, { elapsedMs: PLANE_WAIT_MS + HIT_TEST_WAIT_MS + 10, planeFound: false, hitSeen: false })).toBe("manual");
    expect(placementRung(both, { elapsedMs: 60_000, planeFound: false, hitSeen: true })).toBe("hitTest");
  });

  it("goes straight to manual without planes or hit test", () => {
    expect(placementRung({ planes: false, hitTest: false }, { elapsedMs: 0, planeFound: false, hitSeen: false })).toBe("manual");
    expect(placementRung({ planes: false, hitTest: true }, { elapsedMs: 0, planeFound: false, hitSeen: false })).toBe("hitTest");
  });
});

describe("poses", () => {
  it("floats the manual diorama 0.75 m high and 0.6 m ahead", () => {
    const head = { x: 1, y: 1.6, z: 2 };
    const ahead = manualPosition(head, yawOfForward({ x: 0, y: 0, z: -1 }));
    expect(ahead.y).toBe(MANUAL_HEIGHT_M);
    expect(ahead.x).toBeCloseTo(1, 9);
    expect(ahead.z).toBeCloseTo(2 - MANUAL_AHEAD_M, 9);
    const right = manualPosition(head, yawOfForward({ x: 1, y: 0, z: 0 }));
    expect(right.x).toBeCloseTo(1 + MANUAL_AHEAD_M, 9);
    expect(right.z).toBeCloseTo(2, 9);
  });

  it("turns the table's near edge toward the viewer", () => {
    expect(facingYaw({ x: 0, y: 0, z: 0 }, { x: 0, y: 1.6, z: 1 })).toBeCloseTo(0, 9);
    expect(facingYaw({ x: 0, y: 0, z: 0 }, { x: 1, y: 1.6, z: 0 })).toBeCloseTo(Math.PI / 2, 9);
  });

  it("snaps the yaw to the plane's axes and reports a swap for quarter turns", () => {
    const straight = snapYawToPlane(0.05, 0.1);
    expect(straight.yaw).toBeCloseTo(0.05, 9);
    expect(straight.swapped).toBe(false);
    const quarter = snapYawToPlane(0, Math.PI / 2 - 0.1);
    expect(quarter.yaw).toBeCloseTo(Math.PI / 2, 9);
    expect(quarter.swapped).toBe(true);
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(-Math.PI, 9);
  });
});

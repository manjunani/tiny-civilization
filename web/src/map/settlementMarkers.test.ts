import { describe, expect, it } from "vitest";
import { citizenHiddenAtFar } from "./citizens";
import { compactCount, markerRadiusPx } from "./settlementMarkers";

describe("far-tier settlement markers", () => {
  it("grows with population inside fixed bounds", () => {
    expect(markerRadiusPx(0)).toBe(7);
    expect(markerRadiusPx(40)).toBeGreaterThan(markerRadiusPx(10));
    expect(markerRadiusPx(100000)).toBe(22);
    expect(markerRadiusPx(Number.NaN)).toBe(7);
  });

  it("writes short counts", () => {
    expect(compactCount(42)).toBe("42");
    expect(compactCount(1500)).toBe("1.5k");
    expect(compactCount(2000)).toBe("2k");
    expect(compactCount(25400)).toBe("25k");
  });

  it("hides settled citizens but keeps agents, the selected one and wanderers", () => {
    const base = { id: 1, x: 0, y: 0, occupation: "Farmer" as const, goal: "Idle", health: 1, hunger: 0, energy: 1, age: 20, settlement: 3, agent: false };
    const settlements = new Set([3]);
    expect(citizenHiddenAtFar(base, null, settlements)).toBe(true);
    expect(citizenHiddenAtFar({ ...base, agent: true }, null, settlements)).toBe(false);
    expect(citizenHiddenAtFar(base, 1, settlements)).toBe(false);
    expect(citizenHiddenAtFar({ ...base, settlement: null }, null, settlements)).toBe(false);
    expect(citizenHiddenAtFar({ ...base, settlement: 9 }, null, settlements)).toBe(false);
    expect(citizenHiddenAtFar(base, null, null)).toBe(false);
  });
});

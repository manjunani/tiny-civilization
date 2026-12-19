import { describe, expect, it } from "vitest";
import { BudgetGuard, LOWERED_SCALE, OVER_BUDGET_FRAMES, withinBudget } from "./budget";
import { detentAngle, detentAtAngle, detentForState, detentsFor, HUMAN_DETENTS, ORIGIN_DETENTS, pointerAngle, stepDetent } from "./dialDetents";
import { FrameClock } from "./frameClock";
import { chooseLod, figuresVisible, MID_DISTANCE_M, NEAR_DISTANCE_M } from "./lod";
import { nearestCitizen, nearestOrganism } from "./selection";

describe("dial detents", () => {
  it("has Pause, Live, Days, Years and Ages, plus Epochs in Origin", () => {
    expect(HUMAN_DETENTS.map((detent) => detent.label)).toEqual(["Pause", "Live", "Days", "Years", "Ages"]);
    expect(detentsFor(true)).toBe(ORIGIN_DETENTS);
    expect(ORIGIN_DETENTS.at(-1)).toEqual({ label: "Epochs", speed: 2000, kind: "speed" });
  });

  it("spreads detents evenly and symmetrically over the sweep", () => {
    expect(detentAngle(0, 5)).toBe(-120);
    expect(detentAngle(2, 5)).toBe(0);
    expect(detentAngle(4, 5)).toBe(120);
    expect(detentAngle(9, 5)).toBe(120);
  });

  it("snaps any angle to the nearest detent and clamps past the ends", () => {
    for (let index = 0; index < 6; index += 1) expect(detentAtAngle(detentAngle(index, 6), 6)).toBe(index);
    expect(detentAtAngle(-170, 5)).toBe(0);
    expect(detentAtAngle(170, 5)).toBe(4);
    expect(detentAtAngle(25, 5)).toBe(2);
    expect(detentAtAngle(35, 5)).toBe(3);
  });

  it("reads the current state as a detent", () => {
    expect(detentForState(HUMAN_DETENTS, 64, false)).toBe(0);
    expect(detentForState(HUMAN_DETENTS, 16, true)).toBe(2);
    expect(detentForState(HUMAN_DETENTS, 4, true)).toBe(1);
    expect(detentForState(ORIGIN_DETENTS, 2000, true)).toBe(5);
  });

  it("steps within bounds and turns pointer positions into angles", () => {
    expect(stepDetent(0, -1, 5)).toBe(0);
    expect(stepDetent(4, 1, 5)).toBe(4);
    expect(stepDetent(2, 1, 5)).toBe(3);
    expect(pointerAngle(0, 0, 0, -10)).toBeCloseTo(0, 9);
    expect(pointerAngle(0, 0, 10, 0)).toBeCloseTo(90, 9);
    expect(pointerAngle(0, 0, -10, 0)).toBeCloseTo(-90, 9);
  });
});

describe("chooseLod", () => {
  it("picks far, mid and near by head distance", () => {
    expect(chooseLod(1.5)).toBe("far");
    expect(chooseLod(0.7)).toBe("mid");
    expect(chooseLod(0.3)).toBe("near");
    expect(chooseLod(Number.NaN)).toBe("far");
  });

  it("holds the current tier inside the hysteresis band", () => {
    expect(chooseLod(NEAR_DISTANCE_M + 0.02, "near")).toBe("near");
    expect(chooseLod(NEAR_DISTANCE_M - 0.02, "mid")).toBe("mid");
    expect(chooseLod(NEAR_DISTANCE_M - 0.06, "mid")).toBe("near");
    expect(chooseLod(MID_DISTANCE_M + 0.02, "mid")).toBe("mid");
    expect(chooseLod(MID_DISTANCE_M - 0.02, "far")).toBe("far");
  });

  it("falls back to mid when the near tier is dropped", () => {
    expect(chooseLod(0.2, "near", false)).toBe("mid");
  });

  it("hides figures at Years speed and above while playing", () => {
    expect(figuresVisible(16, true, false)).toBe(true);
    expect(figuresVisible(64, true, false)).toBe(false);
    expect(figuresVisible(256, false, false)).toBe(true);
    expect(figuresVisible(1, true, true)).toBe(false);
  });
});

describe("BudgetGuard", () => {
  it("acts only after 30 frames in a row over 13 ms", () => {
    const guard = new BudgetGuard();
    for (let frame = 0; frame < OVER_BUDGET_FRAMES - 1; frame += 1) expect(guard.sample(14)).toBeNull();
    expect(guard.sample(12)).toBeNull();
    for (let frame = 0; frame < OVER_BUDGET_FRAMES - 1; frame += 1) expect(guard.sample(14)).toBeNull();
    expect(guard.sample(14)).toBe("lowerScale");
    expect(guard.state).toEqual({ scale: LOWERED_SCALE, nearAllowed: true });
  });

  it("lowers the scale first, then drops the near tier, then stops", () => {
    const guard = new BudgetGuard();
    const steps: (string | null)[] = [];
    for (let frame = 0; frame < OVER_BUDGET_FRAMES * 3; frame += 1) {
      const step = guard.sample(20);
      if (step) steps.push(step);
    }
    expect(steps).toEqual(["lowerScale", "dropNear"]);
    expect(guard.exhausted).toBe(true);
    expect(guard.state.nearAllowed).toBe(false);
    guard.reset();
    expect(guard.state).toEqual({ scale: 1, nearAllowed: true });
  });

  it("supports a ladder without the scale step", () => {
    const guard = new BudgetGuard(["dropNear"]);
    let step = null;
    for (let frame = 0; frame < OVER_BUDGET_FRAMES; frame += 1) step = guard.sample(15);
    expect(step).toBe("dropNear");
  });

  it("checks draw calls and triangles against the Quest budget", () => {
    expect(withinBudget({ calls: 20, triangles: 90_000 })).toBe(true);
    expect(withinBudget({ calls: 61, triangles: 1000 })).toBe(false);
    expect(withinBudget({ calls: 10, triangles: 150_001 })).toBe(false);
  });
});

describe("FrameClock", () => {
  it("blends from 0 to 1 over the measured frame interval", () => {
    const clock = new FrameClock();
    expect(clock.blend(0)).toBe(1);
    clock.arrived(0);
    clock.arrived(100);
    expect(clock.blend(100)).toBe(0);
    expect(clock.blend(150)).toBeCloseTo(0.5, 6);
    expect(clock.blend(400)).toBe(1);
  });
});

describe("selection", () => {
  it("picks the nearest citizen within reach of the hit point", () => {
    const citizens = [
      { id: 1, x: 10, y: 10 },
      { id: 2, x: 12, y: 10 },
    ];
    expect(nearestCitizen(citizens, 12.4, 10.6)).toBe(2);
    expect(nearestCitizen(citizens, 30, 30)).toBeNull();
  });

  it("picks the nearest organism in lattice cells", () => {
    const columns = { x: Uint16Array.of(4, 40), y: Uint16Array.of(4, 8) };
    expect(nearestOrganism(columns, 2, 40.2, 9)).toEqual({ x: 40, y: 8 });
    expect(nearestOrganism(columns, 2, 100, 100)).toBeNull();
  });
});

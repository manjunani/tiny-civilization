import { describe, expect, it } from "vitest";
import {
  NO_OWNED_SPEED,
  faster,
  nearTransition,
  partialFor,
  restoreTarget,
  showSpeedHint,
  skipRecap,
  slower,
  stageProgress,
  takeSpeed,
  userOverrode,
  type PacingFrame,
} from "./pacing";
import { DEFAULT_ORIGIN_SPEED } from "./slice";
import { ORGANISM_FLAGS, type OriginMilestone } from "./types";

function frameWith(flags: number[], colonies = 0): PacingFrame {
  return { count: flags.length, flags: Uint8Array.from(flags), tail: { stats: { colonies } } };
}

function milestone(kind: string, tick: number): OriginMilestone {
  return { kind, tick, species: 1, speciesName: "Alga", text: kind };
}

describe("origin pacing", () => {
  it("starts one notch slower than Ages", () => {
    expect(DEFAULT_ORIGIN_SPEED).toBe(64);
  });

  it("estimates partial progress from colonies and organism flags", () => {
    expect(partialFor("multicellular", frameWith([], 10))).toBeCloseTo(0.5);
    expect(partialFor("multicellular", frameWith([], 40))).toBeCloseTo(0.99);
    const land = frameWith(Array.from({ length: 25 }, () => ORGANISM_FLAGS.land));
    expect(partialFor("land", land)).toBeCloseTo(0.5);
    const mating = frameWith([ORGANISM_FLAGS.mating, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(partialFor("sex", mating)).toBeCloseTo(1 / 3);
    expect(partialFor("predation", frameWith([ORGANISM_FLAGS.predator, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeCloseTo(0.5);
    expect(partialFor("mind", frameWith([1, 2, 4], 30))).toBe(0);
    expect(partialFor("land", null)).toBe(0);
  });

  it("orders the nine stages and reports the next and the closest", () => {
    const frame = frameWith(Array.from({ length: 45 }, () => ORGANISM_FLAGS.land), 5);
    const progress = stageProgress(frame, [milestone("Multicellular", 100)]);
    expect(progress.total).toBe(9);
    expect(progress.reached).toBe(1);
    expect(progress.stages[0]).toMatchObject({ key: "multicellular", reached: true, tick: 100, partial: 1 });
    expect(progress.next?.key).toBe("differentiation");
    expect(progress.closest?.key).toBe("land");
    expect(progress.closest?.partial).toBeCloseTo(0.9);
    expect(progress.value).toBe(1);
  });

  it("adds the next stage's partial to the reached count", () => {
    const progress = stageProgress(frameWith([], 10), []);
    expect(progress.next?.key).toBe("multicellular");
    expect(progress.value).toBeCloseTo(0.5);
  });

  it("flags a stage near its transition but not a reached one", () => {
    expect(nearTransition(0.9)).toBe(true);
    expect(nearTransition(0.5)).toBe(false);
    expect(nearTransition(1)).toBe(false);
    expect(nearTransition(0.7, 0.6)).toBe(true);
  });

  it("steps speeds one notch over the Origin speed list", () => {
    expect(slower(2000)).toBe(256);
    expect(slower(256)).toBe(64);
    expect(slower(1)).toBe(1);
    expect(faster(64)).toBe(256);
    expect(faster(2000)).toBe(2000);
    expect(slower(300)).toBe(64);
  });

  it("lists the stages passed during a skip in tick order", () => {
    const before = [milestone("Multicellular", 10)];
    const after = [milestone("Multicellular", 10), milestone("Sex", 900), milestone("Land", 400), milestone("Predation", 400)];
    expect(skipRecap(before, after).map((stage) => stage.name)).toEqual(["Land", "Predation", "Sex"]);
    expect(skipRecap(after, after)).toEqual([]);
  });

  it("restores only speeds it set itself", () => {
    const owned = takeSpeed(NO_OWNED_SPEED, 2000, 256);
    expect(owned).toEqual({ restoreTo: 2000, mine: 256 });
    const again = takeSpeed(owned, 256, 64);
    expect(again).toEqual({ restoreTo: 2000, mine: 64 });
    expect(userOverrode(again, 64)).toBe(false);
    expect(restoreTarget(again, 64)).toBe(2000);
    expect(userOverrode(again, 16)).toBe(true);
    expect(restoreTarget(again, 16)).toBeNull();
    expect(restoreTarget(NO_OWNED_SPEED, 64)).toBeNull();
  });

  it("shows the speed-up hint until the user picks a faster speed", () => {
    expect(showSpeedHint(64, false)).toBe(true);
    expect(showSpeedHint(256, false)).toBe(false);
    expect(showSpeedHint(16, true)).toBe(false);
  });
});

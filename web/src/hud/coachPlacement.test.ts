import { describe, expect, it } from "vitest";
import { coachPlacement } from "./coachPlacement";

const VIEW = { width: 1440, height: 900 };
const COACH = { width: 260, height: 84 };
const PILL_BOTTOM = 66;
const BOTTOM = 72;

describe("coach anchored to the pulsing citizen", () => {
  it("sits just under the citizen, centred", () => {
    const place = coachPlacement({ x: 700, y: 400 }, COACH, VIEW, PILL_BOTTOM, BOTTOM);
    expect(place).toEqual({ x: 570, y: 422 });
  });

  it("never covers the time pill", () => {
    const place = coachPlacement({ x: 720, y: 10 }, COACH, VIEW, PILL_BOTTOM, BOTTOM);
    expect(place.y).toBeGreaterThanOrEqual(PILL_BOTTOM);
  });

  it("flips above the citizen near the bottom bar", () => {
    const place = coachPlacement({ x: 720, y: 820 }, COACH, VIEW, PILL_BOTTOM, BOTTOM);
    expect(place.y + COACH.height).toBeLessThanOrEqual(820);
  });

  it("stays inside the left and right edges", () => {
    expect(coachPlacement({ x: 5, y: 300 }, COACH, VIEW, PILL_BOTTOM, BOTTOM).x).toBe(12);
    expect(coachPlacement({ x: 1438, y: 300 }, COACH, VIEW, PILL_BOTTOM, BOTTOM).x).toBe(1440 - 260 - 12);
  });

  it("falls back under the pill when nobody is pulsing", () => {
    expect(coachPlacement(null, COACH, VIEW, PILL_BOTTOM, BOTTOM)).toEqual({ x: 590, y: PILL_BOTTOM });
  });
});

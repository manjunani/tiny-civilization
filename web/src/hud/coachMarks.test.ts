import { describe, expect, it } from "vitest";
import { coachText, firstCoachStep, MAX_COACH_MARKS, nextCoachMark, withDone, type CoachMark } from "./coachMarks";

const none = new Set<CoachMark>();

describe("coach mark sequencing", () => {
  it("shows at most three marks in order", () => {
    expect(MAX_COACH_MARKS).toBe(3);
    const seen: CoachMark[] = [];
    let mark = nextCoachMark("origin", none);
    while (mark) {
      seen.push(mark);
      mark = nextCoachMark(mark, none);
    }
    expect(seen).toEqual(["click", "ladder", "speed"]);
  });

  it("skips marks dismissed earlier in the session", () => {
    const done = new Set<CoachMark>(["click"]);
    expect(nextCoachMark("origin", done)).toBe("ladder");
    expect(nextCoachMark("ladder", new Set<CoachMark>(["speed"]))).toBeNull();
  });

  it("starts with the camera move only when something is left to show", () => {
    expect(firstCoachStep(none, true)).toBe("origin");
    expect(firstCoachStep(none, false)).toBe("click");
    expect(firstCoachStep(new Set<CoachMark>(["click", "ladder", "speed"]), true)).toBeNull();
  });

  it("records a dismissal once", () => {
    const once = withDone([], "ladder");
    expect(withDone(once, "ladder")).toBe(once);
    expect(withDone(once, "speed")).toEqual(["ladder", "speed"]);
  });

  it("names the next rung on the ladder mark", () => {
    expect(coachText("ladder", { name: "Literacy", need: "Writing." })).toBe("This ladder is their way out. Next: Literacy. Writing.");
    expect(coachText("click", null)).toBe("Click anyone to see their life.");
  });
});

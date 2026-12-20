import { describe, expect, it } from "vitest";
import type { CivEvent, Frame } from "../sim/types";
import { dailyCard, dailyChallenge, goalNow, hashText, mostDramatic, nextProgress, utcDateKey, type DailyGoal } from "./daily";

function frame(year: number, stats: Partial<Frame["stats"]> = {}, settlements = 1): Frame {
  return {
    tick: (year - 1) * 720,
    day: 0,
    season: "Spring",
    year,
    weather: "Clear",
    citizens: [],
    buildings: [],
    settlements: Array.from({ length: settlements }, (_, id) => ({ id }) as Frame["settlements"][number]),
    tile_changes: [],
    stats: { population: 30, era: "Stone", max_rung: 0, scenario_status: null, ...stats } as Frame["stats"],
    events: [],
    directives: [],
    shock: null,
    net_questions: [],
  };
}

describe("daily seed derivation", () => {
  it("uses the UTC date, not the local one", () => {
    expect(utcDateKey(new Date(Date.UTC(2026, 11, 19, 23, 59)))).toBe("2026-12-19");
    expect(utcDateKey(new Date(Date.UTC(2027, 0, 1, 0, 0)))).toBe("2027-01-01");
  });

  it("gives everyone the same challenge on the same UTC day and a different one the next day", () => {
    const morning = dailyChallenge(new Date(Date.UTC(2026, 11, 19, 1)));
    const evening = dailyChallenge(new Date(Date.UTC(2026, 11, 19, 22)));
    const tomorrow = dailyChallenge(new Date(Date.UTC(2026, 11, 20, 1)));
    expect(evening).toEqual(morning);
    expect(tomorrow.seed).not.toBe(morning.seed);
    expect(morning.date).toBe("2026-12-19");
    expect(Number.isInteger(morning.seed) && morning.seed >= 0 && morning.seed <= 2 ** 32 - 1).toBe(true);
    expect(morning.goalText.length).toBeGreaterThan(10);
  });

  it("hashes deterministically to unsigned 32-bit values", () => {
    expect(hashText("abc")).toBe(hashText("abc"));
    expect(hashText("abc")).not.toBe(hashText("abd"));
    expect(hashText("")).toBeGreaterThanOrEqual(0);
  });

  it("produces every challenge shape over a year with valid settings", () => {
    const shapes = new Set<string>();
    for (let day = 0; day < 365; day += 1) {
      const challenge = dailyChallenge(new Date(Date.UTC(2027, 0, 1 + day)));
      shapes.add(challenge.goal.type);
      if (challenge.settings.map === "Island") expect(challenge.settings.start).toBeNull();
      if (challenge.goal.type === "scenario") expect(challenge.settings).toMatchObject({ mode: "Directive", scenario: challenge.goal.scenario });
      else expect(challenge.settings.mode).toBe("Freedom");
    }
    expect(shapes).toEqual(new Set(["era", "population", "settlements", "scenario", "rung"]));
  });
});

describe("daily goal tracking", () => {
  const bronze: DailyGoal = { type: "era", era: "Bronze", byYear: 25 };

  it("judges a goal against the deadline year", () => {
    expect(goalNow(bronze, frame(10))).toBe("open");
    expect(goalNow(bronze, frame(10, { era: "Bronze" }))).toBe("met");
    expect(goalNow(bronze, frame(24, { era: "Classical" }))).toBe("met");
    expect(goalNow(bronze, frame(26, { era: "Bronze" }))).toBe("missed");
    expect(goalNow({ type: "settlements", count: 3, byYear: 20 }, frame(5, {}, 3))).toBe("met");
    expect(goalNow({ type: "scenario", scenario: "Pandemic" }, frame(5, { scenario_status: "Lost" }))).toBe("missed");
  });

  it("latches the first verdict so a later frame cannot undo it", () => {
    const open = { state: "open" as const, year: null };
    const met = nextProgress(open, bronze, frame(12, { era: "Bronze" }));
    expect(met).toEqual({ state: "met", year: 12 });
    expect(nextProgress(met, bronze, frame(40))).toBe(met);
    expect(nextProgress(open, bronze, frame(3))).toBe(open);
  });

  it("puts population, rungs and the most dramatic event on the result card", () => {
    const events: CivEvent[] = [
      { id: 1, tick: 5, kind: "Birth", text: "Ana was born", citizens: [], x: 1, y: 1 },
      { id: 2, tick: 6, kind: "Schism", text: "Thornmoor split in two", citizens: [], x: 1, y: 1 },
      { id: 3, tick: 7, kind: "Season", text: "Winter", citizens: [], x: 0, y: 0 },
    ];
    expect(mostDramatic(events)?.id).toBe(2);
    const challenge = dailyChallenge(new Date(Date.UTC(2026, 11, 19)));
    const card = dailyCard(challenge, { state: "met", year: 12 }, frame(14, { population: 33, max_rung: 2, era: "Bronze" }), events);
    expect(card.quote).toBe("Thornmoor split in two");
    expect(card.facts).toEqual(
      expect.arrayContaining([
        { label: "Result", value: "Done in year 12" },
        { label: "Population", value: "33" },
        { label: "Escape Ladder", value: "2 of 6 rungs" },
      ]),
    );
    expect(card.overline).toContain("2026-12-19");
  });
});

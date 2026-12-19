import { describe, expect, it } from "vitest";
import { compareSummaries, linkedUniverses, multiverseMilli, peakTier, sparkPath, universeKey, yearOfTier } from "./compare";
import type { UniverseSummary } from "./contract";
import { fixtureSummary, fixtureTournament } from "./fixtures";
import { toggledCompare, upsertUniverse } from "./store";

const summary = (overrides: Partial<UniverseSummary>): UniverseSummary => ({
  seed: 1,
  peak_milli: 1200,
  tier_turns: [
    { tier: 0, turn: 0, year: 0 },
    { tier: 1, turn: 0, year: 110 },
  ],
  climber: "Concord",
  route: "Handshake",
  top_alleles: [],
  heroes: [],
  ending: "Plateau",
  years: 200,
  k_curve: [100, 600, 1200],
  ...overrides,
});

describe("universe summary compare", () => {
  it("reads the peak type and the year each type was reached", () => {
    const fixture = fixtureSummary();
    expect(peakTier(fixture)).toBe(5);
    expect(yearOfTier(fixture, 1)).toBeCloseTo(112.6);
    expect(yearOfTier(summary({}), 3)).toBeNull();
  });

  it("marks the higher peak and the earlier type as better", () => {
    const a = summary({ seed: 1 });
    const b = summary({
      seed: 2,
      peak_milli: 2300,
      tier_turns: [
        { tier: 1, turn: 0, year: 90 },
        { tier: 2, turn: 300, year: 400 },
      ],
    });
    const rows = compareSummaries(a, b);
    expect(rows.find((row) => row.label === "Peak Kardashev")).toMatchObject({ a: "1.20", b: "2.30", better: "b" });
    expect(rows.find((row) => row.label === "Type I reached")?.better).toBe("b");
    expect(rows.find((row) => row.label === "Type II reached")).toMatchObject({ a: "never", better: "b" });
    expect(rows.some((row) => row.label === "Type III reached")).toBe(false);
    expect(compareSummaries(a, a).every((row) => row.better === null)).toBe(true);
  });

  it("keys forks apart from their parent seed", () => {
    expect(universeKey(summary({ seed: 7 }))).toBe("7");
    expect(universeKey(summary({ seed: 7, parent: { seed: 7, slot: 2, tick: 900 } }))).toBe("7/2@900");
  });

  it("rates Type V by the linked universes that reached Type IV", () => {
    expect(multiverseMilli(0)).toBe(4000);
    expect(multiverseMilli(16)).toBe(5000);
    expect(multiverseMilli(3)).toBe(4489);
    const tournament = fixtureTournament();
    expect(tournament).toHaveLength(12);
    expect(linkedUniverses(tournament)).toBe(tournament.filter((entry) => peakTier(entry) >= 4).length);
  });

  it("draws a sparkline path across the box", () => {
    expect(sparkPath([], 100, 20)).toBe("");
    const path = sparkPath([0, 500, 1000], 100, 20, 0);
    expect(path).toBe("M0.0,20.0 L50.0,10.0 L100.0,0.0");
  });

  it("keeps the current universe first and at most two picks", () => {
    const cards = upsertUniverse([], { key: "run:5", summary: summary({ seed: 5 }), preview: false, current: false });
    const withCurrent = upsertUniverse(cards, { key: "current:1", summary: summary({}), preview: false, current: true });
    expect(withCurrent.map((card) => card.key)).toEqual(["current:1", "run:5"]);
    const replaced = upsertUniverse(withCurrent, { key: "current:2", summary: summary({ seed: 2 }), preview: false, current: true });
    expect(replaced.map((card) => card.key)).toEqual(["current:2", "run:5"]);
    expect(toggledCompare(["a", "b"], "c")).toEqual(["b", "c"]);
    expect(toggledCompare(["a", "b"], "a")).toEqual(["b"]);
  });
});

describe("K history", () => {
  it("skips flat samples, restarts on a new world and thins on a log axis", async () => {
    const { appendHistory } = await import("./timeline");
    let history = appendHistory([], { year: 1, milli: 200 });
    expect(appendHistory(history, { year: 1.005, milli: 200 })).toBe(history);
    history = appendHistory(history, { year: 1.005, milli: 210 });
    expect(history).toHaveLength(2);
    expect(appendHistory(history, { year: 0.5, milli: 100 })).toEqual([{ year: 0.5, milli: 100 }]);
    let long = history;
    for (let step = 1; step <= 2000; step += 1) long = appendHistory(long, { year: 1.01 ** step * 2, milli: 200 + step }, 64);
    expect(long.length).toBeLessThanOrEqual(65);
    expect(long[0]).toEqual({ year: 1, milli: 200 });
    expect(long.at(-1)?.milli).toBe(2200);
  });
});

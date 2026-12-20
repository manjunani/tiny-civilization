import { describe, expect, it } from "vitest";
import type { CivEvent, Frame } from "../sim/types";
import { createMetricsCollector, median, podiumOf, robustZ, scoreWeirdness, type WorldMetrics } from "./weirdness";

function world(seed: number, overrides: Partial<WorldMetrics> = {}): WorldMetrics {
  return {
    seed,
    years: 30,
    kinds: { Birth: 20, Death: 10, Season: 120 },
    populationPeak: 45,
    populationFinal: 40,
    births: 20,
    deaths: 10,
    settlementsPeak: 2,
    writingYear: 12,
    agricultureYear: 5,
    maxRung: 1,
    era: "Agrarian",
    longestFamineStreak: 0,
    extinctYear: null,
    ...overrides,
  };
}

function event(id: number, kind: string): CivEvent {
  return { id, tick: id, kind: kind as CivEvent["kind"], text: kind, citizens: [], x: 0, y: 0 };
}

function frame(events: CivEvent[], overrides: Partial<Frame["stats"]> = {}, settlements = 1): Frame {
  return {
    tick: 0,
    day: 0,
    season: "Spring",
    year: 1,
    weather: "Clear",
    citizens: [],
    buildings: [],
    settlements: Array.from({ length: settlements }, (_, id) => ({ id }) as Frame["settlements"][number]),
    tile_changes: [],
    stats: {
      population: 40,
      births: 0,
      deaths: 0,
      food_total: 0,
      houses: 0,
      technologies: [],
      agents: 0,
      era: "Stone",
      escape_rung: 0,
      max_rung: 0,
      escape_tick: null,
      scenario: null,
      scenario_status: null,
      mode: "Freedom",
      firewall: 0,
      handshake_days: 30,
      net_answers: 0,
      ...overrides,
    },
    events,
    directives: [],
    shock: null,
    net_questions: [],
  };
}

describe("robust statistics", () => {
  it("takes the median of odd and even lists", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBe(0);
  });

  it("scores distance from the median in MAD plus one units", () => {
    expect(robustZ(10, [10, 10, 10])).toBe(0);
    expect(robustZ(14, [10, 10, 14])).toBe(4);
  });
});

describe("metrics collector", () => {
  it("dedupes events, counts kinds generically and tracks peaks, firsts and famine streaks", () => {
    const collector = createMetricsCollector(7);
    collector.observe(frame([event(1, "Famine"), event(2, "Birth")], { population: 30, births: 1, technologies: ["Agriculture"] }, 1), 1);
    collector.observe(frame([event(2, "Birth"), event(3, "Famine"), event(4, "Oracle")], { population: 50, technologies: ["Agriculture", "Writing"] }, 3), 2);
    collector.observe(frame([event(5, "Raid")], { population: 0, deaths: 9, max_rung: 2 }, 2), 3);
    const result = collector.result();
    expect(result.seed).toBe(7);
    expect(result.kinds).toEqual({ Famine: 2, Birth: 1, Oracle: 1, Raid: 1 });
    expect(result.populationPeak).toBe(50);
    expect(result.populationFinal).toBe(0);
    expect(result.settlementsPeak).toBe(3);
    expect(result.agricultureYear).toBe(1);
    expect(result.writingYear).toBe(2);
    expect(result.longestFamineStreak).toBe(2);
    expect(result.extinctYear).toBe(3);
    expect(result.deaths).toBe(9);
    expect(result.maxRung).toBe(2);
    expect(result.years).toBe(3);
  });
});

describe("weirdness scoring", () => {
  it("ranks the outlier first with plain reasons", () => {
    const cohort = [world(1), world(2), world(3), world(4, { deaths: 41, kinds: { Birth: 20, Death: 41, Schism: 1 }, writingYear: 3 }), world(5)];
    const ranked = scoreWeirdness(cohort);
    expect(ranked[0]?.world.seed).toBe(4);
    const texts = ranked[0]?.reasons.map((reason) => reason.text) ?? [];
    expect(texts).toContain("most deaths: 41");
    expect(texts).toContain("only world with a schism");
    expect(texts.length).toBeLessThanOrEqual(3);
    expect(ranked.every((entry, index) => index === 0 || entry.score <= (ranked[index - 1]?.score ?? Infinity))).toBe(true);
  });

  it("names the fastest discovery and worlds that never found a tech", () => {
    const cohort = [world(1, { writingYear: 2, deaths: 10 }), world(2), world(3), world(4), world(5, { writingYear: null })];
    const ranked = scoreWeirdness(cohort);
    const fast = ranked.find((entry) => entry.world.seed === 1);
    const never = ranked.find((entry) => entry.world.seed === 5);
    expect(fast?.reasons.map((reason) => reason.text)).toContain("Writing in year 2, fastest");
    expect(never?.reasons.map((reason) => reason.text)).toContain("never found Writing");
  });

  it("ignores season and weather kinds and gives unknown kinds a generic label", () => {
    const cohort = [world(1), world(2), world(3, { kinds: { Birth: 20, Death: 10, Season: 999, StarFall: 2 } })];
    const odd = scoreWeirdness(cohort).find((entry) => entry.world.seed === 3);
    expect(odd?.reasons.map((reason) => reason.text)).toContain("only world with star fall events");
    expect(odd?.reasons.some((reason) => reason.text.includes("season"))).toBe(false);
  });

  it("calls out a lone extinction", () => {
    const cohort = [world(1), world(2), world(3, { extinctYear: 9, populationFinal: 0 })];
    const dead = scoreWeirdness(cohort).find((entry) => entry.world.seed === 3);
    expect(dead?.reasons[0]?.text).toBe("everyone was gone by year 9");
  });

  it("splits a podium of three from the rest", () => {
    const cohort = Array.from({ length: 10 }, (_, index) => world(index, { deaths: index * 3 }));
    const { podium, rest } = podiumOf(cohort);
    expect(podium).toHaveLength(3);
    expect(rest).toHaveLength(7);
    expect(new Set([...podium, ...rest].map((entry) => entry.world.seed)).size).toBe(10);
  });

  it("gives a single world no comparative reasons", () => {
    const [only] = scoreWeirdness([world(1, { deaths: 99 })]);
    expect(only?.reasons).toEqual([]);
    expect(only?.score).toBe(0);
  });
});

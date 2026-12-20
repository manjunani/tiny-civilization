import { describe, expect, it } from "vitest";
import type { CivEvent, Frame } from "../sim/types";
import { extraMatching, isPresetId, PRESETS, rankByPreset } from "./presets";
import { createMetricsCollector, observeExtras, type WorldMetrics } from "./weirdness";

function world(seed: number, overrides: Partial<WorldMetrics> = {}): WorldMetrics {
  return {
    seed,
    years: 30,
    kinds: { Birth: 20, Death: 10 },
    populationPeak: 45,
    populationFinal: 40,
    births: 20,
    deaths: 10,
    settlementsPeak: 2,
    writingYear: null,
    agricultureYear: 5,
    maxRung: 0,
    era: "Agrarian",
    longestFamineStreak: 0,
    extinctYear: null,
    ...overrides,
  };
}

function event(id: number, tick: number, kind: string, text = kind, citizens: number[] = []): CivEvent {
  return { id, tick, kind: kind as CivEvent["kind"], text, citizens, x: 1, y: 1 };
}

function frame(events: CivEvent[]): Frame {
  return {
    tick: 0,
    day: 0,
    season: "Spring",
    year: 1,
    weather: "Clear",
    citizens: [],
    buildings: [],
    settlements: [],
    tile_changes: [],
    stats: {
      population: 30,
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
    },
    events,
    directives: [],
    shock: null,
    net_questions: [],
  };
}

describe("collector extensions", () => {
  it("counts hunger deaths, wonders, feud spans and first years from events alone", () => {
    const collector = createMetricsCollector(3);
    collector.observe(
      frame([
        event(1, 10, "Death", "Ana died of starvation at 30."),
        event(2, 20, "Death", "Bo died of old age at 70."),
        event(3, 30, "Rivalry", "Ana and Bo fell out", [4, 2]),
        event(4, 40, "WonderCompleted", "The Great Granary stands"),
        event(5, 50, "WonderRuined", "The Great Granary fell"),
      ]),
      1,
    );
    collector.observe(frame([event(6, 30 + 720 * 7, "NemesisSworn", "Bo swore", [2, 4])]), 8);
    const result = collector.result();
    expect(result.hungerDeaths).toBe(1);
    expect(result.wonders).toBe(1);
    expect(result.feudYears).toBe(7);
    expect(result.firstYears).toMatchObject({ Death: 1, Rivalry: 1, NemesisSworn: 8 });
  });

  it("reads wonders, rivalries, kept prophecies and taboo famines from the real core fields", () => {
    const collector = createMetricsCollector(4);
    const lore = {
      ...frame([event(1, 10, "FamineDilemma", "Stonemere is starving beside good fishing water"), event(2, 20, "WonderPhase", "The walls are rising on the Library of Ka")]),
      year: 12,
      wonders: [
        { id: 1, kind: "Library" as const, name: "Library of Ka", settlement: 1, builder: 1, x: 1, y: 1, phase: "Complete" as const, progress: 100, patron: null, started_year: 2, completed_year: 5, ruined_year: null },
        { id: 2, kind: "Lighthouse" as const, name: "Lighthouse of Zeth", settlement: null, builder: 2, x: 1, y: 1, phase: "Ruin" as const, progress: 100, patron: null, started_year: 1, completed_year: 3, ruined_year: 9 },
        { id: 3, kind: "StoneCircle" as const, name: "Stone Circle", settlement: 1, builder: 1, x: 1, y: 1, phase: "Rising" as const, progress: 40, patron: null, started_year: 10, completed_year: null, ruined_year: null },
      ],
      rivalries: [{ a: 1, b: 2, score: -80, since_year: 3, cause: "" }],
      prophecies: [{ id: 1, settlement: 1, prophet: 2, prophet_name: "Ror", text: "x", made_year: 1, deadline_year: 4, status: "Kept" as const }],
      houses: [{ id: 1, name: "House Ela", founder: 1, head: 1, settlement: 1, members: 3, founded_year: 2, grudges: [] }],
    };
    collector.observe(lore, 12);
    const result = collector.result();
    expect(result.wonders).toBe(2);
    expect(result.feudYears).toBe(9);
    expect(result.tabooFamines).toBe(1);
    expect(result.propheciesKept).toBe(1);
    expect(result.houses).toBe(1);
    const ranking = rankByPreset([world(1, { tabooFamines: 3 }), world(2, { hungerDeaths: 1 })], "hunger");
    expect(ranking.podium[0]?.world.seed).toBe(1);
    expect(ranking.podium[0]?.text).toBe("3 famines beside a taboo food");
  });

  it("reads unknown numeric and array fields from the raw core frame, capped and max-tracked", () => {
    const extras: Record<string, number> = {};
    observeExtras(extras, { tick: 1, citizens: [1, 2], temples: [{}, {}], wonders: [{}, {}, {}], prophecies_fulfilled: 2, stats: { population: 9, taboo_deaths: 4 } });
    observeExtras(extras, { temples: [{}], rivalries: [{}], stats: { taboo_deaths: 3 } });
    expect(extras).toEqual({ temples: 2, prophecies_fulfilled: 2, "stats.taboo_deaths": 4 });
    observeExtras(extras, null);
    observeExtras(extras, "junk");
    const many: Record<string, unknown> = {};
    for (let index = 0; index < 200; index += 1) many[`field_${index}`] = index;
    observeExtras(extras, many);
    expect(Object.keys(extras).length).toBeLessThanOrEqual(64);
  });
});

describe("weirdness presets", () => {
  it("ranks hunger by reported core fields when present and falls back to event counts", () => {
    const cohort = [world(1, { hungerDeaths: 2 }), world(2, { hungerDeaths: 9 }), world(3, { extras: { "stats.taboo_deaths": 30 } }), world(4)];
    const ranking = rankByPreset(cohort, "hunger");
    expect(ranking.podium.map((entry) => entry.world.seed)).toEqual([3, 2, 1]);
    expect(ranking.rest.map((entry) => entry.world.seed)).toEqual([4]);
    expect(ranking.podium[1]?.text).toContain("9 deaths from hunger or taboo");
  });

  it("puts the earliest literacy first and worlds that never wrote last", () => {
    const cohort = [world(1, { writingYear: 14 }), world(2, { firstYears: { RungReached: 9 } }), world(3), world(4, { writingYear: 20, firstYears: { SchoolFounded: 6 } })];
    const ranking = rankByPreset(cohort, "literacy");
    expect(ranking.podium.map((entry) => entry.world.seed)).toEqual([4, 2, 1]);
    expect(ranking.rest[0]?.text).toBe("never learned to write");
  });

  it("uses feud spans, then raids, for the longest feud", () => {
    const spans = rankByPreset([world(1, { feudYears: 3 }), world(2, { feudYears: 12.2 })], "feud");
    expect(spans.podium[0]?.world.seed).toBe(2);
    expect(spans.podium[0]?.text).toBe("a feud that lasted 12 years");
    const raids = rankByPreset([world(1, { kinds: { Raid: 2 } }), world(2, { kinds: { Raid: 5 } })], "feud");
    expect(raids.podium[0]?.text).toBe("5 raids or quarrels");
  });

  it("ignores ruin counters when counting wonders and reports an empty podium honestly", () => {
    const cohort = [world(1, { extras: { wonders_built: 2, wonders_ruined: 9 } }), world(2, { wonders: 1 })];
    expect(rankByPreset(cohort, "wonders").podium.map((entry) => entry.world.seed)).toEqual([1, 2]);
    expect(extraMatching(cohort[0] as WorldMetrics, /wonder/i, /ruin/i)).toBe(2);
    const none = rankByPreset([world(1), world(2)], "wonders");
    expect(none.empty).toBe(true);
    expect(none.podium).toHaveLength(0);
    expect(none.rest).toHaveLength(2);
  });

  it("keeps the overall lens equal to the weirdness podium", () => {
    const cohort = Array.from({ length: 6 }, (_, index) => world(index, { deaths: index * 9 }));
    const ranking = rankByPreset(cohort, "weird");
    expect(ranking.podium).toHaveLength(3);
    expect(ranking.rest).toHaveLength(3);
  });

  it("validates preset ids and gives each contest a year budget", () => {
    expect(isPresetId("feud")).toBe(true);
    expect(isPresetId("nope")).toBe(false);
    expect(isPresetId(7)).toBe(false);
    for (const preset of Object.values(PRESETS)) expect(preset.years).toBeGreaterThan(0);
  });
});

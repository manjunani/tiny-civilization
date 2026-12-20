import { describe, expect, it } from "vitest";
import type { CivEvent, Frame } from "../sim/types";
import { ACHIEVEMENTS, achievementsFile, createTracker, mergeUnlocks, observe, parseAchievements, type Unlock } from "./achievements";

function event(id: number, tick: number, kind: string, text = kind, citizens: number[] = []): CivEvent {
  return { id, tick, kind: kind as CivEvent["kind"], text, citizens, x: 1, y: 1 };
}

function frame(tick: number, stats: Partial<Frame["stats"]> = {}, extra: Partial<Frame> = {}): Frame {
  return {
    tick,
    day: 0,
    season: "Spring",
    year: Math.floor(tick / 720) + 1,
    weather: "Clear",
    citizens: [{ id: 7, x: 0, y: 0, occupation: "Farmer", goal: "Idle", health: 1, hunger: 0, energy: 1, age: 30, settlement: null, agent: true }],
    buildings: [],
    settlements: [{ id: 1 } as Frame["settlements"][number]],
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
      ...stats,
    },
    events: [],
    directives: [],
    shock: null,
    net_questions: [],
    ...extra,
  };
}

describe("achievement list", () => {
  it("has about twenty badges with unique ids and the four named in the spec", () => {
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(19);
    expect(new Set(ACHIEVEMENTS.map((entry) => entry.id)).size).toBe(ACHIEVEMENTS.length);
    for (const id of ["first-literacy", "ten-years-alive", "prophecy", "agent-exiled"]) expect(ACHIEVEMENTS.some((entry) => entry.id === id)).toBe(true);
  });
});

describe("achievement evaluation", () => {
  it("unlocks First Literacy from Writing or the first rung", () => {
    expect(observe(createTracker(), { frame: frame(0, { technologies: ["Writing"] }), fresh: [], watched: null })).toContain("first-literacy");
    expect(observe(createTracker(), { frame: frame(0, { max_rung: 1 }), fresh: [], watched: null })).toContain("first-literacy");
    expect(observe(createTracker(), { frame: frame(0), fresh: [], watched: null })).not.toContain("first-literacy");
  });

  it("needs ten watched years with no death, and a death resets the clock", () => {
    const tracker = createTracker();
    observe(tracker, { frame: frame(0), fresh: [], watched: null });
    expect(observe(tracker, { frame: frame(720 * 6), fresh: [event(1, 720 * 6, "Death", "Ana died at 70.")], watched: null })).not.toContain("ten-years-alive");
    expect(observe(tracker, { frame: frame(720 * 15, { deaths: 0 }), fresh: [], watched: null })).not.toContain("ten-years-alive");
    expect(observe(tracker, { frame: frame(720 * 16 + 1), fresh: [], watched: null })).toContain("ten-years-alive");
  });

  it("notices deaths from the stats counter even when the event was missed", () => {
    const tracker = createTracker();
    observe(tracker, { frame: frame(0, { deaths: 2 }), fresh: [], watched: null });
    observe(tracker, { frame: frame(720 * 9, { deaths: 3 }), fresh: [], watched: null });
    expect(observe(tracker, { frame: frame(720 * 12), fresh: [], watched: null })).not.toContain("ten-years-alive");
  });

  it("recognises a fulfilled prophecy by kind or text, but not a mere prophecy", () => {
    expect(observe(createTracker(), { frame: frame(0), fresh: [event(1, 0, "ProphecyFulfilled", "It happened")], watched: null })).toContain("prophecy");
    expect(observe(createTracker(), { frame: frame(0), fresh: [event(1, 0, "Prophecy", "The stranger's prophecy came true")], watched: null })).toContain("prophecy");
    expect(observe(createTracker(), { frame: frame(0), fresh: [event(1, 0, "Prophecy", "A stranger will teach us fire")], watched: null })).not.toContain("prophecy");
  });

  it("marks an exile of an agent or of the watched citizen", () => {
    expect(observe(createTracker(), { frame: frame(0), fresh: [event(1, 0, "Exiled", "Golu was exiled", [7])], watched: null })).toContain("agent-exiled");
    expect(observe(createTracker(), { frame: frame(0), fresh: [event(1, 0, "Exiled", "Bo was exiled", [9])], watched: 9 })).toContain("agent-exiled");
    expect(observe(createTracker(), { frame: frame(0), fresh: [event(1, 0, "Exiled", "Bo was exiled", [9])], watched: null })).not.toContain("agent-exiled");
  });

  it("reads new core event kinds generically", () => {
    const fresh = [
      event(1, 0, "WonderCompleted", "The Great Granary stands"),
      event(2, 0, "NemesisSworn"),
      event(3, 0, "TempleBuilt"),
      event(4, 0, "DialectDrift"),
      event(5, 0, "TabooFamine"),
      event(6, 0, "MemorialRaised"),
      event(7, 0, "HouseFounded"),
      event(8, 0, "Raid"),
      event(9, 0, "Truce"),
    ];
    const unlocked = observe(createTracker(), { frame: frame(0), fresh, watched: null });
    expect(unlocked).toEqual(expect.arrayContaining(["wonder", "feud", "faith", "dialect", "taboo", "memorial", "house", "peace"]));
  });

  it("reads the core's round 2 kinds and lists", () => {
    const kinds = observe(createTracker(), {
      frame: frame(0),
      fresh: [event(1, 0, "ProphecyKept"), event(2, 0, "FamineDilemma"), event(3, 0, "PlaceRenamed"), event(4, 0, "GuildFounded"), event(5, 0, "WonderPhase", "The walls are rising on the Stone Circle")],
      watched: null,
    });
    expect(kinds).toEqual(expect.arrayContaining(["prophecy", "taboo", "dialect", "house"]));
    expect(kinds).not.toContain("wonder");
    const lists = observe(createTracker(), {
      frame: frame(0, {}, {
        wonders: [{ id: 1, kind: "Library", name: "Library of Ka", settlement: 1, builder: 1, x: 1, y: 1, phase: "Complete", progress: 100, patron: null, started_year: 1, completed_year: 4, ruined_year: null }],
        rivalries: [{ a: 1, b: 2, score: -60, since_year: 1, cause: "" }],
        stones: [{ citizen: 3, name: "Ela", epithet: "", x: 1, y: 1, settlement: 1, died_year: 2, agent: false }],
        prophecies: [{ id: 1, settlement: 1, prophet: 2, prophet_name: "Ror", text: "x", made_year: 1, deadline_year: 4, status: "Kept" }],
        settlements: [{ id: 1, translators: 1, guilds: [] } as unknown as Frame["settlements"][number]],
      }),
      fresh: [],
      watched: null,
    });
    expect(lists).toEqual(expect.arrayContaining(["wonder", "feud", "memorial", "prophecy", "dialect"]));
  });

  it("resets its clocks when a new world starts", () => {
    const tracker = createTracker();
    observe(tracker, { frame: frame(720 * 40), fresh: [], watched: null });
    expect(observe(tracker, { frame: frame(720 * 51), fresh: [], watched: null })).not.toContain("half-century");
    observe(tracker, { frame: frame(10), fresh: [], watched: null });
    expect(tracker.startTick).toBe(10);
    expect(observe(tracker, { frame: frame(10 + 720 * 50), fresh: [], watched: null })).toContain("half-century");
  });

  it("calls silence only after people were seen", () => {
    const tracker = createTracker();
    expect(observe(tracker, { frame: frame(0, { population: 0 }, { citizens: [] }), fresh: [], watched: null })).not.toContain("silence");
    observe(tracker, { frame: frame(5), fresh: [], watched: null });
    expect(observe(tracker, { frame: frame(9, { population: 0 }, { citizens: [] }), fresh: [], watched: null })).toContain("silence");
  });
});

describe("badge files", () => {
  const unlocks: Unlock[] = [
    { id: "bronze", year: 12, seed: 42, on: "2026-12-19" },
    { id: "prophecy", year: 30, seed: null, on: "2026-12-19" },
  ];

  it("round-trips the session badges", () => {
    expect(parseAchievements(JSON.parse(JSON.stringify(achievementsFile(unlocks))))).toEqual(unlocks);
  });

  it("drops unknown or duplicate ids and cleans fields from an untrusted file", () => {
    const parsed = parseAchievements({
      format: "tiny-civilization-achievements",
      version: 1,
      unlocked: [{ id: "hacker", year: 1 }, { id: "bronze", year: -5, seed: "x", on: "\u202e2026" }, { id: "bronze", year: 3 }, 7],
    });
    expect(parsed).toEqual([{ id: "bronze", year: 1, seed: null, on: "2026" }]);
    expect(() => parseAchievements({ format: "tiny-civilization-achievements", version: 1, unlocked: new Array(500).fill({ id: "bronze" }) })).toThrow();
    expect(() => parseAchievements({ format: "tiny-civilization-achievements", version: 1 })).toThrow();
  });

  it("merges imported badges in catalogue order without losing the earlier unlock", () => {
    const merged = mergeUnlocks([{ id: "prophecy", year: 30, seed: null, on: "a" }], [{ id: "prophecy", year: 1, seed: null, on: "b" }, { id: "first-literacy", year: 2, seed: 1, on: "b" }]);
    expect(merged.map((entry) => `${entry.id}:${entry.on}`)).toEqual(["first-literacy:b", "prophecy:a"]);
  });
});

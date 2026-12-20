import { describe, expect, it } from "vitest";
import type { Frame } from "../sim/types";
import { agentBugText, agentsPresent, fileStem, overlayFacts } from "./facts";

function frame(overrides: Partial<Frame> = {}): Frame {
  return {
    tick: 1500,
    day: 3,
    season: "Summer",
    year: 3,
    weather: "Clear",
    citizens: [
      { id: 1, x: 2, y: 2, occupation: "Farmer", goal: "Idle", health: 90, hunger: 10, energy: 80, age: 31, settlement: 7, agent: false, name: "Jola" },
      { id: 2, x: 3, y: 2, occupation: "Scholar", goal: "Idle", health: 90, hunger: 10, energy: 80, age: 24, settlement: null, agent: true, name: "Golu" },
    ],
    buildings: [],
    settlements: [
      { id: 7, name: "Thornmoor", leader: null, rule: null, population: 12, food: 40, wood: 0, stone: 0, x: 2, y: 2, awareness: 0, factions: { prophets: 0, contrarians: 0 }, culture: null, relations: [], policy: null, records: 0, library: [], parent: null },
    ],
    tile_changes: [],
    stats: {
      population: 38,
      births: 1,
      deaths: 2,
      food_total: 1234,
      houses: 4,
      technologies: [],
      agents: 0,
      era: "Stone",
      escape_rung: 1,
      max_rung: 1,
      escape_tick: null,
      scenario: null,
      scenario_status: null,
      mode: "Freedom",
      firewall: 0,
      handshake_days: 0,
      net_answers: 0,
    },
    events: [],
    directives: [],
    shock: null,
    net_questions: [],
    ...overrides,
  };
}

describe("overlay facts", () => {
  it("titles the world by its largest settlement and reads the date", () => {
    const facts = overlayFacts({ frame: frame(), mode: "local", seed: 42, names: {}, events: [], selectedId: null, following: false });
    expect(facts.title).toBe("Thornmoor");
    expect(facts.when).toBe("Year 3 · Summer · Stone era");
    expect(facts.ticker[1]).toEqual({ label: "food", value: "1,234" });
    expect(facts.ladder.rung).toBe(1);
  });

  it("counts flagged agents even when stats lag", () => {
    expect(agentsPresent(frame())).toBe(1);
    expect(agentBugText(1)).toBe("1 agent here");
    expect(agentBugText(0)).toBe("");
  });

  it("describes the followed citizen", () => {
    const facts = overlayFacts({ frame: frame(), mode: "live", seed: 1, names: {}, events: [], selectedId: 1, following: true });
    expect(facts.follow).toEqual({ id: 1, name: "Jola", detail: "31, farmer of Thornmoor" });
    expect(overlayFacts({ frame: frame(), mode: "live", seed: 1, names: {}, events: [], selectedId: 1, following: false }).follow).toBeNull();
  });

  it("names files by seed and year", () => {
    expect(fileStem("local", 42, frame())).toBe("tiny-civilization-42-y3");
    expect(fileStem("live", 42, null)).toBe("tiny-civilization-live-y1");
  });
});

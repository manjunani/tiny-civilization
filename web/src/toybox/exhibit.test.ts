import { describe, expect, it } from "vitest";
import type { CivEvent, Frame } from "../sim/types";
import { buildExhibit, decodeRuns, encodeRuns, epitaphFor, MAX_COMMANDS, notableCitizens, parseExhibit, ruinsOf, type ExhibitInput } from "./exhibit";

function event(id: number, tick: number, kind: string, text: string, citizens: number[] = [], x = 3, y = 2): CivEvent {
  return { id, tick, kind: kind as CivEvent["kind"], text, citizens, x, y };
}

function frame(): Frame {
  return {
    tick: 7300,
    day: 1,
    season: "Spring",
    year: 11,
    weather: "Clear",
    citizens: [],
    buildings: [],
    settlements: [{ id: 1, name: "Thornmoor", x: 4, y: 1, population: 22, culture: { motto: "Hold fast", festival_season: "Autumn", taboo: "fish" } } as Frame["settlements"][number]],
    tile_changes: [],
    stats: { population: 22, era: "Bronze", max_rung: 1, deaths: 3 } as Frame["stats"],
    events: [],
    directives: [],
    shock: null,
    net_questions: [],
  };
}

const EVENTS: CivEvent[] = [
  event(1, 100, "SettlementFounded", "Thornmoor founded", [1], 4, 1),
  event(2, 900, "SettlementFounded", "Stonemere founded from Thornmoor", [2], 7, 3),
  event(3, 1200, "Death", "Golu died of hunger at 40.", [5], 7, 3),
  event(4, 1500, "Discovery", "Ana discovered Bronze", [6], 4, 1),
];

function input(overrides: Partial<ExhibitInput> = {}): ExhibitInput {
  return {
    source: "local",
    seed: 42,
    settings: { mode: "Directive", scenario: null, citizens: 40, firewall: 0, map: "Island", start: null },
    map: { width: 8, height: 4, kind: "Island", tiles: [0, 0, 0, 2, 2, 2, 2, 3, ...new Array(24).fill(1)] },
    frame: frame(),
    events: EVENTS,
    chronicle: [{ tick: 720, era: "Stone", title: "FirstHarvest", text: "Fields were sown." }],
    names: { 5: "Golu", 6: "Ana" },
    commands: [{ tick: 50, command: { type: "Bless", citizen: 6 } }],
    today: "2026-12-19",
    ...overrides,
  };
}

describe("exhibit map encoding", () => {
  it("round-trips tiles through run-length pairs", () => {
    const tiles = [0, 0, 0, 2, 2, 9, 1, 1];
    const runs = encodeRuns(tiles);
    expect(runs).toEqual([0, 3, 2, 2, 9, 1, 1, 2]);
    expect(Array.from(decodeRuns(runs, 4, 2))).toEqual(tiles);
  });

  it("refuses runs that overflow, underfill or carry junk", () => {
    expect(() => decodeRuns([0, 9], 2, 2)).toThrow();
    expect(() => decodeRuns([0, 3], 2, 2)).toThrow(/fill/);
    expect(() => decodeRuns([0, 1.5, 0, 2.5], 2, 2)).toThrow();
    expect(() => decodeRuns([0], 2, 2)).toThrow();
    expect(() => decodeRuns("0,4", 2, 2)).toThrow();
    expect(Array.from(decodeRuns([200, 4], 2, 2))).toEqual([255, 255, 255, 255]);
  });
});

describe("exhibit contents", () => {
  it("finds ruins of settlements that no longer stand", () => {
    expect(ruinsOf(frame(), EVENTS)).toEqual([{ name: "Stonemere", x: 7, y: 3, note: "Founded in year 2, gone by the end." }]);
    const withCore = { ...frame(), ruins: [{ id: 1, name: "Stonemere", x: 8, y: 4, founded_year: 2, fell_year: 9, peak_population: 31, wonders: ["Library of Ka"], discovered: true }] };
    expect(ruinsOf(withCore, EVENTS)).toEqual([{ name: "Stonemere", x: 8, y: 4, note: "Years 2 to 9, up to 31 people. Its broken stones: Library of Ka." }]);
  });

  it("ranks notable citizens by the drama they were part of", () => {
    const notable = notableCitizens(EVENTS, { 5: "Golu", 6: "Ana" });
    expect(notable[0]).toMatchObject({ name: "Citizen #1", x: 4, y: 1 });
    expect(notable.map((citizen) => citizen.name)).toEqual(expect.arrayContaining(["Golu", "Ana"]));
    expect(notable.find((citizen) => citizen.name === "Golu")?.note).toBe("Year 2: Golu died of hunger at 40.");
  });

  it("writes an epitaph from the end state", () => {
    const text = epitaphFor(frame(), EVENTS);
    expect(text).toContain("Thornmoor");
    expect(text).toContain("Bronze era");
    expect(text).toContain("22 of them were still alive");
  });

  it("stamps the simulation version and reads it back", () => {
    const stamped = parseExhibit(JSON.parse(JSON.stringify(buildExhibit(input({ frame: { ...frame(), sim_version: 5 } })))));
    expect(stamped.simVersion).toBe("5");
    expect(parseExhibit(JSON.parse(JSON.stringify(buildExhibit(input())))).simVersion).toBeNull();
    const tampered = JSON.parse(JSON.stringify(buildExhibit(input())));
    tampered.simVersion = "<script>";
    expect(parseExhibit(tampered).simVersion).toBeNull();
  });

  it("round-trips a full exhibit through JSON", () => {
    const file = JSON.parse(JSON.stringify(buildExhibit(input())));
    const exhibit = parseExhibit(file);
    expect(exhibit.seed).toBe(42);
    expect(exhibit.tick).toBe(7300);
    expect(exhibit.settings).toMatchObject({ mode: "Directive", map: "Island", citizens: 40 });
    expect(Array.from(exhibit.map.tiles)).toEqual(input().map.tiles);
    expect(exhibit.map.wrap).toBe(false);
    expect(exhibit.settlements[0]).toMatchObject({ name: "Thornmoor", population: 22, note: "Motto: Hold fast" });
    expect(exhibit.ruins.map((ruin) => ruin.name)).toEqual(["Stonemere"]);
    expect(exhibit.chronicle[0]).toEqual({ year: 2, era: "Stone", title: "First harvest", text: "Fields were sown." });
    expect(exhibit.commands).toEqual([{ tick: 50, command: { type: "Bless", citizen: 6 } }]);
    expect(exhibit.epitaph.length).toBeGreaterThan(20);
  });
});

describe("untrusted exhibit files", () => {
  const good = () => JSON.parse(JSON.stringify(buildExhibit(input()))) as Record<string, unknown>;

  it("refuses wrong formats, oversized maps and damaged maps", () => {
    expect(() => parseExhibit(null)).toThrow();
    expect(() => parseExhibit({ ...good(), format: "tiny-civilization-gallery" })).toThrow();
    expect(() => parseExhibit({ ...good(), map: { width: 9999, height: 4, runs: [0, 4] } })).toThrow(/out of range/);
    expect(() => parseExhibit({ ...good(), map: { width: 8, height: 4, runs: [0, 31] } })).toThrow();
    expect(() => parseExhibit({ ...good(), commands: new Array(MAX_COMMANDS + 1).fill({ tick: 0, command: { type: "Bless", citizen: 1 } }) })).toThrow(/commands/);
  });

  it("drops unknown commands, strips god powers from Freedom worlds and clamps places to the map", () => {
    const tampered = {
      ...good(),
      settings: { mode: "Freedom", map: "Island", citizens: 40 },
      commands: [{ tick: 1, command: { type: "Meteor", x: 1, y: 1 } }, { tick: 2, command: { type: "RunShell" } }, { tick: 3, command: { type: "SetFirewall", value: 5 } }, "junk"],
      settlements: [{ name: "Far", x: 500, y: -9, population: 1e12 }, { name: "", x: 1, y: 1 }, { name: "Near", x: 1, y: 1, population: "many" }],
      notable: [{ name: "<script>alert(1)</script>", note: "\u202eevil", x: "2", y: 1 }],
      epitaph: 12,
      title: "\u0000",
    };
    const exhibit = parseExhibit(tampered);
    expect(exhibit.commands).toEqual([{ tick: 3, command: { type: "SetFirewall", value: 5 } }]);
    expect(exhibit.settlements).toEqual([
      { name: "Far", x: 7, y: 0, note: "", population: 1e6 },
      { name: "Near", x: 1, y: 1, note: "", population: 0 },
    ]);
    expect(exhibit.notable[0]).toEqual({ name: "<script>alert(1)</script>", note: "evil", x: null, y: 1 });
    expect(exhibit.epitaph).toBe("");
    expect(exhibit.title).toBe("An exhibit");
  });

  it("opens a live-world exhibit without a seed as view only", () => {
    const exhibit = parseExhibit({ ...good(), seed: null, settings: null, source: "live" });
    expect(exhibit.seed).toBeNull();
    expect(exhibit.commands).toEqual([]);
    expect(exhibit.source).toBe("live");
  });
});

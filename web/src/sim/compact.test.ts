import { describe, expect, it } from "vitest";
import { CompactDecoder, DEFAULT_LEGEND, readLegend } from "./compact";
import { isLiveCompactFrame } from "./liveGuard";
import { normalizeFrame } from "./normalize";
import type { Frame } from "./types";

const settlement = (id: number, name: string, extra: Record<string, unknown> = {}) => ({ id, name, x: 4, y: 5, population: 9, food: 10, wood: 1, stone: 2, awareness: 0, faith: 0, ...extra });

function fullFrame(extra: Record<string, unknown> = {}) {
  return {
    tick: 100,
    year: 1,
    citizens: [
      { id: 1, name: "Ada", x: 2, y: 3, occupation: "Farmer", goal: "Till", health: 90, hunger: 10, energy: 80, age: 20, settlement: 7, agent: false, mark: 3, house: 4 },
      { id: 2, name: "Bo", x: 5, y: 6, occupation: "Child", goal: "Idle", health: 99, hunger: 0, energy: 99, age: 2, settlement: null, agent: true, mark: 1 },
    ],
    settlements: [settlement(7, "Larkbrook", { temple: true, religion: 2 })],
    buildings: [{ id: 1, kind: "Temple", x: 4, y: 5, settlement: 7 }],
    roads: [[1, 1], [1, 2]],
    cold_versions: { legend: 1, names: 3, buildings: 2, settlements: 5, roads: 4, religions: 1, climate: 1, cradle: 1 },
    ...extra,
  };
}

function compactFrame(extra: Record<string, unknown> = {}) {
  return {
    tick: 102,
    year: 1,
    events: [],
    citizens: [
      [1, 3, 3, 1, 8, 88, 12, 70, 20, 7, 0],
      [2, 6, 6, 7, 0, 99, 0, 99, 2, 0, 1 | 4],
    ],
    settlement_stats: [[7, 11, 30, 1, 2, 5, 12, 1]],
    cold_versions: { legend: 1, names: 3, buildings: 2, settlements: 5, roads: 4, religions: 1, climate: 1, cradle: 1 },
    ...extra,
  };
}

function started(): CompactDecoder {
  const decoder = new CompactDecoder();
  decoder.acceptFull(fullFrame());
  return decoder;
}

describe("compact spectator frames", () => {
  it("decodes citizen rows through the legend and joins names, marks and houses", () => {
    const { frame, gaps } = started().decodeCompact(compactFrame());
    expect(gaps).toEqual([]);
    const citizens = frame.citizens as Record<string, unknown>[];
    expect(citizens[0]).toMatchObject({ id: 1, x: 3, y: 3, occupation: "Farmer", goal: "Till", health: 88, settlement: 7, agent: false, name: "Ada", mark: 3, house: 4 });
    expect(citizens[1]).toMatchObject({ id: 2, occupation: "Child", goal: "Idle", settlement: null, agent: true, sick: true, name: "Bo" });
    expect(citizens[1]?.house).toBeUndefined();
    expect(citizens[0]?.sick).toBeUndefined();
  });

  it("lays settlement stats over the cold settlement objects and keeps the steady fields", () => {
    const { frame } = started().decodeCompact(compactFrame());
    const [larkbrook] = frame.settlements as Record<string, unknown>[];
    expect(larkbrook).toMatchObject({ id: 7, name: "Larkbrook", population: 11, food: 30, awareness: 5, faith: 12, sick: 1, temple: true });
    expect(frame.settlement_stats).toBeUndefined();
    expect(frame.cold_versions).toBeUndefined();
  });

  it("fills every cold list from the held state, with absent objects left out", () => {
    const { frame } = started().decodeCompact(compactFrame());
    expect(frame.roads).toEqual([[1, 1], [1, 2]]);
    expect(frame.buildings).toHaveLength(1);
    expect(frame.religions).toEqual([]);
    expect("climate" in frame).toBe(false);
    expect("cradle" in frame).toBe(false);
  });

  it("applies a newer cold list and ignores an older one", () => {
    const decoder = started();
    decoder.decodeCompact(compactFrame({ cold: { roads: { version: 6, items: [[9, 9]] } }, cold_versions: { roads: 6 } }));
    expect(decoder.heldVersion("roads")).toBe(6);
    const { frame } = decoder.decodeCompact(compactFrame({ cold: { roads: { version: 5, items: [[0, 0]] } }, cold_versions: { roads: 6 } }));
    expect(frame.roads).toEqual([[9, 9]]);
  });

  it("accepts a refresh at the same version", () => {
    const decoder = started();
    const { frame } = decoder.decodeCompact(compactFrame({ cold: { roads: { version: 4, items: [[2, 2]] } } }));
    expect(frame.roads).toEqual([[2, 2]]);
  });

  it("clears an object list sent as null and empties a list sent as []", () => {
    const decoder = started();
    decoder.decodeCompact(compactFrame({ cold: { cradle: { version: 2, items: { x: 1, y: 2, label: "Yellow River" } }, roads: { version: 5, items: [] } } }));
    let { frame } = decoder.decodeCompact(compactFrame());
    expect(frame.cradle).toMatchObject({ label: "Yellow River" });
    expect(frame.roads).toEqual([]);
    decoder.decodeCompact(compactFrame({ cold: { cradle: { version: 3, items: null } } }));
    ({ frame } = decoder.decodeCompact(compactFrame()));
    expect("cradle" in frame).toBe(false);
  });

  it("follows a legend whose fields and enums moved", () => {
    const decoder = started();
    const legend = {
      citizen_fields: ["id", "flags", "x", "y", "occupation", "goal", "health", "hunger", "energy", "age", "settlement", "extra"],
      settlement_fields: ["id", "food", "population"],
      name_fields: ["id", "name", "mark", "house"],
      occupations: ["Herder", "Priest"],
      goals: ["Pray", "Idle"],
      flags: { agent: 8, dormant: 16, sick: 32 },
    };
    const { frame } = decoder.decodeCompact(
      compactFrame({
        cold: { legend: { version: 2, items: legend } },
        citizens: [[1, 8 | 16, 4, 4, 1, 0, 50, 50, 50, 30, 7, 999]],
        settlement_stats: [[7, 44, 3]],
      }),
    );
    const [citizen] = frame.citizens as Record<string, unknown>[];
    expect(citizen).toMatchObject({ id: 1, x: 4, y: 4, occupation: "Priest", goal: "Pray", agent: true, dormant: true, age: 30 });
    expect(citizen?.sick).toBeUndefined();
    expect((frame.settlements as Record<string, unknown>[])[0]).toMatchObject({ food: 44, population: 3 });
  });

  it("falls back to the default legend and safe values for odd rows", () => {
    const decoder = new CompactDecoder();
    const { frame } = decoder.decodeCompact({ tick: 1, citizens: [[5, 1, 1, 99, 99, 1, 1, 1, 1, 0, 0], "junk", [null]], settlement_stats: [[1, 2]] });
    const citizens = frame.citizens as Record<string, unknown>[];
    expect(citizens).toHaveLength(1);
    expect(citizens[0]).toMatchObject({ id: 5, occupation: "Gatherer", goal: "Idle", settlement: null });
    expect(citizens[0]?.name).toBeUndefined();
    expect(frame.settlements).toEqual([]);
    expect(readLegend(null)).toBe(DEFAULT_LEGEND);
  });

  it("reports lists whose version moved without the list, and keeps the old content", () => {
    const decoder = started();
    const { frame, gaps } = decoder.decodeCompact(compactFrame({ cold_versions: { legend: 1, names: 3, buildings: 3, settlements: 5, roads: 4, herds: 1 } }));
    expect(gaps.sort()).toEqual(["buildings", "herds"]);
    expect(frame.buildings).toHaveLength(1);
  });

  it("repairs a gap from /api/frame without going back on newer lists", () => {
    const decoder = started();
    decoder.decodeCompact(compactFrame({ cold: { roads: { version: 9, items: [[7, 7]] } } }));
    decoder.adoptCold({
      ...fullFrame({ buildings: [{ id: 1, kind: "Temple", x: 4, y: 5, settlement: 7 }, { id: 2, kind: "Market", x: 5, y: 5, settlement: 7 }], roads: [[0, 0]] }),
      cold_versions: { names: 3, buildings: 3, settlements: 5, roads: 8 },
    });
    const { frame, gaps } = decoder.decodeCompact(compactFrame({ cold_versions: { buildings: 3, roads: 9 } }));
    expect(gaps).toEqual([]);
    expect(frame.buildings).toHaveLength(2);
    expect(frame.roads).toEqual([[7, 7]]);
  });

  it("takes names from a new names list and lets a fresh first frame reset everything", () => {
    const decoder = started();
    decoder.decodeCompact(compactFrame({ cold: { names: { version: 4, items: [[1, "Ada Prime", 9, 0], [3, "Cy", 2, 5]] } } }));
    const { frame } = decoder.decodeCompact(compactFrame({ citizens: [[1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0], [3, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0]] }));
    const citizens = frame.citizens as Record<string, unknown>[];
    expect(citizens[0]).toMatchObject({ name: "Ada Prime", mark: 9 });
    expect(citizens[0]?.house).toBeUndefined();
    expect(citizens[1]).toMatchObject({ name: "Cy", house: 5 });
    const full = decoder.acceptFull(fullFrame({ roads: [] }));
    expect(full.cold_versions).toBeUndefined();
    expect(decoder.decodeCompact(compactFrame()).frame.roads).toEqual([]);
  });

  it("produces a frame the normal pipeline reads as a full frame", () => {
    const { frame } = started().decodeCompact(compactFrame({ caravans: [{ id: 1, kind: "Pilgrims", from: 7, to: 8, x: 3, y: 3, people: 2, progress: 40 }] }));
    const normalized = normalizeFrame(frame as unknown as Frame);
    expect(normalized.cold?.split).toBe(false);
    expect(normalized.citizens).toHaveLength(2);
    expect(normalized.settlements[0]).toMatchObject({ population: 11, temple: true, religion: 2 });
    expect(normalized.caravans?.[0]).toMatchObject({ kind: "Pilgrims", progress: 40 });
    expect(normalized.roads).toEqual([[1, 1], [1, 2]]);
  });
});

describe("compact frame guard", () => {
  it("accepts a well-formed compact frame", () => {
    expect(isLiveCompactFrame(compactFrame({ cold: { names: { version: 1, items: [[1, "Ada", 1, 0]] }, roads: { version: 1, items: [[1, 2]] }, cradle: { version: 1, items: null } } }))).toBe(true);
  });

  it("rejects citizen rows with non-numbers, bad cold payloads and bad versions", () => {
    expect(isLiveCompactFrame(compactFrame({ citizens: [[1, "x"]] }))).toBe(false);
    expect(isLiveCompactFrame(compactFrame({ cold: { roads: [[1, 2]] } }))).toBe(false);
    expect(isLiveCompactFrame(compactFrame({ cold: { buildings: { version: 1, items: [{ id: "a" }] } } }))).toBe(false);
    expect(isLiveCompactFrame(compactFrame({ cold_versions: { roads: "4" } }))).toBe(false);
    expect(isLiveCompactFrame(compactFrame({ tick: -1 }))).toBe(false);
  });
});

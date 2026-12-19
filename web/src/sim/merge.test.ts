import { describe, expect, it } from "vitest";
import {
  appendToEventLog,
  EVENT_LOG_CAP,
  mergeEvents,
  mergeFrames,
  mergeTileChanges,
  withdrawDepartedWords,
} from "./merge";
import type { CivEvent, Frame } from "./types";

function event(id: number, tick = id): CivEvent {
  return { id, tick, kind: "Birth", text: `event ${id}`, citizens: [id], x: 0, y: 0 };
}

function frame(tick: number, overrides: Partial<Frame> = {}): Frame {
  return {
    tick,
    day: Math.floor(tick / 24),
    season: "Spring",
    year: 0,
    weather: "Clear",
    citizens: [],
    buildings: [],
    settlements: [],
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

describe("mergeEvents", () => {
  it("keeps order and drops duplicate ids", () => {
    const merged = mergeEvents([event(1), event(2)], [event(2), event(3)]);
    expect(merged.map((e) => e.id)).toEqual([1, 2, 3]);
  });
});

describe("mergeTileChanges", () => {
  it("keeps the latest kind per tile", () => {
    const merged = mergeTileChanges(
      [
        { x: 1, y: 1, kind: 2 },
        { x: 2, y: 2, kind: 3 },
      ],
      [{ x: 1, y: 1, kind: 6 }],
    );
    expect(merged).toEqual([
      { x: 2, y: 2, kind: 3 },
      { x: 1, y: 1, kind: 6 },
    ]);
  });
});

describe("mergeFrames", () => {
  it("takes state from the newer frame and accumulates events and tile changes", () => {
    const older = frame(10, { events: [event(1)], tile_changes: [{ x: 0, y: 0, kind: 6 }], weather: "Rain" });
    const newer = frame(14, { events: [event(2)], tile_changes: [{ x: 5, y: 5, kind: 2 }] });
    const merged = mergeFrames(older, newer);
    expect(merged.tick).toBe(14);
    expect(merged.weather).toBe("Clear");
    expect(merged.events.map((e) => e.id)).toEqual([1, 2]);
    expect(merged.tile_changes).toHaveLength(2);
  });

  it("chains across several skipped frames", () => {
    const chained = [frame(2, { events: [event(2)] }), frame(3, { events: [event(3)] })].reduce(
      mergeFrames,
      frame(1, { events: [event(1)] }),
    );
    expect(chained.tick).toBe(3);
    expect(chained.events.map((e) => e.id)).toEqual([1, 2, 3]);
  });
});

describe("capped merging", () => {
  it("keeps only the newest events up to the cap", () => {
    const merged = mergeEvents([event(1), event(2), event(3)], [event(4), event(5)], 3);
    expect(merged.map((e) => e.id)).toEqual([3, 4, 5]);
  });

  it("stays bounded across a long chain of replay chunks", () => {
    let pending = frame(0);
    for (let chunk = 1; chunk <= 400; chunk += 1) {
      const events = Array.from({ length: 5 }, (_, index) => event(chunk * 5 + index, chunk));
      const tile_changes = Array.from({ length: 5 }, (_, index) => ({ x: index, y: chunk % 7, kind: chunk % 7 }));
      pending = mergeFrames(pending, frame(chunk, { events, tile_changes }));
    }
    expect(pending.tick).toBe(400);
    expect(pending.events).toHaveLength(EVENT_LOG_CAP);
    expect(pending.events[pending.events.length - 1]?.id).toBe(2004);
    expect(pending.events[0]?.id).toBe(2005 - EVENT_LOG_CAP);
    expect(pending.tile_changes).toHaveLength(35);
  });
});

describe("appendToEventLog", () => {
  it("appends only unseen ids and caps the log", () => {
    const log = [event(1), event(2), event(3)];
    const next = appendToEventLog(log, [event(3), event(5), event(4), event(5)], 4);
    expect(next.map((e) => e.id)).toEqual([2, 3, 4, 5]);
  });

  it("returns the same array when nothing is new", () => {
    const log = [event(1)];
    expect(appendToEventLog(log, [event(1)], 10)).toBe(log);
  });
});

describe("withdrawDepartedWords", () => {
  const said = (id: number, citizen: number, text: string): CivEvent => ({
    id,
    tick: id,
    kind: "AgentSaid",
    text,
    citizens: [citizen],
    x: 0,
    y: 0,
  });
  const left = (id: number, citizen: number): CivEvent => ({
    id,
    tick: id,
    kind: "AgentLeft",
    text: "Wren left the world",
    citizens: [citizen],
    x: 0,
    y: 0,
  });

  it("withdraws the words of an agent that left and keeps the speaker prefix", () => {
    const log = [said(1, 41, "Wren says: Many hands make a warm house."), said(2, 42, "Kestrel says: Hello.")];
    const out = withdrawDepartedWords(log, [left(3, 41)]);
    expect(out[0]?.text).toBe("Wren says: (words withdrawn)");
    expect(out[1]?.text).toBe("Kestrel says: Hello.");
  });

  it("withdraws a Net answer given by the departed agent", () => {
    const answer: CivEvent = { ...said(1, 41, "Wren answered Ironford: rotate the crops"), kind: "Enlightenment" };
    const out = withdrawDepartedWords([answer], [left(2, 41)]);
    expect(out[0]?.text).toBe("Wren answered Ironford: (words withdrawn)");
  });

  it("returns the same log when nobody left", () => {
    const log = [said(1, 41, "Wren says: Hi.")];
    expect(withdrawDepartedWords(log, [event(2)])).toBe(log);
  });
});

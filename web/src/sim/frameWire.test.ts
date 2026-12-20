import { describe, expect, it } from "vitest";
import { FrameDecoder, FrameEncoder } from "./frameWire";
import type { CitizenSummary, Frame, Settlement } from "./types";

function citizen(id: number, patch: Partial<CitizenSummary> = {}): CitizenSummary {
  return { id, x: id, y: id + 1, occupation: "Farmer", goal: "Till", health: 90, hunger: 10, energy: 70, age: 20, settlement: 1, agent: false, name: `C${id}`, mark: 1, house: 2, ...patch };
}

function settlement(id: number, patch: Partial<Settlement> = {}): Settlement {
  return { id, name: `S${id}`, population: 10, food: 50, culture: { values: [1, 2, 3] }, relations: [], ...patch } as unknown as Settlement;
}

function frame(tick: number, patch: Partial<Frame> = {}): Frame {
  return {
    tick,
    day: 1,
    season: "Spring",
    year: 1,
    weather: "Clear",
    citizens: [citizen(1), citizen(2)],
    buildings: [{ id: 1, kind: "House", x: 1, y: 1, settlement: 1 }],
    settlements: [settlement(1), settlement(2)],
    tile_changes: [],
    stats: { population: 2, technologies: ["Fire"], era: "Stone" },
    events: [],
    directives: [],
    shock: null,
    net_questions: [],
    wonders: [],
    ...patch,
  } as unknown as Frame;
}

function plain(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

describe("frame wire", () => {
  it("round-trips a sequence of frames", () => {
    const encoder = new FrameEncoder();
    const decoder = new FrameDecoder();
    const frames = [
      frame(1),
      frame(2, { citizens: [citizen(1, { x: 5 }), citizen(2), citizen(3, { settlement: null, agent: true, dormant: true })] }),
      frame(3, { settlements: [settlement(1, { food: 49 })], buildings: [], wonders: undefined, events: [{ id: 1, tick: 3, kind: "Birth", text: "x", citizens: [3], x: 1, y: 1 }] as unknown as Frame["events"] }),
      frame(4, { stats: { population: 3, technologies: ["Fire", "Pottery"], era: "Stone" } as unknown as Frame["stats"] }),
    ];
    for (const original of frames) {
      const { wire } = encoder.encode(original);
      const decoded = decoder.decode(wire);
      expect(plain(decoded)).toEqual(plain(original));
    }
  });

  it("keeps references for parts that did not change", () => {
    const encoder = new FrameEncoder();
    const decoder = new FrameDecoder();
    const first = decoder.decode(encoder.encode(frame(1)).wire) as Frame;
    const second = decoder.decode(encoder.encode(frame(2, { citizens: [citizen(1, { x: 9 }), citizen(2)], settlements: [settlement(1, { food: 1 }), settlement(2)] })).wire) as Frame;
    expect(second.buildings).toBe(first.buildings);
    expect(second.stats).toBe(first.stats);
    expect(second.citizens[1]).toBe(first.citizens[1]);
    expect(second.citizens[0]).not.toBe(first.citizens[0]);
    expect(second.settlements[1]).toBe(first.settlements[1]);
    expect(second.settlements[0]?.culture).toBe(first.settlements[0]?.culture);
  });

  it("sends unchanged lists only once", () => {
    const encoder = new FrameEncoder();
    const first = encoder.encode(frame(1)).wire;
    const second = encoder.encode(frame(2)).wire;
    expect(first.head.buildings).toBeDefined();
    expect(second.head.buildings).toBeUndefined();
    expect(second.same).toContain("buildings");
    expect(second.citizens.names).toEqual([]);
    expect(second.citizens.dict).toBeNull();
  });

  it("carries citizens with unknown fields as whole objects", () => {
    const encoder = new FrameEncoder();
    const decoder = new FrameDecoder();
    const odd = { ...citizen(7), x: 1.5, faith: "Sun" } as unknown as CitizenSummary;
    const decoded = decoder.decode(encoder.encode(frame(1, { citizens: [odd, citizen(2)] })).wire) as Frame;
    expect(decoded.citizens[0]).toEqual(odd);
    expect(plain(decoded.citizens[1])).toEqual(plain(citizen(2)));
  });

  it("refuses a frame whose base it never saw and restarts on a full frame", () => {
    const encoder = new FrameEncoder();
    const decoder = new FrameDecoder();
    encoder.encode(frame(1));
    expect(decoder.decode(encoder.encode(frame(2)).wire)).toBeNull();
    encoder.reset();
    expect(decoder.decode(encoder.encode(frame(3)).wire)?.tick).toBe(3);
  });
});

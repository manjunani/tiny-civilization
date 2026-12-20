import { describe, expect, it } from "vitest";
import type { CivEvent } from "../sim/types";
import { batchDrama, cellKey, decayFactor, DRAMA_HALF_LIFE_MS, DramaLedger, dramaTag, eventDrama, kindWeight, tagWords } from "./drama";

function event(id: number, kind: string, x: number, y: number, citizens: number[] = [], drama?: number): CivEvent {
  return { id, tick: id, kind: kind as CivEvent["kind"], text: `${kind} ${id}`, citizens, x, y, ...(drama === undefined ? {} : { drama }) };
}

const here = (entry: CivEvent) => ({ x: entry.x, y: entry.y });

describe("drama weights", () => {
  it("ranks deaths, rungs and founding above births and weather", () => {
    expect(kindWeight("Death")).toBeGreaterThan(kindWeight("Birth"));
    expect(kindWeight("RungReached")).toBeGreaterThan(kindWeight("Discovery"));
    expect(kindWeight("Season")).toBe(0);
    expect(kindWeight("WeatherChange")).toBe(0);
  });

  it("reads new core kinds by their names", () => {
    expect(kindWeight("TabooFamine")).toBeGreaterThanOrEqual(7);
    expect(kindWeight("NemesisDuel")).toBeGreaterThanOrEqual(7);
    expect(kindWeight("ShrineRaised")).toBe(5);
    expect(kindWeight("TempleBuilt")).toBe(4);
    expect(kindWeight("WonderFinished")).toBe(5);
    expect(kindWeight("SomethingNew")).toBe(1);
  });

  it("uses the core's 0 to 100 drama score when present, scaled to the weights", () => {
    expect(eventDrama({ kind: "Birth", drama: 90 })).toBe(9);
    expect(eventDrama({ kind: "Death", drama: 25 })).toBe(2.5);
    expect(eventDrama({ kind: "Escape", drama: 250 })).toBe(10);
    expect(eventDrama({ kind: "Birth", drama: null })).toBe(3);
    expect(eventDrama({ kind: "Birth", drama: 0 })).toBe(3);
    expect(batchDrama([{ kind: "Death" }, { kind: "Birth" }])).toBe(9);
  });

  it("reads the core's drama tag and words it", () => {
    expect(dramaTag({ drama_tag: " Leader-Death " })).toBe("leader-death");
    expect(dramaTag({ drama_tag: "" })).toBeNull();
    expect(dramaTag({ drama_tag: null })).toBeNull();
    expect(tagWords("taboo")).toBe("A taboo");
    expect(tagWords("night-watch")).toBe("Night watch");
  });

  it("halves with each half-life", () => {
    expect(decayFactor(0)).toBe(1);
    expect(decayFactor(DRAMA_HALF_LIFE_MS)).toBeCloseTo(0.5);
    expect(decayFactor(DRAMA_HALF_LIFE_MS * 2)).toBeCloseTo(0.25);
  });
});

describe("cells", () => {
  it("wraps across the date line on Earth", () => {
    expect(cellKey(1, 10, 256)).toBe(cellKey(257, 10, 256));
    expect(cellKey(-1, 10, 256)).toBe(cellKey(255, 10, 256));
    expect(cellKey(1, 10, 256)).not.toBe(cellKey(30, 10, 256));
  });
});

describe("drama ledger", () => {
  it("aggregates nearby events into one hotspot led by its biggest moment", () => {
    const ledger = new DramaLedger(256);
    ledger.add([event(1, "Birth", 10, 10, [5]), event(2, "Death", 11, 11, [6]), event(3, "Season", 100, 40)], 0, here);
    const spots = ledger.hotspots(0);
    expect(spots).toHaveLength(1);
    expect(spots[0]?.score).toBe(9);
    expect(spots[0]?.event.kind).toBe("Death");
  });

  it("sorts hotspots by decayed score, so fresh moments beat stale ones", () => {
    const ledger = new DramaLedger(256);
    ledger.add([event(1, "Raid", 10, 10)], 0, here);
    ledger.add([event(2, "Death", 80, 40)], DRAMA_HALF_LIFE_MS, here);
    const spots = ledger.hotspots(DRAMA_HALF_LIFE_MS);
    expect(spots[0]?.event.kind).toBe("Death");
    expect(spots[1]?.score).toBeCloseTo(4);
  });

  it("counts every event once, skips unplaced ones and forgets old ones", () => {
    const ledger = new DramaLedger(256);
    const batch = [event(1, "Death", 10, 10)];
    expect(ledger.add(batch, 0, here)).toBe(6);
    expect(ledger.add(batch, 0, here)).toBe(0);
    expect(ledger.add([event(2, "Death", 0, 0)], 0, () => null)).toBe(0);
    ledger.add([event(3, "Birth", 50, 50)], DRAMA_HALF_LIFE_MS * 7, here);
    expect(ledger.size()).toBe(1);
  });

  it("scores citizens by the drama around them and flags agents", () => {
    const ledger = new DramaLedger(null);
    ledger.add([event(1, "Death", 1, 1, [4]), event(2, "AgentSaid", 30, 30, [9]), event(3, "Birth", 1, 2, [4, 2])], 0, here);
    expect(ledger.citizens(0)[0]).toEqual({ id: 4, score: 9 });
    expect(ledger.hotspots(0).find((spot) => spot.event.kind === "AgentSaid")?.agent).toBe(true);
  });
});

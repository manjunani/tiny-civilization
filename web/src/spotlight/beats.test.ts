import { describe, expect, it } from "vitest";
import type { CivEvent } from "../sim/types";
import { beatsFor, deathOf, endingLine, humanizeKind, isNewBeat, lastEventId, yearOf } from "./beats";

function event(id: number, kind: string, citizens: number[], tick: number): CivEvent {
  return { id, tick, kind: kind as CivEvent["kind"], text: `${kind} ${id}`, citizens, x: 0, y: 0 };
}

const log = [event(1, "Birth", [5, 1], 10), event(2, "Pairing", [5, 6], 800), event(3, "Discovery", [7], 900), event(4, "FamineDilemma", [5], 1500), event(5, "Death", [5], 2200)];

describe("beats", () => {
  it("lists events naming the citizen, newest first, capped", () => {
    const beats = beatsFor(log, 5);
    expect(beats.map((beat) => beat.id)).toEqual([5, 4, 2]);
    expect(beats[1]).toMatchObject({ year: 3, label: "Famine dilemma", text: "FamineDilemma 4" });
  });

  it("marks beats newer than the panel's first event as new", () => {
    const since = lastEventId(log.slice(0, 3));
    const beats = beatsFor(log, 5);
    expect(beats.map((beat) => isNewBeat(beat, since))).toEqual([true, true, false]);
    expect(lastEventId([])).toBe(Number.NEGATIVE_INFINITY);
  });

  it("humanises kinds and years", () => {
    expect(humanizeKind("RungReached")).toBe("Rung reached");
    expect(yearOf(0)).toBe(1);
    expect(yearOf(720)).toBe(2);
  });

  it("writes the ending line from the death or the last tick seen", () => {
    expect(deathOf(log, 5)?.id).toBe(5);
    expect(endingLine(deathOf(log, 5), 9999)).toBe("Their story ended in Year 4.");
    expect(endingLine(null, 1440)).toBe("Their story ended in Year 3.");
  });
});

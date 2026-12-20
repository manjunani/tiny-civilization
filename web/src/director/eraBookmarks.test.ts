import { describe, expect, it } from "vitest";
import type { ChronicleEntry, CivEvent } from "../sim/types";
import { eraBookmarks } from "./eraBookmarks";

function event(id: number, tick: number, kind: CivEvent["kind"], text: string, x = 10, y = 12, citizens: number[] = []): CivEvent {
  return { id, tick, kind, text, citizens, x, y };
}

const chronicle: ChronicleEntry[] = [
  { tick: 0, era: "Stone", title: "FirstDay", text: "Forty people woke by the river." },
  { tick: 2200, era: "Agrarian", title: "EraReached", text: "Thornmoor learned to farm." },
  { tick: 2500, era: "Agrarian", title: "SettlementFounded", text: "Stonemere was founded." },
  { tick: 9000, era: "Bronze", title: "EraReached", text: "Bronze rang in Stonemere." },
];

describe("era bookmarks", () => {
  it("makes one bookmark per era, oldest first, in the chronicle's words", () => {
    const marks = eraBookmarks(chronicle, []);
    expect(marks.map((mark) => mark.era)).toEqual(["Stone", "Agrarian", "Bronze"]);
    expect(marks[1]).toMatchObject({ tick: 2200, year: 4, title: "Era reached", text: "Thornmoor learned to farm." });
  });

  it("places a bookmark at the EraReached event when it has a place", () => {
    const marks = eraBookmarks(chronicle, [event(5, 2201, "EraReached", "The Agrarian era begins", 33, 44, [7])]);
    const agrarian = marks.find((mark) => mark.era === "Agrarian");
    expect(agrarian).toMatchObject({ tick: 2201, x: 33, y: 44, citizen: 7 });
  });

  it("falls back to a nearby located event, or no place at all", () => {
    const marks = eraBookmarks(chronicle, [event(9, 9010, "Discovery", "Ana discovered Bronze", 5, 6)]);
    expect(marks.find((mark) => mark.era === "Bronze")).toMatchObject({ x: 5, y: 6 });
    expect(marks.find((mark) => mark.era === "Stone")).toMatchObject({ x: null, y: null });
  });

  it("adds eras known only from events", () => {
    const marks = eraBookmarks([], [event(3, 4000, "EraReached", "The Classical era dawns", 1, 2)]);
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ era: "Classical", title: "The Classical era", text: "The Classical era dawns" });
  });
});

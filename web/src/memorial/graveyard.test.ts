import { describe, expect, it } from "vitest";
import type { CivEvent, EventKind } from "../sim/types";
import { buildGraves, groupGraves, nearestSettlementName, notable, parseDeathText, UNSETTLED, withCoreMarkers, yearOfGraveTick } from "./graveyard";

let nextId = 1;
function event(kind: EventKind, text: string, citizens: number[], tick = 100, x = 10, y = 10): CivEvent {
  return { id: nextId++, tick, kind, text, citizens, x, y };
}

const settlements = [
  { id: 1, name: "Thornmoor", x: 10, y: 10 },
  { id: 2, name: "Stonemere", x: 60, y: 40 },
];

describe("parseDeathText", () => {
  it("reads the core's sentence", () => {
    expect(parseDeathText("Jola died of hunger at 34")).toEqual({ name: "Jola", cause: "of hunger", age: 34 });
    expect(parseDeathText("Jola the Younger died of old age at 71")).toEqual({ name: "Jola the Younger", cause: "of old age", age: 71 });
  });

  it("falls back for other wording", () => {
    expect(parseDeathText("Nin died")).toEqual({ name: "Nin", cause: null, age: null });
    expect(parseDeathText("A meteor fell")).toEqual({ name: "A meteor fell", cause: null, age: null });
  });
});

describe("graves", () => {
  it("counts years from tick 0 as year 1", () => {
    expect(yearOfGraveTick(0)).toBe(1);
    expect(yearOfGraveTick(720)).toBe(2);
  });

  it("finds the nearest settlement or the wilds", () => {
    expect(nearestSettlementName(12, 9, settlements)).toBe("Thornmoor");
    expect(nearestSettlementName(200, 90, settlements)).toBe(UNSETTLED);
  });

  it("builds graves with roles and epitaphs from the log", () => {
    const log = [
      event("SettlementFounded", "Thornmoor was founded", [7, 8]),
      event("LeaderChosen", "Sado leads Thornmoor", [7]),
      event("Birth", "Ama was born to Peve and Sado", [9, 8, 7]),
      event("Birth", "Ko was born to Peve and Sado", [11, 8, 7]),
      event("AgentJoined", "Golu joined the world as an outside agent", [12]),
      event("Death", "Sado died of old age at 66", [7], 2000, 11, 10),
      event("Death", "Golu died of hunger at 30", [12], 3000, 61, 41),
      event("Death", "Sado died of old age at 66", [7], 2100),
    ];
    const graves = buildGraves(log, settlements);
    expect(graves.map((grave) => grave.name)).toEqual(["Golu", "Sado"]);
    const sado = graves[1]!;
    expect(sado).toMatchObject({ leader: true, founder: true, children: 2, age: 66, year: 3, settlement: "Thornmoor" });
    expect(sado.epitaph).toBe("Sado, 66. Died of old age in Year 3. Led Thornmoor, founded a settlement, left 2 children.");
    expect(graves[0]!.agent).toBe(true);
    expect(graves[0]!.settlement).toBe("Stonemere");
    expect(notable(sado)).toBe(true);
  });

  it("groups by settlement with the newest first", () => {
    const log = [
      event("Death", "A died of hunger at 3", [1], 100, 10, 10),
      event("Death", "B died of cold at 40", [2], 500, 60, 40),
      event("Death", "C died of plague at 22", [3], 300, 10, 11),
    ];
    const groups = groupGraves(buildGraves(log, settlements));
    expect(groups.map((group) => group.settlement)).toEqual(["Stonemere", "Thornmoor"]);
    expect(groups[1]!.graves.map((grave) => grave.name)).toEqual(["C", "A"]);
  });
});

describe("core graves and stones", () => {
  it("moves graves to the core's graveyard, adds stones and graves the log no longer holds", () => {
    const graves = buildGraves([event("Death", "Ela died of old age at 70", [5], 720 * 4, 10, 10)], settlements);
    const merged = withCoreMarkers(
      graves,
      [
        { citizen: 5, name: "Ela", x: 13, y: 14, died_year: 5 },
        { citizen: 6, name: "Tien", x: 14, y: 14, died_year: 2 },
      ],
      [{ citizen: 5, name: "Ela", epithet: "founder of House Ela", x: 13, y: 14, settlement: 1, died_year: 5, agent: false }],
      settlements,
    );
    const ela = merged.find((grave) => grave.id === 5);
    expect(ela).toMatchObject({ x: 13, y: 14, stone: "founder of House Ela", marked: true });
    expect(notable(ela!)).toBe(true);
    const tien = merged.find((grave) => grave.id === 6);
    expect(tien).toMatchObject({ name: "Tien", year: 2, settlement: "Thornmoor", eventId: -1 });
    expect(merged.map((grave) => grave.id)).toEqual([5, 6]);
  });
});

import { describe, expect, it } from "vitest";
import type { CitizenSummary, CivEvent, Settlement } from "../sim/types";
import { KEEP_MARGIN, pickSpotlight, scoreCitizens, type Candidate, type WorldView } from "./score";

function citizen(id: number, age: number, extra: Partial<CitizenSummary> = {}): CitizenSummary {
  return { id, x: 1, y: 1, occupation: "Gatherer", goal: "Idle", health: 90, hunger: 10, energy: 80, age, settlement: 1, agent: false, name: `C${id}`, ...extra };
}

let nextId = 1;
function event(kind: CivEvent["kind"], citizens: number[], tick = 100, text = `${kind} text`): CivEvent {
  return { id: nextId++, tick, kind, text, citizens, x: 1, y: 1 };
}

function view(citizens: CitizenSummary[], events: CivEvent[], settlements: Partial<Settlement>[] = [], tick = 1000): WorldView {
  return { citizens, events, settlements: settlements as Settlement[], names: {}, tick };
}

describe("scoreCitizens", () => {
  it("finds an orphan whose parents both died", () => {
    const events = [event("Birth", [10, 1, 2]), event("Death", [1]), event("Death", [2])];
    const result = scoreCitizens(view([citizen(10, 8)], events));
    expect(result[0]).toMatchObject({ id: 10, arc: "orphan" });
    expect(result[0]?.why).toContain("lost");
  });

  it("does not call a child an orphan while a parent lives", () => {
    const events = [event("Birth", [10, 1, 2]), event("Death", [1])];
    const result = scoreCitizens(view([citizen(10, 8), citizen(2, 30)], events));
    expect(result.find((entry) => entry.id === 10)).toBeUndefined();
  });

  it("finds a prodigy from a discovery credit or a young scholar", () => {
    const events = [event("Discovery", [5], 100, "Ana discovered Pottery")];
    const result = scoreCitizens(view([citizen(5, 12), citizen(6, 14, { occupation: "Scholar" })], events));
    expect(result.find((entry) => entry.id === 5)).toMatchObject({ arc: "prodigy", why: "At 12: Ana discovered Pottery." });
    expect(result.find((entry) => entry.id === 6)?.arc).toBe("prodigy");
  });

  it("finds an exile and the last of a house", () => {
    const events = [event("Exiled", [7], 900, "Bo was exiled from Stonemere"), event("Birth", [8, 3]), event("Birth", [9, 3]), event("Death", [9])];
    const result = scoreCitizens(view([citizen(7, 30, { settlement: null }), citizen(8, 40)], events));
    expect(result.find((entry) => entry.id === 7)).toMatchObject({ arc: "exile", why: "Bo was exiled from Stonemere." });
    expect(result.find((entry) => entry.id === 8)).toMatchObject({ arc: "last" });
  });

  it("gives agents, new leaders and the failing weaker arcs", () => {
    const events = [event("LeaderChosen", [4], 900, "Ka now leads Thornmoor")];
    const settlements = [{ id: 1, leader: 4 }];
    const result = scoreCitizens(view([citizen(3, 30, { agent: true }), citizen(4, 40), citizen(11, 60, { health: 10 })], events, settlements));
    expect(result.find((entry) => entry.id === 3)?.arc).toBe("agent");
    expect(result.find((entry) => entry.id === 4)?.arc).toBe("leader");
    expect(result.find((entry) => entry.id === 11)?.arc).toBe("fading");
  });

  it("ignores ordinary lives", () => {
    expect(scoreCitizens(view([citizen(1, 30)], []))).toEqual([]);
  });
});

function candidate(id: number, score: number, arc: Candidate["arc"] = "orphan"): Candidate {
  return { id, name: `C${id}`, arc, score, why: "" };
}

describe("pickSpotlight", () => {
  it("picks three distinct lives preferring a mix of arcs", () => {
    const picks = pickSpotlight([candidate(1, 70), candidate(2, 69), candidate(3, 68), candidate(4, 60, "exile")], []);
    expect(picks.map((entry) => entry.id)).toEqual([1, 4, 2]);
  });

  it("keeps previous picks unless a newcomer wins by a clear margin", () => {
    const kept = pickSpotlight([candidate(1, 50), candidate(2, 50, "exile"), candidate(3, 50, "last"), candidate(4, 50 + KEEP_MARGIN - 1, "prodigy")], [1, 2, 3]);
    expect(kept.map((entry) => entry.id).sort()).toEqual([1, 2, 3]);
    const swapped = pickSpotlight([candidate(1, 50), candidate(2, 55, "exile"), candidate(3, 60, "last"), candidate(4, 50 + KEEP_MARGIN, "prodigy")], [1, 2, 3]);
    expect(swapped.map((entry) => entry.id).sort()).toEqual([2, 3, 4]);
  });

  it("drops a previous pick that is no longer a candidate", () => {
    const picks = pickSpotlight([candidate(2, 50), candidate(5, 40, "exile")], [1, 2]);
    expect(picks.map((entry) => entry.id)).toEqual([2, 5]);
  });
});

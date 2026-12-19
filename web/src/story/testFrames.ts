import { normalizeFrame } from "../sim/normalize";
import type { CitizenDetail, CitizenSummary, Frame } from "../sim/types";

export function testCitizen(id: number, overrides: Partial<CitizenSummary> = {}): CitizenSummary {
  return {
    id,
    x: 10 + (id % 7),
    y: 8 + (id % 5),
    occupation: "Gatherer",
    goal: "Gather",
    health: 90,
    hunger: 30 + (id % 50),
    energy: 60,
    age: 20 + (id % 30),
    settlement: id % 3 === 0 ? null : 1 + (id % 2),
    agent: false,
    name: `Person${id}`,
    ...overrides,
  };
}

export function testFrame(tick: number, citizens: CitizenSummary[]): Frame {
  return normalizeFrame({ tick, day: Math.floor(tick / 24), season: "Spring", year: Math.floor(tick / 720), weather: "Clear", citizens } as unknown as Frame);
}

export function testDetail(id: number, lineage: number[]): CitizenDetail {
  return { id, name: `Person${id}`, sex: id % 2 === 0 ? "Female" : "Male", lineage } as unknown as CitizenDetail;
}

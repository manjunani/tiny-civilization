import { describe, expect, test } from "vitest";
import type { CitizenSummary, Settlement, TerrainView } from "../sim/types";
import { localWeather, nearWater, sensesFor } from "./senses";

function citizen(id: number, x: number, y: number, patch: Partial<CitizenSummary> = {}): CitizenSummary {
  return { id, x, y, occupation: "Farmer", goal: "Wander", health: 100, hunger: 0, energy: 100, age: 30, settlement: 1, agent: false, ...patch };
}

const settlement = { id: 1, name: "Larkbrook", x: 10, y: 10, food: 80 } as Settlement;

function terrain(water: [number, number][] = []): Pick<TerrainView, "width" | "height" | "tiles" | "map"> {
  const tiles = new Array(40 * 30).fill(2);
  for (const [x, y] of water) tiles[y * 40 + x] = 0;
  return { width: 40, height: 30, tiles, map: "Island" };
}

describe("senses", () => {
  test("smells a full or empty storehouse near home", () => {
    const me = { id: 9, x: 12, y: 11, settlement: 1 };
    expect(sensesFor({ me, citizens: [], settlements: [settlement], terrain: terrain(), weather: "Rain" })[0]).toBe("Smell: bread and smoke from the storehouse.");
    expect(sensesFor({ me, citizens: [], settlements: [{ ...settlement, food: 10 }], terrain: terrain(), weather: "Rain" })[0]).toContain("empty storehouse");
    expect(sensesFor({ me: { ...me, x: 30 }, citizens: [], settlements: [settlement], terrain: terrain(), weather: "Rain" }).some((line) => line.includes("storehouse"))).toBe(false);
  });

  test("notices water, sickness, crowds, building and children", () => {
    const me = { id: 9, x: 20, y: 20, settlement: null };
    const crowd = Array.from({ length: 8 }, (_, index) => citizen(index + 1, 20 + (index % 3), 21));
    crowd[0] = { ...crowd[0]!, sick: true };
    crowd[1] = { ...crowd[1]!, goal: { type: "Build" } };
    crowd[2] = { ...crowd[2]!, occupation: "Child" };
    const lines = sensesFor({ me, citizens: crowd, settlements: [], terrain: terrain([[23, 23]]), weather: "Storm" });
    expect(lines).toEqual([
      "Smell: wet earth and water close by.",
      "Smell: sickness, sweat and bitter herbs.",
      "Sound: a crowd, 8 voices within a stone's throw.",
      "Sound: hammering and the thud of stone.",
      "Sound: children laughing.",
      "Weather: a storm.",
    ]);
  });

  test("hears silence when nobody is near and never exceeds seven lines", () => {
    const lines = sensesFor({ me: { id: 9, x: 5, y: 5, settlement: null }, citizens: [citizen(1, 30, 25)], settlements: [], terrain: terrain(), weather: "Clear", cold: true });
    expect(lines).toEqual(["Sound: silence; nobody within eight paces.", "Weather: clear skies, and the air bites."]);
  });

  test("reads water across the date line on Earth only", () => {
    const earth = { ...terrain([[39, 5]]), map: "Earth" as const };
    expect(nearWater(earth, 1, 5)).toBe(true);
    expect(nearWater(terrain([[39, 5]]), 1, 5)).toBe(false);
  });

  test("uses the weather cell under the citizen", () => {
    const cells = Array.from({ length: 24 }, (_, index) => (index === 8 ? "Snow" : "Clear"));
    expect(localWeather({ weather: "Rain", weatherCells: cells, terrain: terrain(), me: { id: 1, x: 1, y: 12, settlement: null } })).toBe("Snow");
    expect(localWeather({ weather: "Rain", weatherCells: [], terrain: terrain(), me: { id: 1, x: 1, y: 12, settlement: null } })).toBe("Rain");
  });
});

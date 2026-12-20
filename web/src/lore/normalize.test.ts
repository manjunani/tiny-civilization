import { describe, expect, it } from "vitest";
import { normalizeFrame } from "../sim/normalize";
import type { Frame } from "../sim/types";
import { citizenBonds, COLD_LIST_CAPS, normalizeCulture } from "./normalize";

function raw(extra: Record<string, unknown>): Frame {
  return { tick: 10, settlements: [], ...extra } as unknown as Frame;
}

describe("round 2 frame lists", () => {
  it("reads every new list and treats a missing one as empty", () => {
    const frame = normalizeFrame(
      raw({
        wonders: [
          { id: 1, kind: "StoneCircle", name: "Stone Circle of Miia", settlement: 2, builder: 2, x: 5, y: 6, phase: "Rising", progress: 48, patron: 9, started_year: 3, completed_year: null, ruined_year: null },
        ],
        houses: [{ id: 4, name: "House Miia", founder: 9, head: 11, settlement: 2, members: 5, founded_year: 2, grudges: [7] }],
        rivalries: [{ a: 3, b: 8, score: -72, since_year: 4, cause: "the same patch of land" }],
        prophecies: [{ id: 2, settlement: 2, prophet: 3, prophet_name: "Ror", text: "A stranger will teach us", made_year: 5, deadline_year: 9, status: "Kept" }],
        graves: [{ citizen: 20, name: "Ela", x: 9, y: 9, died_year: 6 }],
        stones: [{ citizen: 20, name: "Ela", epithet: "founder of House Ela", x: 9, y: 9, settlement: 2, died_year: 6, agent: false }],
      }),
    );
    expect(frame.wonders?.[0]).toMatchObject({ kind: "StoneCircle", phase: "Rising", progress: 48, patron: 9, completed_year: null });
    expect(frame.houses?.[0]?.grudges).toEqual([7]);
    expect(frame.rivalries?.[0]).toEqual({ a: 3, b: 8, score: -72, since_year: 4, cause: "the same patch of land" });
    expect(frame.prophecies?.[0]?.status).toBe("Kept");
    expect(frame.graves).toHaveLength(1);
    expect(frame.stones?.[0]?.epithet).toBe("founder of House Ela");
    expect(frame.ruins).toEqual([]);
  });

  it("drops broken entries, unknown kinds and fixes impossible values", () => {
    const frame = normalizeFrame(
      raw({
        wonders: [
          { id: 1, kind: "Pyramid", x: 1, y: 1 },
          { id: 2, kind: "Library", x: 1, y: 1, phase: "Glowing", progress: 500, ruined_year: 12 },
          "junk",
        ],
        rivalries: [{ a: 3, b: 3 }, { a: 1 }, { a: 1, b: 2, score: "high" }],
        prophecies: [{ id: 1, text: "   " }, { id: 2, text: "Rain", status: "Maybe" }],
        ruins: [{ id: 1, name: "Ashford", x: 3, y: 4, wonders: ["Library of Ka", 5], discovered: "yes" }],
      }),
    );
    expect(frame.wonders).toHaveLength(1);
    expect(frame.wonders?.[0]).toMatchObject({ kind: "Library", phase: "Ruin", progress: 100, settlement: null });
    expect(frame.rivalries).toEqual([{ a: 1, b: 2, score: 0, since_year: 0, cause: "" }]);
    expect(frame.prophecies?.map((entry) => entry.status)).toEqual(["Open"]);
    expect(frame.ruins?.[0]).toMatchObject({ wonders: ["Library of Ka"], discovered: false });
  });

  it("caps each list", () => {
    const graves = Array.from({ length: 500 }, (_, index) => ({ citizen: index, name: "A", x: 1, y: 1, died_year: 1 }));
    expect(normalizeFrame(raw({ graves })).graves).toHaveLength(COLD_LIST_CAPS.graves);
  });
});

describe("round 2 settlement and citizen fields", () => {
  it("fills faith, years, translators, exonyms, guilds and culture", () => {
    const frame = normalizeFrame(
      raw({
        settlements: [
          {
            id: 1,
            name: "Stonemere",
            population: 12,
            faith: 90,
            founded_year: 3,
            peak_population: 30,
            translators: 1,
            exonyms: [{ id: 2, name: "Tornmur" }, { id: "x", name: "?" }],
            guilds: [{ name: "Farmers' Guild of Stonemere", craft: "Farmer", master: 4, norm: "TeachTheYoung", norm_text: "teach the young", members: 6, founded_year: 5 }, { name: "Odd", craft: "Wizard" }],
            culture: { motto: "Stars endure", festival_season: "Autumn", taboo: "Wood", food_taboo: "Fish", food_taboo_since_year: 3, dialect: ["th becomes t"], lines: ["Motto: \"Stars endure\".", ""] },
          },
          { id: 2, name: "Thornmoor", population: 4 },
        ],
      }),
    );
    const [stonemere, thornmoor] = frame.settlements;
    expect(stonemere).toMatchObject({ faith: 50, founded_year: 3, peak_population: 30, translators: 1, exonyms: [{ id: 2, name: "Tornmur" }] });
    expect(stonemere?.guilds).toHaveLength(1);
    expect(stonemere?.culture).toMatchObject({ food_taboo: "Fish", food_taboo_since_year: 3, dialect: ["th becomes t"], lines: ['Motto: "Stars endure".'] });
    expect(thornmoor).toMatchObject({ faith: 0, translators: 0, exonyms: [], guilds: [], culture: null, peak_population: 4 });
  });

  it("reads an older culture without the new fields", () => {
    expect(normalizeCulture({ motto: "Hold fast", festival_season: "Spring", taboo: "Stone" })).toEqual({
      motto: "Hold fast",
      festival_season: "Spring",
      taboo: "Stone",
      food_taboo: null,
      food_taboo_since_year: null,
      dialect: [],
      lines: [],
    });
  });

  it("reads house, master, apprentices and rivals from the inspector", () => {
    expect(citizenBonds({ id: 1, house: 4, house_name: "House Miia", master: 7, apprentices: [8, "9", 10], rivals: [3] })).toEqual({
      house: 4,
      houseName: "House Miia",
      master: 7,
      apprentices: [8, 10],
      rivals: [3],
    });
    expect(citizenBonds(null)).toEqual({ house: null, houseName: null, master: null, apprentices: [], rivals: [] });
  });
});

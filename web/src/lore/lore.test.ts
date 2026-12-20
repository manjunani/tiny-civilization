import { describe, expect, it } from "vitest";
import type { CitizenSummary, House, Prophecy, Rivalry, Settlement } from "../sim/types";
import { CREST_COLORS, CREST_GLYPHS, houseCrest } from "./crest";
import { exonymLine, exonymsFor, guildMarker, nameIn, settlementLabelText } from "./exonyms";
import { foodTabooLine, houseView, prophecyBoard, wonderStatus, wondersOf } from "./queries";
import { MAX_RIVALRY_LINES, rivalryStrength, selectRivalryLines } from "./rivalryLines";
import { builtFraction, RUIN_HEIGHT, ringPoints, wonderShape, WONDER_SIZES } from "./wonderShape";

describe("wonder phase rendering", () => {
  it("keeps the built height inside each phase's band", () => {
    expect(builtFraction("Foundations", 0)).toBeCloseTo(0.06);
    expect(builtFraction("Foundations", 20)).toBeCloseTo(0.2);
    expect(builtFraction("Foundations", 90)).toBeCloseTo(1 / 3);
    expect(builtFraction("Rising", 10)).toBeCloseTo(1 / 3);
    expect(builtFraction("Rising", 50)).toBeCloseTo(0.5);
    expect(builtFraction("Crowning", 100)).toBeCloseTo(0.97);
    expect(builtFraction("Complete", 3)).toBe(1);
    expect(builtFraction("Ruin", 100)).toBe(RUIN_HEIGHT);
  });

  it("grows a lighthouse tall and a stone circle stone by stone", () => {
    const rising = wonderShape("Lighthouse", "Rising", 50, 8);
    const done = wonderShape("Lighthouse", "Complete", 100, 8);
    expect(rising.height).toBeCloseTo(WONDER_SIZES.Lighthouse.height * 8 * 0.5);
    expect(done.height).toBeCloseTo(done.fullHeight);
    expect(rising.scaffold).toBe(true);
    expect(done.scaffold).toBe(false);
    expect(done.glow).toBe(true);
    expect(wonderShape("StoneCircle", "Foundations", 10, 8).stones).toBe(1);
    expect(wonderShape("StoneCircle", "Complete", 100, 8).stones).toBe(9);
    const ruin = wonderShape("StoneCircle", "Ruin", 100, 8);
    expect(ruin.ruined).toBe(true);
    expect(ruin.stones).toBeLessThan(9);
    expect(wonderShape("Library", "Ruin", 100, 8).glow).toBe(false);
  });

  it("spreads standing stones around an ellipse", () => {
    const points = ringPoints(4, 10, 0, 0);
    expect(points).toHaveLength(4);
    expect(points[0]?.x).toBeCloseTo(0);
    expect(points[0]?.y).toBeCloseTo(-5.5);
    expect(points[1]?.x).toBeCloseTo(10);
  });
});

describe("rivalry lines", () => {
  const rivalries: Rivalry[] = [
    { a: 1, b: 2, score: -40, since_year: 1, cause: "" },
    { a: 3, b: 4, score: -90, since_year: 1, cause: "" },
    { a: 5, b: 6, score: -70, since_year: 1, cause: "" },
    { a: 2, b: 1, score: -40, since_year: 1, cause: "" },
  ];
  const at = (id: number) => (id === 6 ? null : { x: id * 10, y: 0 });

  it("draws only at near zoom and only between rivals in sight", () => {
    expect(selectRivalryLines(rivalries, at, { near: false, selectedId: null, wrapWidth: 0 })).toEqual([]);
    const lines = selectRivalryLines(rivalries, at, { near: true, selectedId: null, wrapWidth: 0 });
    expect(lines.map((line) => `${line.a}-${line.b}`)).toEqual(["3-4", "1-2"]);
  });

  it("puts the selected citizen's rivalries first and respects the cap", () => {
    const lines = selectRivalryLines(rivalries, at, { near: true, selectedId: 2, wrapWidth: 0, max: 1 });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.focus).toBe(true);
    expect(lines[0]?.a).toBe(1);
    expect(MAX_RIVALRY_LINES).toBeGreaterThan(1);
  });

  it("crosses the date line the short way", () => {
    const lines = selectRivalryLines([{ a: 1, b: 2, score: -50, since_year: 0, cause: "" }], (id) => (id === 1 ? { x: 5, y: 0 } : { x: 95, y: 0 }), { near: true, selectedId: null, wrapWidth: 100 });
    expect(lines[0]?.to.x).toBe(-5);
  });

  it("scales strength with the feud", () => {
    expect(rivalryStrength(-100)).toBe(1);
    expect(rivalryStrength(-10)).toBe(0.3);
  });
});

describe("dialect-aware labels", () => {
  const settlements = [
    { id: 1, name: "Thornmoor", population: 20, exonyms: [{ id: 2, name: "Stunmere" }] },
    { id: 2, name: "Stonemere", population: 12, exonyms: [{ id: 1, name: "Tornmur" }], guilds: [] },
    { id: 3, name: "Ashford", population: 9, exonyms: [{ id: 1, name: "Tornmur" }, { id: 2, name: "Stonemere" }] },
    { id: 4, name: "Larkbrook", population: 5, exonyms: [{ id: 1, name: "Thonmur" }] },
  ] as unknown as Settlement[];

  it("groups the names others use and skips their own name", () => {
    expect(exonymsFor(settlements[0] as Settlement, settlements)).toEqual([
      { name: "Tornmur", speakers: ["Stonemere", "Ashford"] },
      { name: "Thonmur", speakers: ["Larkbrook"] },
    ]);
    expect(exonymsFor(settlements[1] as Settlement, settlements)).toEqual([{ name: "Stunmere", speakers: ["Thornmoor"] }]);
  });

  it("shows the own name normally and the exonyms on hover", () => {
    const own = settlements[0] as Settlement;
    expect(settlementLabelText(own, settlements, false)).toBe("Thornmoor · 20");
    expect(settlementLabelText(own, settlements, true)).toBe("Thornmoor · 20\nCalled “Tornmur” in Stonemere and Ashford, “Thonmur” in Larkbrook");
    expect(settlementLabelText(settlements[2] as Settlement, settlements, true)).toBe("Ashford · 9");
    expect(exonymLine([{ name: "A", speakers: ["x"] }, { name: "B", speakers: ["y"] }], 1)).toBe("Called “A” in x (+1)");
  });

  it("names a place in a speaker's tongue", () => {
    expect(nameIn(settlements[0] as Settlement, settlements[1] as Settlement)).toBe("Tornmur");
    expect(nameIn(settlements[0] as Settlement, null)).toBe("Thornmoor");
    expect(nameIn(settlements[1] as Settlement, settlements[3] as Settlement)).toBe("Stonemere");
  });

  it("marks guilds on the label", () => {
    expect(guildMarker([])).toBe("");
    expect(guildMarker([{}])).toBe(" ⚒");
    expect(guildMarker([{}, {}])).toBe(" ⚒2");
  });
});

describe("house crests and lore queries", () => {
  it("gives every house a stable crest", () => {
    const crest = houseCrest(7);
    expect(houseCrest(7)).toEqual(crest);
    expect(CREST_GLYPHS).toContain(crest.glyph);
    expect(CREST_COLORS).toContain(crest.color);
    expect(crest.css).toMatch(/^#[0-9a-f]{6}$/);
    const distinct = new Set(Array.from({ length: 12 }, (_, id) => `${houseCrest(id).glyph}${houseCrest(id).color}`));
    expect(distinct.size).toBeGreaterThan(6);
  });

  it("finds a house's head, heirs and feuds", () => {
    const citizen = (id: number, age: number, house: number, occupation: CitizenSummary["occupation"] = "Farmer") => ({ id, age, house, occupation }) as CitizenSummary;
    const houses: House[] = [
      { id: 1, name: "House Ela", founder: 1, head: 2, settlement: 1, members: 4, founded_year: 2, grudges: [2, 9] },
      { id: 2, name: "House Bo", founder: 5, head: 5, settlement: 1, members: 2, founded_year: 3, grudges: [] },
    ];
    const view = houseView(houses[0] as House, [citizen(2, 60, 1), citizen(3, 40, 1), citizen(4, 5, 1, "Child"), citizen(5, 50, 2), citizen(6, 30, 1)], houses);
    expect(view.head?.id).toBe(2);
    expect(view.heirs.map((entry) => entry.id)).toEqual([3, 6]);
    expect(view.members).toHaveLength(4);
    expect(view.feuds.map((house) => house.name)).toEqual(["House Bo"]);
  });

  it("sorts the prophecy board into made, kept and broken", () => {
    const prophecy = (id: number, status: Prophecy["status"], settlement: number, deadline = 9): Prophecy => ({ id, settlement, prophet: 1, prophet_name: "Ror", text: "t", made_year: id, deadline_year: deadline, status });
    const board = prophecyBoard([prophecy(1, "Kept", 1), prophecy(2, "Open", 1, 12), prophecy(3, "Open", 1, 8), prophecy(4, "Broken", 2), prophecy(5, "Kept", 1)]);
    expect(board.open.map((entry) => entry.id)).toEqual([3, 2]);
    expect(board.kept.map((entry) => entry.id)).toEqual([5, 1]);
    expect(board.broken).toHaveLength(1);
    expect(prophecyBoard([prophecy(4, "Broken", 2)], 1).broken).toHaveLength(0);
  });

  it("words taboos and wonders", () => {
    expect(foodTabooLine({ motto: "", festival_season: "", taboo: "", food_taboo: "Fish", food_taboo_since_year: 3 })).toBe("Fish has been taboo here since Year 3");
    expect(foodTabooLine({ motto: "", festival_season: "", taboo: "Wood" })).toBeNull();
    const wonder = { id: 1, kind: "Library" as const, name: "Library of Ka", settlement: null, builder: 4, x: 1, y: 1, phase: "Ruin" as const, progress: 100, patron: null, started_year: 1, completed_year: 4, ruined_year: 9 };
    expect(wondersOf([wonder], 4)).toHaveLength(1);
    expect(wonderStatus(wonder)).toBe("In ruins since Year 9");
    expect(wonderStatus({ ...wonder, phase: "Rising", progress: 47.6 })).toBe("Walls rising, 48% built");
  });
});

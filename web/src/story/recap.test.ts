import { describe, expect, it } from "vitest";
import { joinNames, plural } from "../ui/plural";
import { buildRecap, serverRecapLines } from "./recap";

const world = {
  tick: 5300,
  era: "Agrarian",
  population: 60,
  rung: 2,
  settlements: [
    { name: "Stonemere", population: 18 },
    { name: "Thornmoor", population: 42 },
  ],
};

describe("recap builder", () => {
  it("writes three lines from the world and its chronicle", () => {
    const recap = buildRecap(world, [
      { tick: 40, era: "Stone", title: "Founding", text: "Thornmoor is founded." },
      { tick: 2300, era: "Stone", title: "SettlementFounded", text: "Stonemere splits off from Thornmoor." },
      { tick: 4100, era: "Agrarian", title: "Literacy", text: "Literacy reached." },
    ]);
    expect(recap.title).toBe("Previously on Thornmoor");
    expect(recap.lines).toEqual([
      "Year 8. Agrarian era. 60 people in Thornmoor and Stonemere.",
      "Year 4: Stonemere splits off from Thornmoor. Year 6: Literacy reached.",
      "Escape Ladder: rung 2 of 6 (Surplus); next is Power.",
    ]);
  });

  it("copes with an empty young world", () => {
    const recap = buildRecap({ tick: 10, era: "Stone", population: 1, rung: 0, settlements: [] }, []);
    expect(recap.title).toBe("Previously in this world");
    expect(recap.lines).toEqual(["Year 1. Stone era. 1 person with no settlement yet.", "Escape Ladder: no rung yet; next is Literacy."]);
  });

  it("prefers the server's recap when it sends one", () => {
    expect(buildRecap(world, [], ["One.", "Two.", "Three.", "Four."]).lines).toEqual(["One.", "Two.", "Three."]);
  });

  it("keeps the chronicle for the slideshow even when the server writes the lines", () => {
    const chronicle = [{ tick: 40, era: "Stone", title: "Founding", text: "Thornmoor is founded." }];
    expect(buildRecap(world, chronicle, ["One."]).chronicle).toEqual(chronicle);
  });

  it("reads several server recap shapes", () => {
    expect(serverRecapLines(["a", "", 3, "b"])).toEqual(["a", "b"]);
    expect(serverRecapLines({ lines: ["x"] })).toEqual(["x"]);
    expect(serverRecapLines({ recap: ["y"] })).toEqual(["y"]);
    expect(serverRecapLines({ text: "p\nq" })).toEqual(["p", "q"]);
    expect(serverRecapLines({ nothing: true })).toBeNull();
    expect(serverRecapLines(null)).toBeNull();
  });

  it("pluralises and joins", () => {
    expect(plural(1, "settlement")).toBe("1 settlement");
    expect(plural(2, "settlement")).toBe("2 settlements");
    expect(plural(0, "person", "people")).toBe("0 people");
    expect(joinNames(["A", "B", "C"])).toBe("A, B and C");
  });
});

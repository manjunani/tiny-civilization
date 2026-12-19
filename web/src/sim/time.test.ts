import { describe, expect, it } from "vitest";
import { dateInWords, dayNightVisible, localSeason, nightAlpha, speedForKey, speedName, NAMED_SPEEDS } from "./time";

describe("dateInWords", () => {
  it("writes the season and year", () => {
    expect(dateInWords("Spring", 4)).toBe("Spring, Year 4");
  });

  it("falls back to spring of year 1", () => {
    expect(dateInWords(undefined, undefined)).toBe("Spring, Year 1");
    expect(dateInWords("Winter", 0)).toBe("Winter, Year 1");
  });
});

describe("named speeds", () => {
  it("maps names to tick rates", () => {
    expect(NAMED_SPEEDS.map((entry) => [entry.name, entry.speed])).toEqual([
      ["Live", 1],
      ["Days", 16],
      ["Years", 64],
      ["Ages", 256],
    ]);
    expect(speedName(64)).toBe("Years");
    expect(speedName(4)).toBe("4x");
  });

  it("maps keys 1 to 4 and nothing else", () => {
    expect(speedForKey("1")).toBe(1);
    expect(speedForKey("4")).toBe(256);
    expect(speedForKey("5")).toBeNull();
    expect(speedForKey("0")).toBeNull();
    expect(speedForKey("a")).toBeNull();
  });
});

describe("day and night", () => {
  it("is dark at midnight and clear at noon", () => {
    expect(nightAlpha(0)).toBeGreaterThan(0);
    expect(nightAlpha(12)).toBe(0);
    expect(nightAlpha(24 * 5 + 12)).toBe(0);
  });

  it("shows only at 4x or slower", () => {
    expect(dayNightVisible(1)).toBe(true);
    expect(dayNightVisible(4)).toBe(true);
    expect(dayNightVisible(16)).toBe(false);
  });
});

describe("localSeason", () => {
  it("keeps the calendar season in the north", () => {
    expect(localSeason("Winter", 45)).toBe("Winter");
  });

  it("flips by two seasons in the south", () => {
    expect(localSeason("Winter", -35)).toBe("Summer");
  });

  it("uses wet and dry in the tropics", () => {
    expect(["Wet", "Dry"]).toContain(localSeason("Summer", 5));
    expect(localSeason("Summer", 5)).not.toBe(localSeason("Summer", -5));
  });

  it("turns spring and autumn into winter near the poles", () => {
    expect(localSeason("Spring", 70)).toBe("Winter");
  });

  it("passes the season through without a latitude", () => {
    expect(localSeason("Autumn", null)).toBe("Autumn");
  });
});

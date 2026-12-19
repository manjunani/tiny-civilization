import { describe, expect, it } from "vitest";
import { localSeason } from "../sim/time";
import {
  coldness,
  daysPerYear,
  dryness,
  maskStep,
  originYearPhase,
  seasonAtPhase,
  seasonMask,
  snowLine,
  viewLatitude,
  winterWeight,
  yearPhase,
} from "./seasons";

const NORTH_SUMMER = 0.375;
const NORTH_WINTER = 0.875;
const SPRING = 0.125;

describe("year phase", () => {
  it("follows the season and the tick inside it", () => {
    expect(yearPhase("Spring", 0, 720)).toBeCloseTo(0);
    expect(yearPhase("Summer", 180 + 90, 720)).toBeCloseTo(0.375);
    expect(yearPhase("Winter", 719, 720)).toBeGreaterThan(0.99);
  });

  it("trusts the reported season when the tick disagrees", () => {
    expect(yearPhase("Autumn", 0, 720)).toBeCloseTo(0.625);
    expect(yearPhase("Nonsense", 0, 0)).toBeCloseTo(0.125);
  });

  it("maps Origin ticks to four seasons of 600 ticks", () => {
    expect(seasonAtPhase(originYearPhase(0, 600))).toBe("Spring");
    expect(seasonAtPhase(originYearPhase(650, 600))).toBe("Summer");
    expect(seasonAtPhase(originYearPhase(2399, 600))).toBe("Winter");
    expect(seasonAtPhase(originYearPhase(2400, 600))).toBe("Spring");
  });

  it("updates once a day", () => {
    expect(daysPerYear(720)).toBe(30);
    expect(maskStep(0.5, 30)).toBe(15);
    expect(maskStep(1.01, 30)).toBe(0);
  });
});

describe("latitude season mask", () => {
  it("is cold in the north while the south has summer", () => {
    expect(coldness(NORTH_WINTER, 50)).toBeCloseTo(1);
    expect(coldness(NORTH_WINTER, -50)).toBeCloseTo(0);
    expect(coldness(NORTH_SUMMER, 50)).toBeCloseTo(0);
  });

  it("moves the snow line toward the equator in winter", () => {
    expect(snowLine(NORTH_WINTER, 50)).toBeLessThan(snowLine(SPRING, 50));
    expect(snowLine(SPRING, 50)).toBeLessThan(snowLine(NORTH_SUMMER, 50));
    expect(winterWeight(45, NORTH_WINTER)).toBe(1);
    expect(winterWeight(45, NORTH_SUMMER)).toBe(0);
    expect(winterWeight(-45, NORTH_WINTER)).toBe(0);
    expect(winterWeight(-45, NORTH_SUMMER)).toBe(1);
  });

  it("keeps a polar cap but clears the high north in summer", () => {
    expect(winterWeight(85, NORTH_SUMMER)).toBe(1);
    expect(winterWeight(62, NORTH_SUMMER)).toBe(0);
  });

  it("yellows the tropics in their dry season only", () => {
    expect(dryness(0, 12)).toBeGreaterThan(0.9);
    expect(dryness(0.5, 12)).toBeLessThan(0.05);
    expect(winterWeight(12, 0)).toBeGreaterThan(0.8);
    expect(winterWeight(12, 0.5)).toBeLessThan(0.05);
    expect(winterWeight(0, 0)).toBe(0);
  });

  it("blends softly with no hard band at the tropic", () => {
    const rows = 96;
    const latitude = (row: number) => 67.5 - (row + 0.5) * 1.40625;
    for (const phase of [0, 0.125, 0.375, 0.625, 0.875]) {
      const mask = seasonMask(rows, latitude, phase);
      expect(mask).toHaveLength(rows);
      for (let row = 1; row < rows; row += 1) {
        expect(Math.abs((mask[row] ?? 0) - (mask[row - 1] ?? 0))).toBeLessThanOrEqual(60);
      }
    }
  });

  it("agrees with the local season names", () => {
    expect(localSeason("Winter", 45)).toBe("Winter");
    expect(winterWeight(45, NORTH_WINTER)).toBeGreaterThan(winterWeight(45, NORTH_SUMMER));
    expect(localSeason("Winter", 12)).toBe("Dry");
    expect(winterWeight(12, NORTH_WINTER)).toBeGreaterThan(0.5);
  });

  it("uses a temperate latitude on a map without one", () => {
    expect(winterWeight(null, NORTH_WINTER)).toBe(1);
    expect(winterWeight(null, NORTH_SUMMER)).toBe(0);
  });
});

describe("season where the camera looks", () => {
  const terrain = { map: "Earth" as const, lat_top: 67.5, deg_per_tile: 1.40625, height: 96 };

  it("reads the latitude at the view centre", () => {
    const latitude = viewLatitude({ y: 0, zoom: 1 }, 768, terrain);
    expect(latitude).toBeCloseTo(67.5 - 48.5 * 1.40625);
    expect(viewLatitude({ y: 0, zoom: 1 }, 768, null)).toBeNull();
    expect(viewLatitude({ y: 0, zoom: 1 }, 768, { ...terrain, map: "Island" })).toBeNull();
  });
});

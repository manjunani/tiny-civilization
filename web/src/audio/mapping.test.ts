import { describe, expect, it } from "vitest";
import { ambienceFor, biomeAt, createCueLimiter, cueAllowedAtSpeed, cueForEvent } from "./mapping";

describe("cueForEvent", () => {
  it("maps known kinds", () => {
    expect(cueForEvent("Birth")).toBe("chime");
    expect(cueForEvent("Discovery")).toBe("chime");
    expect(cueForEvent("Death")).toBe("drum");
    expect(cueForEvent("RungReached")).toBe("drum");
    expect(cueForEvent("RungLost")).toBe("drum");
    expect(cueForEvent("Escape")).toBe("drum");
    expect(cueForEvent("EraReached")).toBe("deepChime");
  });

  it("maps unknown kinds by name pattern", () => {
    expect(cueForEvent("WonderBuilt")).toBe("chime");
    expect(cueForEvent("TabooFamine")).toBe("drum");
    expect(cueForEvent("WarDeclared")).toBe("drum");
    expect(cueForEvent("Season")).toBeNull();
    expect(cueForEvent("WeatherChange")).toBeNull();
  });
});

describe("ambienceFor", () => {
  it("has more birds in a spring forest than a winter tundra", () => {
    const forest = ambienceFor({ biome: "Forest", season: "Spring", weather: "Clear", night: false });
    const tundra = ambienceFor({ biome: "Tundra", season: "Winter", weather: "Clear", night: false });
    expect(forest.birdsPerMinute).toBeGreaterThan(tundra.birdsPerMinute * 10);
    expect(tundra.windGain).toBeGreaterThan(forest.windGain);
  });

  it("quiets birds at night and in storms, adds rain", () => {
    const day = ambienceFor({ biome: "Grass", season: "Summer", weather: "Clear", night: false });
    const night = ambienceFor({ biome: "Grass", season: "Summer", weather: "Clear", night: true });
    const storm = ambienceFor({ biome: "Grass", season: "Summer", weather: "Storm", night: false });
    expect(night.birdsPerMinute).toBeLessThan(day.birdsPerMinute);
    expect(storm.birdsPerMinute).toBe(0);
    expect(storm.rainGain).toBeGreaterThan(0);
    expect(storm.windGain).toBeGreaterThan(day.windGain);
  });

  it("gives water waves and handles a missing biome", () => {
    expect(ambienceFor({ biome: "Water", season: null, weather: null, night: false }).wavesGain).toBeGreaterThan(0);
    const unknown = ambienceFor({ biome: null, season: null, weather: null, night: false });
    expect(unknown.windGain).toBeGreaterThan(0);
  });
});

describe("biomeAt", () => {
  const terrain = { width: 4, height: 2, tiles: [0, 1, 2, 3, 4, 5, 6, 7], map: "Earth" };

  it("reads the tile under the camera centre", () => {
    expect(biomeAt(terrain, { x: 0, y: 0, zoom: 1 }, { width: 40, height: 8 }, 8)).toBe("Grass");
    expect(biomeAt(terrain, { x: 0, y: -8, zoom: 1 }, { width: 8, height: 8 }, 8)).toBe("Hills");
  });

  it("wraps horizontally on Earth and refuses outside an island", () => {
    expect(biomeAt(terrain, { x: 20, y: -8, zoom: 1 }, { width: 8, height: 8 }, 8)).toBe("Farm");
    expect(biomeAt({ ...terrain, map: "Island" }, { x: 32, y: 0, zoom: 1 }, { width: 8, height: 8 }, 8)).toBeNull();
    expect(biomeAt(terrain, { x: 0, y: 100, zoom: 1 }, { width: 8, height: 8 }, 8)).toBeNull();
    expect(biomeAt(null, { x: 0, y: 0, zoom: 1 }, { width: 8, height: 8 }, 8)).toBeNull();
  });
});

describe("cue limits", () => {
  it("allows at most the rate per second", () => {
    const limiter = createCueLimiter(3);
    expect([0, 10, 20, 30].map((now) => limiter.allow(now))).toEqual([true, true, true, false]);
    expect(limiter.allow(1001)).toBe(true);
  });

  it("drops births at fast speeds but keeps deaths", () => {
    expect(cueAllowedAtSpeed("Birth", "chime", 64)).toBe(false);
    expect(cueAllowedAtSpeed("Birth", "chime", 16)).toBe(true);
    expect(cueAllowedAtSpeed("Death", "drum", 256)).toBe(true);
    expect(cueAllowedAtSpeed("Discovery", "chime", 256)).toBe(true);
  });
});

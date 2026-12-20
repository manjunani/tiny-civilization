import { describe, expect, it } from "vitest";
import { dateInWords, dayNightShown, dayNightVisible, DAWN_COLOR, DUSK_COLOR, localSeason, nextTickRate, NIGHT_COLOR, nightAlpha, skyTint, speedForKey, speedName, NAMED_SPEEDS } from "./time";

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

describe("sky tint", () => {
  it("is dark blue at night and clear by day", () => {
    expect(skyTint(2)).toEqual({ color: NIGHT_COLOR, alpha: 0.42 });
    expect(skyTint(12).alpha).toBe(0);
  });

  it("warms at dawn and dusk", () => {
    expect(skyTint(6).color).toBe(DAWN_COLOR);
    expect(skyTint(19).color).toBe(DUSK_COLOR);
    expect(skyTint(5).alpha).toBeGreaterThan(skyTint(6).alpha);
    expect(skyTint(24 * 3 + 20).color).toBe(skyTint(20).color);
  });
});

describe("observed tick rate", () => {
  it("measures ticks per second and smooths", () => {
    let sample = nextTickRate(null, 100, 0);
    expect(sample.rate).toBeNull();
    sample = nextTickRate(sample, 102, 1000);
    expect(sample.rate).toBe(2);
    sample = nextTickRate(sample, 112, 2000);
    expect(sample.rate).toBeCloseTo(2 + (10 - 2) * 0.3);
  });

  it("ignores repeats and quick bursts, restarts on a rewind", () => {
    const first = nextTickRate(nextTickRate(null, 10, 0), 12, 1000);
    expect(nextTickRate(first, 12, 2000)).toBe(first);
    expect(nextTickRate(first, 13, 1100)).toBe(first);
    expect(nextTickRate(first, 0, 3000).tick).toBe(0);
  });

  it("shows day and night in live mode only when slow", () => {
    expect(dayNightShown("local", 1, null)).toBe(true);
    expect(dayNightShown("local", 64, 1)).toBe(false);
    expect(dayNightShown("live", 64, 1)).toBe(true);
    expect(dayNightShown("live", 1, 20)).toBe(false);
    expect(dayNightShown("live", 1, null)).toBe(false);
  });
});

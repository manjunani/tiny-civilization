import { describe, expect, it } from "vitest";
import type { Kardashev } from "./contract";
import { fixtureCosmos } from "./fixtures";
import { barModel, canEnterEons, formatK, formatPower, gateText, sourceShares, superscript } from "./kardashev";
import { normalizeKardashev } from "./normalize";

const base: Kardashev = {
  milli: 612,
  tier: 0,
  millidex: 12120,
  climber: "Humans",
  capped_by: null,
  sources: [],
  next_gate: { name: "Singularity", progress_milli: 333 },
};

describe("Kardashev bar formatting", () => {
  it("truncates K to two decimals so 0.999 never reads as 1.00", () => {
    expect(formatK(730)).toBe("0.73");
    expect(formatK(999)).toBe("0.99");
    expect(formatK(1000)).toBe("1.00");
    expect(formatK(4489)).toBe("4.48");
    expect(formatK(5)).toBe("0.00");
    expect(formatK(-15)).toBe("-0.02");
  });

  it("writes power in scientific notation with superscripts", () => {
    expect(superscript(13)).toBe("¹³");
    expect(formatPower(16000)).toBe("1.0 × 10¹⁶ W");
    expect(formatPower(13301)).toBe("2.0 × 10¹³ W");
    expect(formatPower(8999)).toBe("1.0 × 10⁹ W");
  });

  it("splits the power into shares that sum to one, largest first", () => {
    const shares = sourceShares([
      { kind: "Food", millidex: 9000 },
      { kind: "Generator", millidex: 10000 },
    ]);
    expect(shares.map((share) => share.kind)).toEqual(["Generator", "Food"]);
    expect(shares[0]?.share).toBeCloseTo(10 / 11);
    expect(shares.reduce((sum, share) => sum + share.share, 0)).toBeCloseTo(1);
    const many = sourceShares(fixtureCosmos(0).kardashev.sources, 3);
    expect(many).toHaveLength(3);
    expect(many[2]?.label).toBe("Other");
    expect(many.reduce((sum, share) => sum + share.share, 0)).toBeCloseTo(1);
  });

  it("draws Type 0 with era ticks and the Earth ceiling", () => {
    const model = barModel(base);
    expect(model.value).toBe("0.61");
    expect(model.label).toBe("Type 0");
    expect(model.fill).toBeCloseTo(0.612);
    expect(model.ticks.map((tick) => tick.label)).toEqual(["Stone", "Agrarian", "Bronze", "Classical", "Industrial", "Information"]);
    expect(model.ceiling).toBe(0.85);
  });

  it("drops the ceiling after the Singularity and fills within the current type", () => {
    const model = barModel({ ...base, milli: 2710, tier: 2, climber: "Concord" });
    expect(model.segmentStart).toBe(2);
    expect(model.fill).toBeCloseTo(0.71);
    expect(model.ticks).toEqual([]);
    expect(model.ceiling).toBeNull();
    expect(barModel({ ...base, milli: 4489, tier: 5, next_gate: null }).atTop).toBe(true);
  });

  it("names the next gate with its progress", () => {
    expect(gateText(base.next_gate)).toBe("A machine that improves itself (the Singularity) · 33%");
    expect(gateText(null)).toMatch(/No higher type/);
  });

  it("opens Eons at K 1.0, or always on preview data", () => {
    expect(canEnterEons(base, false)).toBe(false);
    expect(canEnterEons({ ...base, milli: 1000 }, false)).toBe(true);
    expect(canEnterEons(null, true)).toBe(true);
  });

  it("normalizes frame kardashev and rejects missing ones", () => {
    expect(normalizeKardashev(undefined)).toBeNull();
    const parsed = normalizeKardashev({ milli: 612.4, tier: 9, sources: [{ kind: "Nope", millidex: 1 }, { kind: "Food", millidex: 9 }], next_gate: { name: "Bogus" } });
    expect(parsed).toMatchObject({ milli: 612, tier: 5, climber: "Humans", next_gate: null });
    expect(parsed?.sources).toEqual([{ kind: "Food", millidex: 9 }]);
  });
});

describe("cosmos text helpers", () => {
  it("formats populations and last-heard ranges", async () => {
    const { formatPopulation, lastHeardText, starClassName } = await import("./format");
    expect(formatPopulation(18_500_000)).toBe("18.5M");
    expect(formatPopulation(7_100_000_000)).toBe("7.1B");
    expect(formatPopulation(9.1e16)).toBe("9.1 × 10¹⁶");
    expect(lastHeardText(255, 1000)).toBe("Never heard from");
    expect(lastHeardText(0, 1000)).toBe("Heard this turn");
    expect(lastHeardText(1, 1000)).toBe("Last heard 1.0 thousand years ago");
    expect(lastHeardText(3, 1000)).toBe("Last heard 4.0 thousand to 7.0 thousand years ago");
    expect(starClassName(4)).toBe("G-class star");
    expect(starClassName(7)).toBe("Stellar remnant");
  });
});

import { describe, expect, it } from "vitest";
import { bannerReaction, shouldRestore } from "./directorRules";

const base = { mode: "local" as const, playing: true, speed: 256, following: false, now: 60_000, lastManualMoveAt: 0 };

describe("director on a tier-1 banner", () => {
  it("slows Years and Ages to Days, not Live", () => {
    expect(bannerReaction(base).slowTo).toBe(16);
    expect(bannerReaction({ ...base, speed: 64 }).slowTo).toBe(16);
  });

  it("leaves Days and Live alone", () => {
    expect(bannerReaction({ ...base, speed: 16 }).slowTo).toBeNull();
    expect(bannerReaction({ ...base, speed: 1 }).slowTo).toBeNull();
  });

  it("does not slow a paused or live world", () => {
    expect(bannerReaction({ ...base, playing: false }).slowTo).toBeNull();
    expect(bannerReaction({ ...base, mode: "live" }).slowTo).toBeNull();
  });

  it("moves the camera only when not following and not right after a manual pan", () => {
    expect(bannerReaction(base).moveCamera).toBe(true);
    expect(bannerReaction({ ...base, following: true }).moveCamera).toBe(false);
    expect(bannerReaction({ ...base, lastManualMoveAt: 55_000 }).moveCamera).toBe(false);
    expect(bannerReaction({ ...base, lastManualMoveAt: 50_000 }).moveCamera).toBe(true);
  });
});

describe("director restore", () => {
  const slowed = { userTouched: false, mode: "local" as const, playing: true, speed: 16, slowedTo: 16, restoreTo: 256 };

  it("restores the earlier speed when the viewer left it alone", () => {
    expect(shouldRestore(slowed)).toBe(true);
  });

  it("never overrides a speed the viewer chose", () => {
    expect(shouldRestore({ ...slowed, userTouched: true })).toBe(false);
    expect(shouldRestore({ ...slowed, speed: 1 })).toBe(false);
  });

  it("does nothing when paused or with nothing to restore", () => {
    expect(shouldRestore({ ...slowed, playing: false })).toBe(false);
    expect(shouldRestore({ ...slowed, restoreTo: null })).toBe(false);
  });
});

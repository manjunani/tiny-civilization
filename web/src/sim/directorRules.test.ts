import { describe, expect, it } from "vitest";
import { bannerReaction, shouldRestore, slowMotionReaction, slowMotionTrigger } from "./directorRules";

const base = { mode: "local" as const, playing: true, speed: 256, following: false, now: 200_000, lastManualMoveAt: 0, kind: "EraReached" };

describe("director on a tier-1 banner", () => {
  it("slows Years and Ages to Days, not Live, for a rare moment", () => {
    expect(bannerReaction(base).slowTo).toBe(16);
    expect(bannerReaction({ ...base, speed: 64 }).slowTo).toBe(16);
    expect(bannerReaction({ ...base, kind: "RungReached" }).slowTo).toBe(16);
    expect(bannerReaction({ ...base, kind: "Singularity" }).slowTo).toBe(16);
  });

  it("keeps Years and Ages running for ordinary tier-1 banners", () => {
    expect(bannerReaction({ ...base, kind: "Battle" }).slowTo).toBeNull();
    expect(bannerReaction({ ...base, kind: "Omen" }).slowTo).toBeNull();
    expect(bannerReaction({ ...base, kind: undefined }).slowTo).toBeNull();
  });

  it("slows at most once a minute and never right after the viewer picked a speed", () => {
    expect(bannerReaction({ ...base, lastAutoSlowAt: 150_000 }).slowTo).toBeNull();
    expect(bannerReaction({ ...base, lastAutoSlowAt: 130_000 }).slowTo).toBe(16);
    expect(bannerReaction({ ...base, lastUserSpeedAt: 170_000 }).slowTo).toBeNull();
    expect(bannerReaction({ ...base, lastUserSpeedAt: 130_000 }).slowTo).toBe(16);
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
    expect(bannerReaction({ ...base, lastManualMoveAt: 195_000 }).moveCamera).toBe(false);
    expect(bannerReaction({ ...base, lastManualMoveAt: 190_000 }).moveCamera).toBe(true);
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

describe("slow motion on deaths and discoveries", () => {
  const context = { mode: "local" as const, playing: true, speed: 64, enabled: true, skipping: false, now: 100_000, lastSlowAt: 0 };
  const weigh = (event: { kind: string; drama?: number }) => event.drama ?? (event.kind === "Escape" ? 10 : 2);

  it("triggers on a death, a discovery or a high-drama kind", () => {
    expect(slowMotionTrigger([{ kind: "Death" }], weigh)).toBe(true);
    expect(slowMotionTrigger([{ kind: "Discovery" }], weigh)).toBe(true);
    expect(slowMotionTrigger([{ kind: "Escape" }], weigh)).toBe(true);
    expect(slowMotionTrigger([{ kind: "Birth" }, { kind: "Season" }], weigh)).toBe(false);
    expect(slowMotionTrigger([{ kind: "FamineDilemma", drama: 8 }], weigh)).toBe(true);
  });

  it("slows a Days world to Live", () => {
    expect(slowMotionReaction({ ...context, speed: 16 }, true)).toBe(1);
  });

  it("never slows Years or Ages for deaths and discoveries", () => {
    expect(slowMotionReaction(context, true)).toBeNull();
    expect(slowMotionReaction({ ...context, speed: 256 }, true)).toBeNull();
  });

  it("leaves a speed the viewer just picked alone", () => {
    expect(slowMotionReaction({ ...context, speed: 16, lastUserSpeedAt: 70_000 }, true)).toBeNull();
    expect(slowMotionReaction({ ...context, speed: 16, lastUserSpeedAt: 30_000 }, true)).toBe(1);
  });

  it("stays out of the way when off, skipping, slow, paused, live or cooling down", () => {
    const days = { ...context, speed: 16 };
    expect(slowMotionReaction(days, false)).toBeNull();
    expect(slowMotionReaction({ ...days, enabled: false }, true)).toBeNull();
    expect(slowMotionReaction({ ...days, skipping: true }, true)).toBeNull();
    expect(slowMotionReaction({ ...days, speed: 4 }, true)).toBeNull();
    expect(slowMotionReaction({ ...days, playing: false }, true)).toBeNull();
    expect(slowMotionReaction({ ...days, mode: "live" }, true)).toBeNull();
    expect(slowMotionReaction({ ...days, lastSlowAt: 90_000 }, true)).toBeNull();
  });
});

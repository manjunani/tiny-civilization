import { describe, expect, it } from "vitest";
import { createEffectLimiter, effectAllowedAtSpeed, eventTier, spokenText, tierEvents } from "./eventTiers";
import type { CivEvent } from "./types";

function event(kind: CivEvent["kind"], text = ""): CivEvent {
  return { id: 1, tick: 0, kind, text, citizens: [], x: 1, y: 1 };
}

describe("eventTier", () => {
  it("puts eras, rungs, shocks, escape and schism in tier 1", () => {
    for (const kind of ["EraReached", "RungReached", "RungLost", "Shock", "Escape", "Schism"] as const) {
      expect(eventTier(kind)).toBe(1);
    }
  });

  it("makes famine dilemmas and broken taboos tier-1 moments", () => {
    expect(eventTier("FamineDilemma")).toBe(1);
    expect(eventTier("TabooBroken")).toBe(1);
    expect(eventTier("WonderCompleted")).toBe(2);
    expect(eventTier("WonderPhase")).toBeNull();
  });

  it("puts foundings, leaders, raids, discoveries and speech in tier 2", () => {
    for (const kind of ["SettlementFounded", "LeaderChosen", "Raid", "Discovery", "AgentSaid", "Enlightenment"] as const) {
      expect(eventTier(kind)).toBe(2);
    }
  });

  it("puts births, seasons and weather in tier 3 and leaves the rest to the log", () => {
    expect(eventTier("Birth")).toBe(3);
    expect(eventTier("Season")).toBe(3);
    expect(eventTier("WeatherChange")).toBe(3);
    expect(eventTier("Death")).toBeNull();
    expect(tierEvents([event("Death"), event("Birth")]).map((entry) => entry.tier)).toEqual([3]);
  });
});

describe("effect gating", () => {
  it("drops tier 3 at 64x and above while playing", () => {
    expect(effectAllowedAtSpeed(3, 64, true)).toBe(false);
    expect(effectAllowedAtSpeed(2, 256, true)).toBe(true);
    expect(effectAllowedAtSpeed(3, 16, true)).toBe(true);
    expect(effectAllowedAtSpeed(3, 256, false)).toBe(true);
  });

  it("caps effects at 8 per second but never drops tier 1", () => {
    const limiter = createEffectLimiter(8);
    let allowed = 0;
    for (let index = 0; index < 20; index += 1) if (limiter.allow(1000, 2)) allowed += 1;
    expect(allowed).toBe(8);
    expect(limiter.allow(1000, 1)).toBe(true);
    expect(limiter.allow(2100, 3)).toBe(true);
  });
});

describe("spokenText", () => {
  it("strips the speaker prefix", () => {
    expect(spokenText(event("AgentSaid", "Sage says: hello there"))).toBe("hello there");
    expect(spokenText(event("AgentSaid", "plain"))).toBe("plain");
  });
});

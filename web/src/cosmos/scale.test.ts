import { describe, expect, it } from "vitest";
import { coversMap, INITIAL_SCALE, isAvailable, scaleReducer, tabletopTierFor, viewOfTier, type ScaleState } from "./scale";

describe("scale switcher reducer", () => {
  it("starts on Earth with nothing above Type 0 open", () => {
    expect(INITIAL_SCALE.view).toBe("earth");
    expect(isAvailable(INITIAL_SCALE, "planet")).toBe(false);
    expect(scaleReducer(INITIAL_SCALE, { type: "pick", view: "galaxy" })).toBe(INITIAL_SCALE);
  });

  it("follows a newly reached type while following", () => {
    const state = scaleReducer(INITIAL_SCALE, { type: "reached", tier: 2 });
    expect(state).toEqual({ view: "system", reached: 2, follow: true, unlockAll: false });
  });

  it("stays on a lower view the player picked, then resumes following at the top", () => {
    let state: ScaleState = scaleReducer(INITIAL_SCALE, { type: "reached", tier: 2 });
    state = scaleReducer(state, { type: "pick", view: "earth" });
    expect(state.follow).toBe(false);
    state = scaleReducer(state, { type: "reached", tier: 3 });
    expect(state.view).toBe("earth");
    expect(state.reached).toBe(3);
    state = scaleReducer(state, { type: "pick", view: "galaxy" });
    expect(state.follow).toBe(true);
    state = scaleReducer(state, { type: "reached", tier: 4 });
    expect(state.view).toBe("universe");
  });

  it("never lowers the reached type", () => {
    const state = scaleReducer(INITIAL_SCALE, { type: "reached", tier: 3 });
    expect(scaleReducer(state, { type: "reached", tier: 1 })).toBe(state);
  });

  it("steps within the open range", () => {
    let state = scaleReducer(INITIAL_SCALE, { type: "reached", tier: 1 });
    state = scaleReducer(state, { type: "step", delta: 1 });
    expect(state.view).toBe("planet");
    state = scaleReducer(state, { type: "step", delta: -1 });
    expect(state.view).toBe("earth");
    expect(scaleReducer(state, { type: "step", delta: -1 })).toBe(state);
  });

  it("opens every view for preview data and falls back when it closes", () => {
    let state = scaleReducer(INITIAL_SCALE, { type: "unlockAll", on: true });
    state = scaleReducer(state, { type: "pick", view: "multiverse" });
    expect(state.view).toBe("multiverse");
    state = scaleReducer(state, { type: "unlockAll", on: false });
    expect(state.view).toBe("earth");
    expect(scaleReducer(state, { type: "reset" })).toEqual(INITIAL_SCALE);
  });

  it("maps views to tabletop tiers and map cover", () => {
    expect(viewOfTier(5)).toBe("multiverse");
    expect(tabletopTierFor("planet")).toBe("globe");
    expect(tabletopTierFor("system")).toBe("orrery");
    expect(tabletopTierFor("earth")).toBe("map");
    expect(coversMap("planet")).toBe(false);
    expect(coversMap("galaxy")).toBe(true);
  });
});

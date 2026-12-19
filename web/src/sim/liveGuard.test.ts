import { describe, expect, it } from "vitest";
import { LIVE_LIMITS, isLiveCitizenDetail, isLiveFrame, isLiveTerrain, liveChronicle } from "./liveGuard";

const goodFrame = {
  tick: 10,
  day: 0,
  year: 1,
  season: "Spring",
  citizens: [{ id: 1, x: 2, y: 3, name: "Wren" }],
  buildings: [{ id: 1, kind: "House", x: 2, y: 3, settlement: null }],
  settlements: [{ id: 1, name: "Oakford", x: 2, y: 3 }],
  tile_changes: [{ x: 1, y: 1, kind: 4 }],
  events: [{ id: 1, tick: 9, kind: "Birth", text: "A child", citizens: [1], x: 0, y: 0 }],
  stats: { population: 1 },
  directives: [],
  shock: null,
  net_questions: [],
};

describe("live frame guard", () => {
  it("accepts a well-formed frame and a minimal one", () => {
    expect(isLiveFrame(goodFrame)).toBe(true);
    expect(isLiveFrame({ tick: 0 })).toBe(true);
  });

  it("drops frames with the wrong shape", () => {
    expect(isLiveFrame(null)).toBe(false);
    expect(isLiveFrame([])).toBe(false);
    expect(isLiveFrame({ ...goodFrame, tick: "10" })).toBe(false);
    expect(isLiveFrame({ ...goodFrame, tick: Number.NaN })).toBe(false);
    expect(isLiveFrame({ ...goodFrame, citizens: {} })).toBe(false);
    expect(isLiveFrame({ ...goodFrame, citizens: [{ id: 1, x: "2", y: 3 }] })).toBe(false);
    expect(isLiveFrame({ ...goodFrame, settlements: [{ id: 1, name: 5 }] })).toBe(false);
    expect(isLiveFrame({ ...goodFrame, events: [{ id: 1, tick: 1, kind: "Birth", text: "x".repeat(LIVE_LIMITS.textChars + 1) }] })).toBe(false);
    expect(isLiveFrame({ ...goodFrame, stats: "full" })).toBe(false);
    expect(isLiveFrame({ ...goodFrame, citizens: new Array(LIVE_LIMITS.citizens + 1).fill({ id: 1, x: 0, y: 0 }) })).toBe(false);
  });
});

describe("live terrain, detail and chronicle guards", () => {
  it("checks the map size against its tiles", () => {
    expect(isLiveTerrain({ width: 2, height: 1, tiles: [0, 1] })).toBe(true);
    expect(isLiveTerrain({ width: 2, height: 2, tiles: [0, 1] })).toBe(false);
    expect(isLiveTerrain({ width: 2, height: 1, tiles: [0, "1"] })).toBe(false);
    expect(isLiveTerrain({ width: 1e9, height: 1, tiles: [] })).toBe(false);
  });

  it("needs an id, a name and readable memories on a citizen", () => {
    expect(isLiveCitizenDetail({ id: 1, name: "Wren", memories: [{ tick: 1, kind: "Ate", text: "bread" }] })).toBe(true);
    expect(isLiveCitizenDetail({ id: 1, name: "Wren", memories: [{ tick: 1, kind: "Ate", text: 5 }] })).toBe(false);
    expect(isLiveCitizenDetail({ name: "Wren" })).toBe(false);
  });

  it("keeps only readable chronicle entries", () => {
    const entries = liveChronicle([{ tick: 1, era: "Stone", title: "Fire", text: "Warmth" }, { tick: "x" }, null]);
    expect(entries).toEqual([{ tick: 1, era: "Stone", title: "Fire", text: "Warmth" }]);
  });
});

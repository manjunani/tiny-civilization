import { describe, expect, it } from "vitest";
import { reconnectDelay } from "./live";
import { LIVE_LIMITS, isLiveCitizenDetail, isLiveCompactFrame, isLiveFrame, isLiveTerrain, liveChronicle, spectatorMessageKind } from "./liveGuard";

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

describe("tolerance for server additions", () => {
  const compact = {
    tick: 40,
    citizens: [[1, 2, 3, 0, 0, 90, 10, 80, 20, 1, 0]],
    settlement_stats: [[1, 4, 10, 2, 1, 0, 0, 0]],
    cold: { wonders: { version: 3, items: [] }, names: { version: 2, items: [[1, "Wren", 0, 0]] } },
    cold_versions: { wonders: 3, names: 2 },
  };

  it("ignores cold lists and versions it does not know", () => {
    const future = {
      ...compact,
      cold: { ...compact.cold, starships: { version: "nine", items: "not a list" }, comets: 7 },
      cold_versions: { ...compact.cold_versions, starships: "nine" },
    };
    expect(isLiveCompactFrame(future)).toBe(true);
  });

  it("still refuses a known cold list with the wrong shape", () => {
    expect(isLiveCompactFrame({ ...compact, cold: { wonders: { version: 1, items: "many" } } })).toBe(false);
    expect(isLiveCompactFrame({ ...compact, cold: { names: [1, 2] } })).toBe(false);
    expect(isLiveCompactFrame({ ...compact, cold_versions: { wonders: "three" } })).toBe(false);
  });

  it("sorts socket messages into readable, unknown and malformed", () => {
    expect(spectatorMessageKind({ type: "terrain", terrain: { width: 1, height: 1, tiles: [0] } })).toBe("terrain");
    expect(spectatorMessageKind({ type: "frame", frame: goodFrame })).toBe("frame");
    expect(spectatorMessageKind({ type: "frame", compact: true, frame: compact })).toBe("frame");
    expect(spectatorMessageKind({ type: "weather_report", sky: "grey" })).toBe("unknown");
    expect(spectatorMessageKind({ type: "frame", frame: { tick: "soon" } })).toBe("malformed");
    expect(spectatorMessageKind({ type: "terrain", terrain: { width: 2, height: 2, tiles: [] } })).toBe("malformed");
    expect(spectatorMessageKind({ frame: goodFrame })).toBe("malformed");
    expect(spectatorMessageKind("hello")).toBe("malformed");
  });
});

describe("reconnect delay", () => {
  it("doubles with each attempt up to the cap", () => {
    const middle = () => 0.5;
    expect([0, 1, 2, 3, 4, 5].map((attempt) => reconnectDelay(attempt, middle))).toEqual([1000, 2000, 4000, 8000, 10000, 10000]);
  });

  it("spreads clients between half and one and a half times the step", () => {
    expect(reconnectDelay(0, () => 0)).toBe(500);
    expect(reconnectDelay(0, () => 0.999999)).toBe(1500);
    expect(reconnectDelay(10, () => 0)).toBe(5000);
    expect(reconnectDelay(10, () => 1)).toBe(15000);
    expect(reconnectDelay(-3, () => 2)).toBe(1500);
  });
});

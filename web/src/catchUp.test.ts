import { beforeEach, describe, expect, it } from "vitest";
import { normalizeFrame } from "./sim/normalize";
import type { CivEvent, Frame } from "./sim/types";
import { catchUpCeiling, useCivStore, withoutCatchUpMoments } from "./store";

function event(id: number, kind: CivEvent["kind"], text: string = kind): CivEvent {
  return { id, tick: id * 10, kind, text, citizens: [], x: 1, y: 1 };
}

function frame(tick: number, events: CivEvent[]): Frame {
  return normalizeFrame({ tick, events } as unknown as Frame);
}

const oldEnding = event(3, "Ending", "Ending: Quiet");
const oldEra = event(4, "EraReached");
const oldBirth = event(5, "Birth");

describe("moments carried in a first frame", () => {
  beforeEach(() => useCivStore.getState().resetWorld());

  it("finds the newest event id of the catch-up batch", () => {
    expect(catchUpCeiling([oldBirth, oldEnding, oldEra])).toBe(5);
    expect(catchUpCeiling([])).toBeNull();
  });

  it("drops only tier-one events at or below the ceiling", () => {
    const fresh = [oldEnding, oldEra, oldBirth, event(9, "Ending", "Ending: Archive")];
    expect(withoutCatchUpMoments(fresh, 5).map((entry) => entry.id)).toEqual([5, 9]);
    expect(withoutCatchUpMoments(fresh, null)).toBe(fresh);
  });

  it("keeps old events in the log but never replays their ceremonies", () => {
    const store = useCivStore.getState();
    store.markCatchUp([oldEnding, oldEra, oldBirth]);
    store.applyFrame(frame(60, [oldEnding, oldEra, oldBirth]));
    let state = useCivStore.getState();
    expect(state.events.map((entry) => entry.id)).toEqual([3, 4, 5]);
    expect(state.fresh.events.map((entry) => entry.id)).toEqual([5]);

    const newEnding = event(8, "Ending", "Ending: Archive");
    state.applyFrame(frame(90, [newEnding]));
    state = useCivStore.getState();
    expect(state.fresh.events.map((entry) => entry.id)).toEqual([8]);
    expect(state.banners.map((banner) => banner.event.id)).toEqual([8]);
  });

  it("forgets the ceiling with the world", () => {
    useCivStore.getState().markCatchUp([oldEra]);
    useCivStore.getState().resetWorld();
    expect(useCivStore.getState().catchUpThrough).toBeNull();
  });
});

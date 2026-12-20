import { describe, expect, it } from "vitest";
import { FAST_SHOWN_CAP, shownEvents } from "./store";
import type { CivEvent } from "./sim/types";

function event(id: number, kind: string): CivEvent {
  return { id, tick: id, kind, text: kind, citizens: [], x: 0, y: 0 } as unknown as CivEvent;
}

describe("events shown as effects", () => {
  it("passes every event through at normal speed", () => {
    const events = [event(1, "Birth"), event(2, "Death"), event(3, "EraReached")];
    expect(shownEvents(events, false)).toBe(events);
  });

  it("keeps only tier 1 and 2 at high speed, capped, tier 1 first, in order", () => {
    const events = [event(1, "Birth"), event(2, "EraReached")];
    for (let id = 3; id < 40; id += 1) events.push(event(id, "Discovery"));
    const shown = shownEvents(events, true);
    expect(shown.length).toBe(FAST_SHOWN_CAP);
    expect(shown[0]?.kind).toBe("EraReached");
    expect(shown.some((entry) => entry.kind === "Birth")).toBe(false);
    expect(shown[shown.length - 1]?.id).toBe(39);
  });
});

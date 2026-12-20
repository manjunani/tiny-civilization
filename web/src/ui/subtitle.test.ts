import { describe, expect, it } from "vitest";
import type { CivEvent, EventKind } from "../sim/types";
import { subtitleFor } from "./subtitle";

function event(id: number, kind: EventKind, text: string, tick = 100): CivEvent {
  return { id, tick, kind, text, citizens: [], x: 0, y: 0 };
}

describe("story-so-far subtitle", () => {
  it("shows the newest notable event", () => {
    const subtitle = subtitleFor(
      [event(1, "SettlementFounded", "Thornmoor is founded."), event(2, "Season", "Winter comes."), event(3, "Birth", "Ada is born.")],
      null,
    );
    expect(subtitle).toEqual({ key: "event:1", text: "Year 1: Thornmoor is founded." });
  });

  it("never echoes outside agents' words", () => {
    expect(subtitleFor([event(4, "AgentSaid", "Golu: hello")], null)).toBeNull();
  });

  it("falls back to the chronicle line", () => {
    expect(subtitleFor([], "Year 3: Literacy reached.")?.text).toBe("Year 3: Literacy reached.");
  });
});

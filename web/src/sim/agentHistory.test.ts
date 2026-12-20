import { describe, expect, it } from "vitest";
import { departureText, lastDeparture, normalizeAgentRoll } from "./agentHistory";
import type { CivEvent } from "./types";

describe("agent roll", () => {
  it("reads today's plain list", () => {
    const roll = normalizeAgentRoll([{ agent_id: 1, name: "Golu", citizen_id: 42, joined_tick: 1606 }]);
    expect(roll.present).toEqual([{ name: "Golu", citizenId: 42, joinedTick: 1606, leftTick: null, status: "active", idleSecondsLeft: null }]);
    expect(roll.history).toEqual([]);
  });

  it("reads a wrapped roll with history and dormant agents", () => {
    const roll = normalizeAgentRoll({
      agents: [{ name: "Golu", citizen_id: 42, status: "dormant", idle_seconds_left: 900 }],
      history: [{ name: "Sado", citizen_id: 7, joined_tick: 10, left_tick: 4877 }],
    });
    expect(roll.present[0]?.status).toBe("dormant");
    expect(roll.present[0]?.idleSecondsLeft).toBe(900);
    expect(roll.history[0]?.status).toBe("left");
    expect(roll.lastLeftTick).toBe(4877);
  });

  it("reads the server's present list with a history summary", () => {
    const roll = normalizeAgentRoll({
      present: [{ agent_id: 1, name: "Golu", citizen_id: 42, joined_tick: 1606, state: "dormant" }],
      active: 0,
      dormant: 1,
      history: { ever_joined: 3, last_left_tick: 4877, last_left_year: 7 },
    });
    expect(roll.present[0]?.status).toBe("dormant");
    expect(roll.lastLeftTick).toBe(4877);
    expect(roll.everJoined).toBe(3);
    expect(departureText(lastDeparture(roll, []))).toBe("Quiet since Year 7, when the last agent left.");
  });

  it("survives junk", () => {
    expect(normalizeAgentRoll("nope")).toEqual({ present: [], history: [], lastLeftTick: null, everJoined: null });
    expect(normalizeAgentRoll({ agents: [null, { name: 3 }] }).present).toEqual([]);
  });
});

describe("last departure", () => {
  const left: CivEvent = { id: 9, tick: 4877, kind: "AgentLeft", text: "Golu left the world", citizens: [42], x: 0, y: 0 };

  it("comes from the server history", () => {
    const roll = normalizeAgentRoll({ agents: [], history: [{ name: "Sado", left_tick: 4400 }] });
    expect(lastDeparture(roll, [])).toEqual({ name: "Sado", tick: 4400 });
    expect(departureText(lastDeparture(roll, []))).toBe("Quiet since Year 7, when the last agent, Sado, left.");
  });

  it("uses a newer AgentLeft event when it has one", () => {
    const roll = normalizeAgentRoll({ agents: [], history: [{ name: "Sado", left_tick: 4400 }] });
    expect(lastDeparture(roll, [left])).toEqual({ name: "Golu", tick: 4877 });
  });

  it("says nothing when nobody has left", () => {
    expect(departureText(lastDeparture(null, []))).toBeNull();
  });
});

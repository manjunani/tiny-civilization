import { describe, expect, it } from "vitest";
import { BANNER_MS, BUBBLE_MS, EMPTY_PRESENCE, presenceFrom, presenceFromNotice, prunePresence } from "./presence";
import type { CivEvent, EventKind } from "./types";

function event(id: number, kind: EventKind, text: string, citizen: number): CivEvent {
  return { id, tick: 10, kind, text, citizens: [citizen], x: 0, y: 0 };
}

describe("agent presence theatre", () => {
  it("announces joins and leaves", () => {
    const state = presenceFrom(EMPTY_PRESENCE, [event(1, "AgentJoined", "Golu joins the world", 42)], {}, 0);
    expect(state.banners).toEqual([{ id: 1, kind: "joined", citizen: 42, name: "Golu", text: "Golu arrived from the Net", until: BANNER_MS }]);
    const left = presenceFrom(state, [event(2, "AgentLeft", "Golu left the world", 42)], { 42: "Golu" }, 100);
    expect(left.banners.map((banner) => banner.kind)).toEqual(["joined", "left"]);
  });

  it("puts what an agent says in a bubble over its citizen", () => {
    const state = presenceFrom(EMPTY_PRESENCE, [event(3, "AgentSaid", 'Golu: "Share the grain"', 42)], { 42: "Golu" }, 1000);
    expect(state.bubbles).toEqual([{ citizen: 42, name: "Golu", text: "Share the grain", until: 1000 + BUBBLE_MS }]);
    const replaced = presenceFrom(state, [event(4, "AgentSaid", "Golu: second thought", 42)], { 42: "Golu" }, 2000);
    expect(replaced.bubbles).toHaveLength(1);
    expect(replaced.bubbles[0]?.text).toBe("second thought");
  });

  it("withdraws a departed agent's bubble", () => {
    const spoken = presenceFrom(EMPTY_PRESENCE, [event(5, "AgentSaid", "Golu: hi", 42)], {}, 0);
    expect(presenceFrom(spoken, [event(6, "AgentLeft", "Golu left", 42)], {}, 10).bubbles).toEqual([]);
  });

  it("expires banners and bubbles", () => {
    const state = presenceFrom(EMPTY_PRESENCE, [event(7, "AgentSaid", "Golu: hi", 42)], {}, 0);
    expect(prunePresence(state, BANNER_MS - 1)).toBe(state);
    expect(prunePresence(state, BUBBLE_MS + 1)).toEqual(EMPTY_PRESENCE);
  });

  it("announces dormant and returning agents from server notices", () => {
    const dormant = presenceFromNotice(EMPTY_PRESENCE, { type: "agent_notice", state: "dormant", agent_id: 1, citizen_id: 42, name: "Golu", seconds_left: 86400 }, 0);
    expect(dormant.banners[0]).toMatchObject({ kind: "dormant", citizen: 42, name: "Golu" });
    expect(presenceFromNotice(dormant, { state: "active", citizen_id: 42, name: "Golu" }, 5).banners[1]?.kind).toBe("returned");
    expect(presenceFromNotice(EMPTY_PRESENCE, { state: "idle", name: "Golu" }, 0)).toBe(EMPTY_PRESENCE);
    expect(presenceFromNotice(EMPTY_PRESENCE, null, 0)).toBe(EMPTY_PRESENCE);
  });

  it("ignores ordinary events", () => {
    expect(presenceFrom(EMPTY_PRESENCE, [event(8, "Birth", "Ada is born", 1)], {}, 0)).toBe(EMPTY_PRESENCE);
  });
});

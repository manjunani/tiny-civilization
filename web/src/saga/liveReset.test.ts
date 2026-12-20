import { afterEach, describe, expect, it } from "vitest";
import type { CivEvent } from "../sim/types";
import { useCeremonyStore as useNetCeremonyStore } from "./ceremonyStore";
import { useCeremonyStore as useEndingCeremonyStore } from "./ending";
import { resetLiveMoments } from "./liveReset";
import { bindPollSender, usePollStore } from "./pollStore";
import { EMPTY_POLLS } from "./pollState";

const poll = {
  type: "poll",
  poll: { id: 1, options: [{ index: 0, power: "Rain", label: "rain", votes: 0 }], seconds_left: 60, voters: 0 },
};

const ending: CivEvent = { id: 7, tick: 900, kind: "Ending", text: "Ending: Quiet", citizens: [], x: 0, y: 0 };

afterEach(() => {
  bindPollSender(null);
  resetLiveMoments();
});

describe("a new map from the server", () => {
  it("forgets the old world's poll, vote and ceremonies", () => {
    bindPollSender(() => true);
    usePollStore.getState().receive(poll);
    expect(usePollStore.getState().vote(0)).toBeNull();
    useNetCeremonyStore.getState().dismiss(1);
    useNetCeremonyStore.getState().pin(2);
    useEndingCeremonyStore.getState().push([ending]);
    expect(useEndingCeremonyStore.getState().queue).toHaveLength(1);

    resetLiveMoments();

    expect(usePollStore.getState().polls).toEqual(EMPTY_POLLS);
    expect(useNetCeremonyStore.getState()).toMatchObject({ dismissed: [], pinned: null });
    expect(useEndingCeremonyStore.getState()).toMatchObject({ queue: [], seen: [] });
  });

  it("lets the restarted server's poll 1 take a vote again", () => {
    bindPollSender(() => true);
    usePollStore.getState().receive(poll);
    usePollStore.getState().vote(0);
    resetLiveMoments();
    usePollStore.getState().receive(poll);
    expect(usePollStore.getState().vote(0)).toBeNull();
    expect(usePollStore.getState().polls.myVote?.status).toBe("sending");
  });
});

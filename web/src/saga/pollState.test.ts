import { describe, expect, test } from "vitest";
import {
  castVote,
  cooldownLine,
  EMPTY_POLLS,
  expireStuckVote,
  POLL_RESULT_SHOW_MS,
  POLL_SEND_GAP_MS,
  pollVisible,
  receivePollMessage,
  resultLine,
  secondsLeft,
  visibleResult,
  VOTE_NO_REPLY,
  VOTE_REPLY_WAIT_MS,
  voteRefusal,
} from "./pollState";

const opened = {
  type: "poll",
  poll: {
    id: 4,
    options: [
      { index: 0, power: "Rain", label: "rain", votes: 0 },
      { index: 3, power: "Meteor", label: "a falling star", votes: 0, supermajority: true },
      { index: 9, power: "Plague", label: "a plague", votes: 0 },
      { index: 1, power: "Festival", label: "<b>party</b>\u202e", votes: 2 },
    ],
    seconds_left: 60,
    voters: 2,
  },
};

describe("poll state", () => {
  test("stays hidden until the server opens a poll, and only in Directive mode", () => {
    expect(pollVisible(EMPTY_POLLS, "Directive")).toBe(false);
    const state = receivePollMessage(EMPTY_POLLS, opened, 1000);
    expect(pollVisible(state, "Directive")).toBe(true);
    expect(pollVisible(state, "Freedom")).toBe(false);
  });

  test("keeps only known sky powers and strips control characters from labels", () => {
    const state = receivePollMessage(EMPTY_POLLS, opened, 1000);
    expect(state.current?.options.map((option) => option.power)).toEqual(["Rain", "Meteor", "Festival"]);
    expect(state.current?.options[1]?.supermajority).toBe(true);
    expect(state.current?.options[2]?.label).toBe("<b>party</b>");
  });

  test("counts the timer down from seconds_left", () => {
    const state = receivePollMessage(EMPTY_POLLS, opened, 1000);
    expect(secondsLeft(state, 1000)).toBe(60);
    expect(secondsLeft(state, 31_500)).toBe(30);
    expect(secondsLeft(state, 70_000)).toBe(0);
    expect(voteRefusal(state, 0, 70_000)).toBe("closed");
  });

  test("allows one vote per poll and throttles sends to one a second", () => {
    const state = receivePollMessage(EMPTY_POLLS, opened, 1000);
    const first = castVote(state, 3, 2000);
    expect(first.refusal).toBeNull();
    expect(JSON.parse(first.message ?? "{}")).toEqual({ type: "vote", poll: 4, option: 3 });
    expect(castVote(first.state, 0, 2000 + POLL_SEND_GAP_MS + 1).refusal).toBe("already-voted");
    const refused = receivePollMessage(first.state, { type: "vote_result", poll: 4, ok: false, error: "one vote per address per poll" }, 2500);
    expect(refused.myVote?.status).toBe("refused");
    expect(refused.myVote?.error).toBe("one vote per address per poll");
    expect(castVote(refused, 0, 2600).refusal).toBe("too-fast");
    expect(castVote(refused, 7, 2000 + POLL_SEND_GAP_MS + 1).refusal).toBe("unknown-option");
  });

  test("marks an accepted vote and keeps it through poll updates", () => {
    const state = receivePollMessage(EMPTY_POLLS, opened, 1000);
    const cast = castVote(state, 0, 2000).state;
    const accepted = receivePollMessage(cast, { type: "vote_result", poll: 4, ok: true }, 2100);
    expect(accepted.myVote?.status).toBe("accepted");
    const updated = receivePollMessage(accepted, { ...opened, poll: { ...opened.poll, voters: 3, seconds_left: 50 } }, 12_000);
    expect(updated.myVote?.status).toBe("accepted");
    expect(updated.current?.voters).toBe(3);
    const next = receivePollMessage(updated, { ...opened, poll: { ...opened.poll, id: 5 } }, 700_000);
    expect(next.myVote).toBeNull();
  });

  test("closes the poll on its result and shows the result for a while", () => {
    const state = receivePollMessage(EMPTY_POLLS, opened, 1000);
    const closed = receivePollMessage(
      state,
      { type: "poll_result", poll: 4, winner: "Rain", label: "rain", votes: 14, voters: 20, applied: true, note: "the sky has decided" },
      61_000,
    );
    expect(closed.current).toBeNull();
    const result = visibleResult(closed, 62_000);
    expect(result).not.toBeNull();
    expect(resultLine(result!)).toBe("The sky has decided: rain (14 of 20 voices).");
    expect(cooldownLine(result!)).toContain("20 minutes");
    expect(visibleResult(closed, 61_000 + POLL_RESULT_SHOW_MS + 1)).toBeNull();
  });

  test("reports a silent sky and a falling star's longer rest", () => {
    const silent = receivePollMessage(EMPTY_POLLS, { type: "poll_result", poll: 2, winner: null, voters: 1, applied: false, note: "no choice won enough voices; the sky stayed silent" }, 5);
    expect(resultLine(silent.result!)).toContain("sky stayed silent");
    expect(cooldownLine(silent.result!)).toBeNull();
    const star = receivePollMessage(EMPTY_POLLS, { type: "poll_result", poll: 3, winner: "Meteor", votes: 4, voters: 5, applied: true }, 5);
    expect(cooldownLine(star.result!)).toContain("an hour");
  });

  test("ignores malformed messages", () => {
    expect(receivePollMessage(EMPTY_POLLS, { type: "poll", poll: { id: -1, options: [] } }, 0)).toBe(EMPTY_POLLS);
    expect(receivePollMessage(EMPTY_POLLS, { type: "poll", poll: { id: 1, options: [{ index: 0, power: "Plague" }] } }, 0)).toBe(EMPTY_POLLS);
    expect(receivePollMessage(EMPTY_POLLS, "poll", 0)).toBe(EMPTY_POLLS);
  });
});

describe("a vote with no reply", () => {
  const open = receivePollMessage(EMPTY_POLLS, opened, 1000);
  const sent = castVote(open, 0, 2000).state;

  test("stays sending for a moment, then becomes a refused vote", () => {
    expect(expireStuckVote(sent, 2000 + VOTE_REPLY_WAIT_MS - 1)).toBe(sent);
    const stuck = expireStuckVote(sent, 2000 + VOTE_REPLY_WAIT_MS);
    expect(stuck.myVote).toEqual({ poll: 4, option: 0, status: "refused", error: VOTE_NO_REPLY });
  });

  test("can be cast again once refused", () => {
    const stuck = expireStuckVote(sent, 2000 + VOTE_REPLY_WAIT_MS);
    expect(voteRefusal(stuck, 3, 2000 + VOTE_REPLY_WAIT_MS)).toBeNull();
    const retry = castVote(stuck, 3, 2000 + VOTE_REPLY_WAIT_MS);
    expect(retry.message).toBe(JSON.stringify({ type: "vote", poll: 4, option: 3 }));
    expect(retry.state.myVote?.status).toBe("sending");
  });

  test("leaves answered votes alone and still takes a late answer", () => {
    const accepted = receivePollMessage(sent, { type: "vote_result", poll: 4, ok: true }, 2500);
    expect(expireStuckVote(accepted, 99_999)).toBe(accepted);
    const stuck = expireStuckVote(sent, 2000 + VOTE_REPLY_WAIT_MS);
    expect(receivePollMessage(stuck, { type: "vote_result", poll: 4, ok: true }, 6000).myVote?.status).toBe("accepted");
    expect(expireStuckVote(EMPTY_POLLS, 99_999)).toBe(EMPTY_POLLS);
  });
});

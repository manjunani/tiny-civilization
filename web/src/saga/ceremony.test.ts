import { describe, expect, test } from "vitest";
import type { CivEvent, NetQuestion } from "../sim/types";
import { ceremonyPhase, ceremonyView, countdownWords, isLiveCeremony, pickLiveCeremony, reputationOf, type CeremonyLookups } from "./ceremony";

function question(patch: Partial<NetQuestion> = {}): NetQuestion {
  return { id: 1, settlement: 3, topic: "Food", tick: 100, answered: false, answered_by: null, text: "How do we eat through winter?", vote_tick: 124, asker: 9, ...patch };
}

function event(id: number, kind: CivEvent["kind"], citizens: number[], tick: number, text = ""): CivEvent {
  return { id, tick, kind, text, citizens, x: 1, y: 1 };
}

const lookups: CeremonyLookups = {
  place: (id) => (id === 3 ? "Larkbrook" : null),
  name: (id) => ({ 9: "Mira", 21: "Wren", 22: "Golu" })[id] ?? null,
};

const answers = [
  { citizen: 21, by: "Agent Wren", text: "Dry the fish", votes: 9 },
  { citizen: 22, by: "Agent Golu", text: "Plant early", votes: 5 },
];

describe("ceremony phases", () => {
  test("asked: counting down with no answers yet", () => {
    expect(ceremonyPhase(question(), 110)).toBe("asked");
    const view = ceremonyView(question(), 110, [], lookups);
    expect(view.place).toBe("Larkbrook");
    expect(view.askerName).toBe("Mira");
    expect(view.ticksLeft).toBe(14);
    expect(view.countdown).toBe("The ceremony is in 14 h");
    expect(view.headline).toBe("Larkbrook asks The Net");
  });

  test("answering: answers arrive before the vote", () => {
    expect(ceremonyPhase(question({ answers }), 120)).toBe("answering");
  });

  test("vote: the hour came and the count is pending", () => {
    expect(ceremonyPhase(question({ answers }), 124)).toBe("vote");
    expect(ceremonyView(question({ answers }), 130, [], lookups).countdown).toBe("The ceremony is under way");
  });

  test("chosen: the winner becomes law", () => {
    const decided = question({ answers, chosen: 21, answered: true, answered_by: 21, outcome: "Larkbrook made Agent Wren's answer its law" });
    expect(ceremonyPhase(decided, 130)).toBe("chosen");
    const view = ceremonyView(decided, 130, [], lookups);
    expect(view.chosen?.by).toBe("Agent Wren");
    expect(view.answers[0]?.chosen).toBe(true);
    expect(view.totalVotes).toBe(14);
    expect(view.answers[0]?.share).toBeCloseTo(9 / 14);
    expect(view.headline).toBe("Larkbrook made Agent Wren's answer its law");
    expect(view.countdown).toBeNull();
  });

  test("folly: from the outcome or a later NetFolly naming the winner in that place", () => {
    expect(ceremonyPhase(question({ answers, chosen: 21, outcome: "Larkbrook followed Agent Wren's answer, and it did not help" }), 200)).toBe("folly");
    const folly = event(5, "NetFolly", [21], 300, "Larkbrook followed Agent Wren's answer from The Net, but it did not help");
    expect(ceremonyPhase(question({ answers, chosen: 21 }), 310, [folly], "Larkbrook")).toBe("folly");
    expect(ceremonyPhase(question({ answers, chosen: 21 }), 310, [folly], "Pinedale")).toBe("chosen");
    expect(ceremonyPhase(question({ answers, chosen: 21 }), 310, [{ ...folly, tick: 50 }], "Larkbrook")).toBe("chosen");
  });

  test("oracle: answered with no answers from beyond", () => {
    expect(ceremonyPhase(question({ answered: true, answered_by: null }), 200)).toBe("oracle");
    expect(ceremonyPhase(question({ answered: true, answered_by: 21 }), 200)).toBe("chosen");
  });

  test("unanswered: the hour passed and nobody answered", () => {
    expect(ceremonyPhase(question(), 125)).toBe("unanswered");
    expect(ceremonyView(question(), 125).headline).toBe("Nobody from beyond answered in time");
  });

  test("older servers without vote_tick fall back to the oracle deadline", () => {
    const legacy = question({ vote_tick: undefined, oracle_due_tick: 172 });
    expect(ceremonyView(legacy, 100).voteTick).toBe(172);
    expect(ceremonyPhase(question({ vote_tick: undefined }), 999)).toBe("asked");
  });
});

describe("malformed input", () => {
  test("drops bad answers, duplicates and nonsense votes", () => {
    const messy = question({
      answers: [
        { citizen: 21, by: "Agent Wren", text: "a", votes: Number.NaN },
        { citizen: 21, by: "again", text: "b", votes: 3 },
        null as unknown as (typeof answers)[number],
        { citizen: -4, by: "x", text: "c", votes: 2 },
        { citizen: 30, by: "", text: "d", votes: -5 },
      ],
      chosen: 999,
    });
    const view = ceremonyView(messy, 130, [], lookups);
    expect(view.answers.map((answer) => answer.citizen)).toEqual([21, 30]);
    expect(view.totalVotes).toBe(0);
    expect(view.answers[1]?.by).toBe("Agent #30");
    expect(view.chosen).toBeNull();
    expect(view.phase).toBe("chosen");
  });

  test("survives a question with no settlement, text or ticks", () => {
    const view = ceremonyView({ id: 2, settlement: null, topic: "Peace", tick: Number.NaN, answered: null, answered_by: null }, 5);
    expect(view.place).toBeNull();
    expect(view.question).toBe("");
    expect(view.phase).toBe("asked");
    expect(view.headline).toBe("A settlement asks The Net");
  });
});

describe("reputation", () => {
  test("counts chosen answers and follies, and the latest verdict wins", () => {
    const events = [
      event(1, "NetCeremony", [21], 10),
      event(2, "NetCeremony", [21], 20),
      event(3, "NetFolly", [21], 30),
      event(4, "OracleTrusted", [21], 40),
      event(5, "Charlatan", [22], 50),
      event(6, "NetFolly", [22], 45),
    ];
    const wren = reputationOf(21, events);
    expect(wren).toMatchObject({ trusted: true, charlatan: false, chosen: 2, follies: 1, label: "Trusted oracle", tone: "good" });
    expect(reputationOf(22, events)).toMatchObject({ charlatan: true, label: "Charlatan", tone: "bad" });
    expect(reputationOf(21, [...events, event(7, "Charlatan", [21], 90)]).label).toBe("Charlatan");
    expect(reputationOf(40, [event(8, "NetCeremony", [40], 1), event(9, "NetFolly", [40], 2), event(10, "NetFolly", [40], 3)])).toMatchObject({ label: "1 chosen · 2 follies", tone: "bad" });
    expect(reputationOf(41, events).label).toBeNull();
  });
});

describe("live moment", () => {
  test("picks the most pressing ceremony and forgets old ones", () => {
    const pending = question({ id: 1, answers, vote_tick: 124 });
    const decided = question({ id: 2, answers, chosen: 22, vote_tick: 100 });
    const old = question({ id: 3, answers, chosen: 22, vote_tick: 10 });
    expect(pickLiveCeremony([decided, pending, old], 124)?.id).toBe(1);
    expect(pickLiveCeremony([decided, old], 130)?.id).toBe(2);
    expect(pickLiveCeremony([old], 130)).toBeNull();
    expect(pickLiveCeremony([decided, pending], 124, [], undefined, new Set([1]))?.id).toBe(2);
    expect(pickLiveCeremony([question({ id: 4, vote_tick: undefined, answers: undefined })], 5)).toBeNull();
    expect(isLiveCeremony(ceremonyView(question({ answered: true }), 130), 130)).toBe(false);
  });

  test("words the countdown in days and hours", () => {
    expect(countdownWords(0)).toBe("now");
    expect(countdownWords(5)).toBe("in 5 h");
    expect(countdownWords(24)).toBe("in 1 d");
    expect(countdownWords(53)).toBe("in 2 d 5 h");
  });
});

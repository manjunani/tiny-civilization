import { describe, expect, it } from "vitest";
import { countdownText, netStartExplanation, nextQuestionText, oracleAnswerTick } from "./netStatus";

describe("net question countdown", () => {
  it("gives agents longer to answer", () => {
    expect(oracleAnswerTick({ tick: 100 }, false)).toBe(100 + 72);
    expect(oracleAnswerTick({ tick: 100 }, true)).toBe(100 + 120);
  });

  it("formats the time left", () => {
    expect(countdownText(52)).toBe("the oracle answers in 2 d 4 h");
    expect(countdownText(24)).toBe("the oracle answers in 1 d");
    expect(countdownText(5)).toBe("the oracle answers in 5 h");
    expect(countdownText(0)).toBe("the oracle answers any moment");
  });
});

describe("server net status", () => {
  it("uses the server's oracle due tick and patience", () => {
    expect(oracleAnswerTick({ tick: 100, oracle_due_tick: 300 }, false)).toBe(300);
    expect(oracleAnswerTick({ tick: 100 }, false, 4)).toBe(196);
  });

  it("lists what the server is waiting for", () => {
    const text = netStartExplanation({ rung: 0, technologies: [], agents: 0 }, { asking: false, waiting_for: ["Internet: no settlement knows it yet", "Escape Ladder rung 4 (Relay); the civilization is on rung 2"] });
    expect(text).toContain("The Net opens when the civilization has Internet: no settlement knows it yet; Escape Ladder rung 4 (Relay); the civilization is on rung 2.");
    expect(netStartExplanation({ rung: 0, technologies: [], agents: 0 }, { asking: true, waiting_for: [] })).toBeNull();
  });

  it("counts down to the next question", () => {
    expect(nextQuestionText({ asking: true, waiting_for: [], next_question_tick: 130, oracle_patience_days: 3 }, 100)).toBe("The next question is due in 1 d 6 h.");
    expect(nextQuestionText({ asking: false, waiting_for: ["x"], next_question_tick: null, oracle_patience_days: 3 }, 100)).toBeNull();
  });
});

describe("net start explanation", () => {
  it("names what is missing", () => {
    const text = netStartExplanation({ rung: 2, technologies: ["Writing"], agents: 0 });
    expect(text).toContain("The Net opens once a settlement knows Internet and the Escape Ladder reaches rung 4 (Relay). Now: no settlement knows Internet yet, the ladder is on rung 2.");
    expect(netStartExplanation({ rung: 1, technologies: ["Internet"], agents: 0 })).toContain("Now: Internet is known, the ladder is on rung 1.");
  });

  it("is silent once the Net is open", () => {
    expect(netStartExplanation({ rung: 4, technologies: ["Internet"], agents: 1 })).toBeNull();
  });

  it("prefers the server's own conditions", () => {
    expect(netStartExplanation({ rung: 0, technologies: [], agents: 0 }, { text: "Needs Internet and rung 4." })).toBe("Needs Internet and rung 4.");
    expect(netStartExplanation({ rung: 0, technologies: [], agents: 0 }, "Server says so.")).toBe("Server says so.");
  });
});

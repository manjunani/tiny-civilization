import { describe, expect, it } from "vitest";
import { citizenSentence, goalPhrase } from "./sentences";

describe("citizenSentence", () => {
  it("names a leader and what they do", () => {
    expect(citizenSentence({ name: "Loro", age: 34, occupation: "Leader", goal: "Deposit", settlementName: "Ironford", isLeader: true })).toBe(
      "Loro, 34, leader of Ironford, walking to the storehouse",
    );
  });

  it("describes someone without a settlement", () => {
    expect(citizenSentence({ name: "Ama", age: 19, occupation: "Gatherer", goal: { type: "Gather" }, settlementName: null, isLeader: false })).toBe(
      "Ama, 19, a wandering gatherer, gathering food",
    );
  });

  it("notes the dead", () => {
    expect(citizenSentence({ name: "Ira", age: 70, occupation: "Elder", goal: "Rest", settlementName: "Ash", isLeader: false, alive: false })).toBe(
      "Ira, 70, elder of Ash, now gone",
    );
  });

  it("splits unknown goals into words", () => {
    expect(goalPhrase("SomethingNew")).toBe("something new");
  });
});

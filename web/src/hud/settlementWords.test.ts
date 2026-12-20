import { describe, expect, it } from "vitest";
import type { PolicyWeights } from "../sim/types";
import { festivalSentence, mottoSentence, policySentence, policyWords, ruleSentence, tabooSentence, wayOfLife } from "./settlementWords";

const policy = (overrides: Partial<PolicyWeights>): PolicyWeights => ({
  research_vs_food: 0.5,
  share_vs_hoard: 0.5,
  teach_vs_work: 0.5,
  explore_vs_stay: 0.5,
  build_vs_gather: 0.5,
  ...overrides,
});

describe("settlement words", () => {
  it("turns policy weights into plain words", () => {
    expect(policyWords(policy({ share_vs_hoard: 0.8, research_vs_food: 0.7, explore_vs_stay: 0.2 }))).toEqual(["shares food", "curious", "stays home"]);
    expect(policySentence(policy({ share_vs_hoard: 80, explore_vs_stay: 10 }))).toBe("shares food, stays home");
    expect(policySentence(policy({}))).toBe("balanced in all things");
    expect(policySentence(null)).toBeNull();
  });

  it("writes taboo, festival, motto and rule as sentences", () => {
    expect(tabooSentence("Wood")).toBe("Will not trade wood");
    expect(tabooSentence("Fish")).toBe("Will not touch fish");
    expect(tabooSentence("RedBerries")).toBe("Will not touch red berries");
    expect(tabooSentence("")).toBeNull();
    expect(festivalSentence("Autumn")).toBe("Celebrates in autumn");
    expect(mottoSentence("Rivers keep the faith")).toBe("Lives by “Rivers keep the faith”");
    expect(mottoSentence("  ")).toBeNull();
    expect(ruleSentence("Ration")).toBe("Its rule: ration the stores");
    expect(ruleSentence("HoldTheLine")).toBe("Its rule: hold the line");
  });

  it("builds the way of life in order and skips what is missing", () => {
    const lines = wayOfLife({
      culture: { motto: "We endure", festival_season: "Winter", taboo: "Stone" },
      policy: policy({ teach_vs_work: 0.9 }),
      rule: "ShareFood",
    });
    expect(lines).toEqual(["Lives by “We endure”", "Teaches the young", "Will not trade stone", "Celebrates in winter", "Its rule: share the stores with all"]);
    expect(wayOfLife({ culture: null, policy: null, rule: null })).toEqual([]);
  });
});

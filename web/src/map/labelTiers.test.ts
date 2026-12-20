import { describe, expect, it } from "vitest";
import { citizenLabelKind, citizenVisibleAtTier, leaderIds } from "./labelTiers";

const plain = { agent: false, leader: false, selected: false };

describe("citizen label tiers", () => {
  it("shows only leader, agent and selected names when zoomed out", () => {
    for (const tier of ["far", "mid"] as const) {
      expect(citizenLabelKind(tier, plain)).toBe("none");
      expect(citizenLabelKind(tier, { ...plain, leader: true })).toBe("leader");
      expect(citizenLabelKind(tier, { ...plain, agent: true })).toBe("agent");
      expect(citizenLabelKind(tier, { ...plain, selected: true })).toBe("selected");
    }
  });

  it("names everyone at settlement zoom", () => {
    expect(citizenLabelKind("near", plain)).toBe("plain");
  });

  it("prefers selected over agent over leader", () => {
    expect(citizenLabelKind("far", { agent: true, leader: true, selected: true })).toBe("selected");
    expect(citizenLabelKind("far", { agent: true, leader: true, selected: false })).toBe("agent");
  });

  it("keeps leaders and agents on the far map while settled crowds fold away", () => {
    expect(citizenVisibleAtTier("far", plain, true)).toBe(false);
    expect(citizenVisibleAtTier("far", plain, false)).toBe(true);
    expect(citizenVisibleAtTier("far", { ...plain, leader: true }, true)).toBe(true);
    expect(citizenVisibleAtTier("mid", plain, true)).toBe(true);
  });

  it("collects leader ids", () => {
    expect([...leaderIds([{ leader: 4 }, { leader: null }, { leader: 9 }])].sort()).toEqual([4, 9]);
  });
});

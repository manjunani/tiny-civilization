import type { Settlement } from "../sim/types";
import type { ZoomTier } from "./geo";

export interface LabelSubject {
  agent: boolean;
  leader: boolean;
  selected: boolean;
}

export type CitizenLabelKind = "none" | "plain" | "agent" | "leader" | "selected";

export function citizenLabelKind(tier: ZoomTier, subject: LabelSubject): CitizenLabelKind {
  if (subject.selected) return "selected";
  if (subject.agent) return "agent";
  if (subject.leader) return "leader";
  return tier === "near" ? "plain" : "none";
}

export function leaderIds(settlements: readonly Pick<Settlement, "leader">[]): Set<number> {
  const leaders = new Set<number>();
  for (const settlement of settlements) if (settlement.leader !== null && settlement.leader !== undefined) leaders.add(settlement.leader);
  return leaders;
}

export function citizenVisibleAtTier(tier: ZoomTier, subject: LabelSubject, inSettlement: boolean): boolean {
  if (tier !== "far") return true;
  return subject.agent || subject.leader || subject.selected || !inSettlement;
}

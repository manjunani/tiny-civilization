import type { OriginMilestone } from "./types";

export interface MilestoneInfo {
  key: string;
  name: string;
  test: string;
  stems: readonly string[];
}

export const MILESTONES: readonly MilestoneInfo[] = [
  { key: "multicellular", name: "Multicellular", test: "20 or more colonies of 4 or more cells last 3 generations", stems: ["multicell", "colonial"] },
  { key: "differentiation", name: "Differentiation", test: "cells of one colony fire different rules", stems: ["different", "specializ", "specialis"] },
  { key: "predation", name: "Predation", test: "a lineage gets a tenth of its food by biting non-kin", stems: ["predat", "hunter"] },
  { key: "land", name: "Land", test: "50 or more live on land for 5 generations", stems: ["land", "shore"] },
  { key: "sex", name: "Sex", test: "3 in 10 births come from mating", stems: ["sex", "mating", "recombin"] },
  { key: "social", name: "Social groups", test: "kin cluster together beyond chance", stems: ["social", "group", "herd", "flock"] },
  { key: "signalling", name: "Signalling", test: "signals they receive change which rules fire", stems: ["signal", "communic"] },
  { key: "structures", name: "Structures", test: "deposited matter lasts and is lived in", stems: ["struct", "build", "reef", "nest"] },
  { key: "mind", name: "Mind", test: "memory use changes behaviour within a lifetime", stems: ["mind", "memory", "learn"] },
];

function compactKind(kind: string): string {
  return kind.toLowerCase().replace(/[^a-z]/g, "");
}

export function milestoneKey(kind: string): string | null {
  const compact = compactKind(kind);
  if (compact.length === 0) return null;
  const exact = MILESTONES.find((entry) => compactKind(entry.key) === compact || compactKind(entry.name) === compact);
  if (exact) return exact.key;
  const byStem = MILESTONES.find((entry) => entry.stems.some((stem) => compact.includes(stem)));
  return byStem ? byStem.key : null;
}

export interface MergedMilestones {
  list: OriginMilestone[];
  added: OriginMilestone[];
}

export function mergeMilestones(known: readonly OriginMilestone[], incoming: readonly OriginMilestone[]): MergedMilestones {
  const seen = new Set(known.map((entry) => milestoneKey(entry.kind) ?? entry.kind));
  const added: OriginMilestone[] = [];
  for (const entry of incoming) {
    const key = milestoneKey(entry.kind) ?? entry.kind;
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(entry);
  }
  if (added.length === 0) return { list: known as OriginMilestone[], added };
  return { list: known.concat(added).sort((a, b) => a.tick - b.tick), added };
}

export function milestoneFor(list: readonly OriginMilestone[], key: string): OriginMilestone | null {
  return list.find((entry) => milestoneKey(entry.kind) === key) ?? null;
}

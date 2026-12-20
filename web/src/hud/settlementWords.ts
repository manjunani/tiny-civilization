import type { Culture, PolicyName, PolicyWeights, Settlement, SettlementRule } from "../sim/types";
import { splitWords } from "../ui/format";

export const POLICY_HIGH = 0.6;
export const POLICY_LOW = 0.4;

const POLICY_WORDS: readonly { name: PolicyName; high: string; low: string }[] = [
  { name: "share_vs_hoard", high: "shares food", low: "hoards food" },
  { name: "research_vs_food", high: "curious", low: "minds the harvest" },
  { name: "teach_vs_work", high: "teaches the young", low: "works before it teaches" },
  { name: "explore_vs_stay", high: "roams far", low: "stays home" },
  { name: "build_vs_gather", high: "builds", low: "gathers" },
];

const RULE_WORDS: Record<SettlementRule, string> = {
  ShareFood: "Its rule: share the stores with all",
  Expand: "Its rule: grow and spread",
  Ration: "Its rule: ration the stores",
};

const ITEM_TABOOS = new Set(["food", "wood", "stone"]);

function normalised(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return value > 1 ? value / 100 : value;
}

export function policyWords(policy: PolicyWeights | null | undefined): string[] {
  if (!policy) return [];
  const words: string[] = [];
  for (const entry of POLICY_WORDS) {
    const value = normalised(policy[entry.name]);
    if (value >= POLICY_HIGH) words.push(entry.high);
    else if (value <= POLICY_LOW) words.push(entry.low);
  }
  return words;
}

export function policySentence(policy: PolicyWeights | null | undefined): string | null {
  if (!policy) return null;
  const words = policyWords(policy);
  return words.length === 0 ? "balanced in all things" : words.join(", ");
}

function lowerWords(value: string): string {
  return splitWords(value).trim().toLowerCase();
}

export function tabooSentence(taboo: string | null | undefined): string | null {
  if (!taboo || taboo.trim().length === 0 || /^none$/i.test(taboo.trim())) return null;
  const word = lowerWords(taboo);
  if (ITEM_TABOOS.has(word)) return `Will not trade ${word}`;
  return `Will not touch ${word}`;
}

export function festivalSentence(season: string | null | undefined): string | null {
  if (!season || season.trim().length === 0) return null;
  return `Celebrates in ${lowerWords(season)}`;
}

export function mottoSentence(motto: string | null | undefined): string | null {
  const text = (motto ?? "").trim().replace(/^["“]|["”]$/g, "");
  return text.length === 0 ? null : `Lives by “${text}”`;
}

export function ruleSentence(rule: SettlementRule | string | null | undefined): string | null {
  if (!rule) return null;
  return RULE_WORDS[rule as SettlementRule] ?? `Its rule: ${lowerWords(rule)}`;
}

export function wayOfLife(settlement: Pick<Settlement, "culture" | "policy" | "rule">): string[] {
  const culture: Culture | null = settlement.culture;
  const policy = policySentence(settlement.policy);
  const lines = [
    mottoSentence(culture?.motto),
    policy ? `${policy.charAt(0).toUpperCase()}${policy.slice(1)}` : null,
    tabooSentence(culture ? String(culture.taboo) : null),
    festivalSentence(culture ? String(culture.festival_season) : null),
    ruleSentence(settlement.rule),
  ];
  return lines.filter((line): line is string => line !== null);
}

export function cultureLines(settlement: Pick<Settlement, "culture" | "policy" | "rule">): string[] {
  const shownAsNotice = Boolean(settlement.culture?.food_taboo);
  const told = (settlement.culture?.lines ?? [])
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !(shownAsNotice && /\btaboo here\b/i.test(line)));
  if (told.length === 0) return wayOfLife(settlement);
  const rule = ruleSentence(settlement.rule);
  return rule ? told.concat(rule) : told;
}

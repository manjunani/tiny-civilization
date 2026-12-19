import { splitWords } from "../ui/format";
import type { TraceRecord } from "./contract";

const CHOICE_PHRASES: Record<string, string> = {
  Eat: "Eating",
  WithdrawFood: "Going to the storehouse",
  Forage: "Foraging",
  Rest: "Resting",
  Shelter: "Seeking shelter",
  Work: "Working",
  Deposit: "Bringing goods to the storehouse",
  Socialise: "Visiting friends",
  Research: "Studying",
  Explore: "Exploring",
  Wander: "Wandering",
  Migrate: "Moving away",
};

const REASON_PHRASES: Record<string, string> = {
  Committed: "sticking with the plan",
  Fallback: "nothing better to do",
  Agent: "an outside agent's call",
  Directive: "following a directive",
};

const FOOD_CHOICES = new Set(["Eat", "WithdrawFood", "Forage"]);

export function choicePhrase(choice: string, goal: string | null = null): string {
  const base = CHOICE_PHRASES[choice] ?? splitWords(choice);
  if (choice === "Work" && goal) return `${base} (${splitWords(goal).toLowerCase()})`;
  return base;
}

export function whyReasons(record: TraceRecord): string[] {
  const reasons: string[] = [];
  if (record.flags.hunger_alarm) reasons.push("hungry");
  if (record.flags.tired_alarm) reasons.push("tired");
  if (record.flags.cold_alarm) reasons.push("cold");
  if (record.flags.night && (record.choice === "Rest" || record.choice === "Shelter")) reasons.push("it is night");
  if (FOOD_CHOICES.has(record.choice) && !record.flags.carrying_food) reasons.push("carrying nothing");
  if (record.choice === "Deposit" && record.flags.carrying_food) reasons.push("carrying food");
  const phrase = REASON_PHRASES[record.reason];
  if (phrase) reasons.push(phrase);
  if (reasons.length === 0 && record.reason === "Rescore") {
    const runnerUp = record.options.find((option) => option.choice !== record.choice);
    reasons.push(runnerUp ? `weighed it over ${choicePhrase(runnerUp.choice).toLowerCase()}` : "weighed the options");
  }
  if (reasons.length === 0 && record.reason === "NeedInterrupt") reasons.push("a need cut in");
  if (record.flags.flip_flop) reasons.push("changed mind again");
  return reasons;
}

export function whyLine(record: TraceRecord | null): string | null {
  if (!record) return null;
  const reasons = whyReasons(record);
  const head = choicePhrase(record.choice, record.goal);
  return reasons.length > 0 ? `${head}: ${reasons.join(", ")}` : head;
}

import type { Goal, Occupation } from "../sim/types";

const GOAL_PHRASES: Record<string, string> = {
  Idle: "taking a moment",
  Wander: "wandering",
  Explore: "exploring new land",
  Gather: "gathering food",
  Eat: "eating",
  Rest: "resting",
  Chop: "chopping wood",
  Mine: "quarrying stone",
  Till: "tilling a field",
  Plant: "planting seed",
  Harvest: "bringing in the harvest",
  Build: "building",
  Deposit: "walking to the storehouse",
  Withdraw: "fetching from the storehouse",
  Socialise: "talking with friends",
  Teach: "teaching",
  Research: "studying",
  Migrate: "migrating",
  GoHome: "heading home",
  MoveTo: "on the move",
  Give: "sharing supplies",
};

export function goalPhrase(goal: Goal | null | undefined): string | null {
  if (goal === null || goal === undefined) return null;
  const type = typeof goal === "string" ? goal : goal.type;
  return GOAL_PHRASES[type] ?? type.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}

const ROLE_WORDS: Record<Occupation, string> = {
  Gatherer: "gatherer",
  Farmer: "farmer",
  Woodcutter: "woodcutter",
  Miner: "miner",
  Builder: "builder",
  Scholar: "scholar",
  Leader: "leader",
  Child: "child",
  Elder: "elder",
  Translator: "translator",
  Priest: "priest",
  Merchant: "merchant",
  Bard: "bard",
  Herder: "herder",
};

export interface SentenceInput {
  name: string;
  age: number;
  occupation: Occupation;
  goal: Goal | null | undefined;
  settlementName: string | null;
  isLeader: boolean;
  alive?: boolean;
}

export function citizenSentence(input: SentenceInput): string {
  const role = ROLE_WORDS[input.occupation] ?? input.occupation.toLowerCase();
  const rolePart = input.isLeader && input.settlementName
    ? `leader of ${input.settlementName}`
    : input.settlementName
      ? `${role} of ${input.settlementName}`
      : role === "child" || role === "elder"
        ? `a ${role}`
        : `a wandering ${role}`;
  const parts = [input.name, String(Math.max(0, Math.floor(input.age))), rolePart];
  if (input.alive === false) return `${parts.join(", ")}, now gone`;
  const doing = goalPhrase(input.goal);
  if (doing) parts.push(doing);
  return parts.join(", ");
}

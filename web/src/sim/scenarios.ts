import type { NetTopic, PolicyName, ScenarioKind, ShockKind } from "./types";

export interface ScenarioInfo {
  kind: ScenarioKind;
  title: string;
  start: string;
  win: string;
  fail: string;
}

export const SCENARIOS: Record<ScenarioKind, ScenarioInfo> = {
  FamineRelief: {
    kind: "FamineRelief",
    title: "Famine relief",
    start: "Starts in drought with blighted fields.",
    win: "No starvation deaths for 2 seasons in a row by year 3.",
    fail: "Population falls below half of the start.",
  },
  ClimateShock: {
    kind: "ClimateShock",
    title: "Climate shock",
    start: "Winters grow longer every year.",
    win: "Population at or above the start and everyone housed at year 6.",
    fail: "A settlement spends two winters with no houses.",
  },
  Pandemic: {
    kind: "Pandemic",
    title: "Pandemic",
    start: "Plague arrives in year 1.",
    win: "Medicine discovered and deaths under 20% by year 5.",
    fail: "Deaths reach 40%.",
  },
  LiteracyDrive: {
    kind: "LiteracyDrive",
    title: "Literacy drive",
    start: "A normal start; the clock is the challenge.",
    win: "Writing known and 60% of adults with a skill of 50 or more by year 8.",
    fail: "The year 8 deadline passes.",
  },
  EnergyTransition: {
    kind: "EnergyTransition",
    title: "Energy transition",
    start: "Wood regrows at half speed.",
    win: "Electricity with forest cover at 70% of the start or more by year 15.",
    fail: "Forest cover drops below 40% of the start.",
  },
  PeaceAndTrade: {
    kind: "PeaceAndTrade",
    title: "Peace and trade",
    start: "Two rival settlements from day one.",
    win: "5 years without conflict deaths and 8 or more trades.",
    fail: "Either settlement is destroyed.",
  },
};

export interface RungInfo {
  rung: number;
  name: string;
  need: string;
}

export const ESCAPE_RUNGS: readonly RungInfo[] = [
  { rung: 1, name: "Literacy", need: "Writing known and a library with 50 records." },
  { rung: 2, name: "Surplus", need: "Food per head twice the need for 4 seasons, 15% of adults Scholars." },
  { rung: 3, name: "Power", need: "Electricity known and a Generator burning 5 wood a day." },
  { rung: 4, name: "Relay", need: "Radio known and a Tower chain linking 2 settlements at peace." },
  { rung: 5, name: "Compute", need: "Computing known and a Machine staffed by 3 masters (70+)." },
  { rung: 6, name: "Uplink", need: "Internet known and the Handshake: 30 days of rungs 3-5 and 10 Net answers applied." },
];

export const SHOCK_LABELS: Record<ShockKind, string> = {
  Plague: "Plague",
  CropFailure: "Crop failure",
  HardWinter: "Hard winter",
};

export const NET_TOPIC_LABELS: Record<NetTopic, string> = {
  Food: "Food",
  Shelter: "Shelter",
  Health: "Health",
  Energy: "Energy",
  Knowledge: "Knowledge",
  Peace: "Peace",
  Purpose: "Purpose",
};

export const POLICY_LABELS: Record<PolicyName, [string, string]> = {
  research_vs_food: ["Food", "Research"],
  share_vs_hoard: ["Hoard", "Share"],
  teach_vs_work: ["Work", "Teach"],
  explore_vs_stay: ["Stay", "Explore"],
  build_vs_gather: ["Gather", "Build"],
};

export const POLICY_ORDER: readonly PolicyName[] = [
  "research_vs_food",
  "share_vs_hoard",
  "teach_vs_work",
  "explore_vs_stay",
  "build_vs_gather",
];

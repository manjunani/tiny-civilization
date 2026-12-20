import type { Cradle, NetTopic, PolicyName, ScenarioKind, ShockKind } from "./types";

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
  IndusFloods: {
    kind: "IndusFloods",
    title: "The Indus floods",
    start: "On the Indus plain, where the river floods every year with rich silt and sometimes ruin.",
    win: "Writing known with no fewer people than at the start, by Year 12.",
    fail: "The population halves, or Year 12 passes.",
  },
  AndesHeights: {
    kind: "AndesHeights",
    title: "The high Andes",
    start: "Thin air, frost on the high fields and steep slopes.",
    win: "A settlement that terraces its fields, with half again as many people, by Year 15.",
    fail: "The population halves, or Year 15 passes.",
  },
  IslandSeafarers: {
    kind: "IslandSeafarers",
    title: "Seafarers or stagnation",
    start: "An island of crowded valleys with the sea all around.",
    win: "Sailing known and a settlement founded 20 tiles from the first camp, by Year 15.",
    fail: "Year 15 passes.",
  },
  TwoRivers: {
    kind: "TwoRivers",
    title: "Two rivers, one floodplain",
    start: "Two towns share one floodplain and one flood.",
    win: "Both towns standing after 10 years, as friends or without a death in battle.",
    fail: "Either town is destroyed.",
  },
  BronzeCollapse: {
    kind: "BronzeCollapse",
    title: "The bronze collapse",
    start: "In Year 4 the bronze trade collapses: caravans stop and friends become rivals.",
    win: "Bronze and Writing both still known after 12 years.",
    fail: "Bronze is forgotten everywhere, or the population halves.",
  },
  StatueIsland: {
    kind: "StatueIsland",
    title: "The island of statues",
    start: "Every town wants its monument, and monuments eat timber.",
    win: "After 20 years, no fewer people and half the forest standing.",
    fail: "The forest falls below a quarter, or the population halves.",
  },
};

export const EARTH_SCENARIOS: ReadonlySet<ScenarioKind> = new Set<ScenarioKind>([
  "IndusFloods",
  "AndesHeights",
  "IslandSeafarers",
  "TwoRivers",
  "BronzeCollapse",
  "StatueIsland",
]);

export const SCENARIO_QUESTIONS: Partial<Record<ScenarioKind, string>> = {
  IndusFloods: "The river floods every year, leaving rich silt and sometimes ruin. Will the Indus people learn to write before Year 12?",
  AndesHeights: "Thin air, frost and steep slopes. Can a mountain people learn to terrace and feed a city by Year 15?",
  IslandSeafarers: "An island of crowded valleys. Will they take to the sea and settle far away, or stay and stagnate?",
  TwoRivers: "Two towns share one floodplain and one flood. Will they share the water, or fight for it?",
  BronzeCollapse: "In Year 4 the bronze trade collapses: caravans stop and friends become rivals. Who keeps their knowledge?",
  StatueIsland: "Every town wants its monument, and monuments eat timber. Will the island keep its forests?",
};

export const CRADLE_QUESTIONS: Record<Cradle, string> = {
  EastAfrica: "Out of the rift: will they stay by the lakes, or walk out across the world?",
  Nile: "The river floods on time every year. Will its people learn to count the days?",
  TwoRivers: "Two rivers and little rain: will they dig canals together, or fight over the water?",
  Indus: "Floods give and take. Will the Indus people write before they forget?",
  YellowRiver: "The yellow river changes its course. Will they tame it, or follow it?",
  NigerBend: "Gold and salt meet at the bend. Will trade make them rich, or make them rivals?",
  Mesoamerica: "Maize and highlands and no beasts to pull a plough: how far can hands alone carry them?",
  Andes: "Thin air and steep slopes: can a mountain people feed a city?",
  NewGuinea: "An island of valleys: will they take to the sea, or stay and stagnate?",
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

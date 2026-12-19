import type { CitizenDetail, Controller, EraSummary, Genome, Goal, GridPoint, NetAnswer, Personality } from "../sim/types";

export function splitWords(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ");
}

export function formatGoal(goal: Goal | null | undefined): string {
  if (goal === null || goal === undefined) return "None";
  if (typeof goal === "string") return splitWords(goal);
  const extras = Object.entries(goal)
    .filter(([key]) => key !== "type")
    .map(([key, value]) => `${key} ${typeof value === "object" ? JSON.stringify(value) : String(value)}`);
  return extras.length > 0 ? `${splitWords(goal.type)} (${extras.join(", ")})` : splitWords(goal.type);
}

function controllerType(controller: Controller | null | undefined): string {
  if (!controller) return "Rule";
  if (typeof controller === "string") return controller;
  if ("type" in controller && typeof controller.type === "string") return controller.type;
  return Object.keys(controller)[0] ?? "Rule";
}

export function controllerAgentId(controller: Controller | null | undefined): number | null {
  if (!controller || typeof controller === "string" || controllerType(controller) !== "Agent") return null;
  const fields = controller as Record<string, unknown>;
  const candidate = fields.agent_id ?? fields.id ?? fields.Agent;
  return typeof candidate === "number" ? candidate : null;
}

export function isAgentControlled(detail: CitizenDetail): boolean {
  return controllerType(detail.controller) === "Agent";
}

export function controllerLabel(controller: Controller | null | undefined): string {
  if (controllerType(controller) !== "Agent") return "Rule AI";
  const agentId = controllerAgentId(controller);
  return agentId === null ? "Outside agent" : `Outside agent #${agentId}`;
}

export function gridPoint(point: GridPoint | null | undefined): { x: number; y: number } | null {
  if (!point) return null;
  return Array.isArray(point) ? { x: point[0], y: point[1] } : point;
}

export function citizenPosition(detail: CitizenDetail): { x: number; y: number } | null {
  if (typeof detail.x === "number" && typeof detail.y === "number") return { x: detail.x, y: detail.y };
  return gridPoint(detail.position);
}

export function warmthValue(detail: CitizenDetail): number | null {
  if (typeof detail.warmth === "number") return detail.warmth;
  if (typeof detail.shelter === "number") return detail.shelter;
  if (typeof detail.shelter === "boolean") return detail.shelter ? 100 : 0;
  return null;
}

const integerFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export function formatInteger(value: number): string {
  return integerFormat.format(value);
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

export type Rating = "good" | "watch" | "bad";

export function ratingFor(goodness: number): Rating {
  if (goodness >= 70) return "good";
  if (goodness >= 40) return "watch";
  return "bad";
}

export function personalityPercent(value: number): number {
  return clampPercent(value <= 1 ? value * 100 : value);
}

export type AnswerState = { kind: "open" } | { kind: "agent"; agentId: number | null } | { kind: "oracle" } | { kind: "answered"; label: string };

export function describeAnswer(answered: NetAnswer | undefined, answeredBy: number | null = null): AnswerState {
  if (answered === null || answered === undefined || answered === false) return { kind: "open" };
  if (answered === true) return answeredBy === null ? { kind: "oracle" } : { kind: "agent", agentId: answeredBy };
  if (typeof answered === "number") return { kind: "agent", agentId: answered };
  if (typeof answered === "string") {
    if (/oracle/i.test(answered)) return { kind: "oracle" };
    if (/^agent/i.test(answered)) {
      const digits = answered.match(/\d+/);
      return { kind: "agent", agentId: digits ? Number(digits[0]) : null };
    }
    return { kind: "answered", label: splitWords(answered) };
  }
  const fields = answered as Record<string, unknown>;
  const type = typeof fields.type === "string" ? fields.type : (Object.keys(fields)[0] ?? "");
  if (/oracle/i.test(type)) return { kind: "oracle" };
  if (/agent/i.test(type)) {
    const candidate = fields.agent_id ?? fields.id ?? fields.Agent;
    return { kind: "agent", agentId: typeof candidate === "number" ? candidate : null };
  }
  return { kind: "answered", label: splitWords(type || "Answered") };
}

export function answerLabel(state: AnswerState): string {
  switch (state.kind) {
    case "open":
      return "Open";
    case "agent":
      return state.agentId === null ? "Answered by an agent" : `Answered by agent #${state.agentId}`;
    case "oracle":
      return "Answered by the oracle";
    case "answered":
      return state.label;
  }
}

export const TRAIT_ORDER: readonly (keyof Personality)[] = ["sociability", "ambition", "curiosity", "aggression", "generosity"];

export function genomeTraits(genome: Genome): { name: keyof Personality; value: number }[] {
  const traits = genome.traits;
  if (Array.isArray(traits)) {
    return TRAIT_ORDER.map((name, index) => ({ name, value: traits[index] ?? 0 }));
  }
  return TRAIT_ORDER.map((name) => ({ name, value: traits[name] ?? 0 }));
}

export interface SummaryFact {
  label: string;
  value: string;
}

const SUMMARY_LABELS: Record<string, string> = {
  era: "Era",
  population_peak: "Population peak",
  techs: "Technologies",
  technologies: "Technologies",
  deaths: "Deaths",
  births: "Births",
  settlements: "Settlements",
};

export function eraSummaryFacts(summary: EraSummary | null | undefined): { text: string | null; facts: SummaryFact[] } {
  if (summary === null || summary === undefined) return { text: null, facts: [] };
  if (typeof summary === "string") return { text: summary, facts: [] };
  const facts: SummaryFact[] = [];
  for (const [key, value] of Object.entries(summary)) {
    const label = SUMMARY_LABELS[key] ?? splitWords(key.charAt(0).toUpperCase() + key.slice(1));
    if (typeof value === "number") facts.push({ label, value: formatInteger(value) });
    else if (typeof value === "string") facts.push({ label, value: splitWords(value) });
    else if (Array.isArray(value)) facts.push({ label, value: value.length === 0 ? "none" : value.map(String).join(", ") });
  }
  return { text: null, facts };
}

export function ticksToYears(ticks: number, ticksPerYear: number): string {
  return (ticks / ticksPerYear).toFixed(1);
}

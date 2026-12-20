import { ESCAPE_RUNGS } from "../sim/scenarios";
import type { CivEvent, Frame } from "../sim/types";
import { ladderView, type LadderView } from "./layout";

export interface TickerItem {
  label: string;
  value: string;
}

export interface FollowFacts {
  id: number;
  name: string;
  detail: string;
}

export interface OverlayFacts {
  title: string;
  when: string;
  ticker: TickerItem[];
  headline: string | null;
  ladder: LadderView;
  agents: number;
  follow: FollowFacts | null;
}

export interface FactsInput {
  frame: Frame | null;
  mode: "local" | "live";
  seed: number;
  names: Readonly<Record<number, string>>;
  events: readonly CivEvent[];
  selectedId: number | null;
  following: boolean;
}

const HEADLINE_SKIP = new Set(["Season", "WeatherChange", "Influence"]);

function groupDigits(value: number): string {
  const rounded = Math.round(Number.isFinite(value) ? value : 0);
  return rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function count(value: number, one: string, many: string): string {
  return `${groupDigits(value)} ${value === 1 ? one : many}`;
}

function largestSettlement(frame: Frame): string | null {
  let best: Frame["settlements"][number] | null = null;
  for (const settlement of frame.settlements) if (!best || settlement.population > best.population) best = settlement;
  return best?.name ?? null;
}

function headlineOf(events: readonly CivEvent[]): string | null {
  for (let index = events.length - 1; index >= 0 && index >= events.length - 40; index -= 1) {
    const event = events[index] as CivEvent;
    if (HEADLINE_SKIP.has(String(event.kind))) continue;
    const text = event.text.trim();
    if (text.length > 0) return text;
  }
  return null;
}

export function agentsPresent(frame: Frame | null): number {
  if (!frame) return 0;
  const flagged = frame.citizens.reduce((total, citizen) => total + (citizen.agent && !citizen.dormant ? 1 : 0), 0);
  return Math.max(frame.stats.agents ?? 0, flagged);
}

function followFacts(input: FactsInput): FollowFacts | null {
  if (!input.following || input.selectedId === null || !input.frame) return null;
  const citizen = input.frame.citizens.find((entry) => entry.id === input.selectedId);
  if (!citizen) return null;
  const name = citizen.name ?? input.names[citizen.id] ?? `Citizen #${citizen.id}`;
  const settlement = citizen.settlement === null ? null : input.frame.settlements.find((entry) => entry.id === citizen.settlement);
  const role = citizen.agent ? `${citizen.occupation.toLowerCase()}, outside agent` : citizen.occupation.toLowerCase();
  const detail = settlement ? `${role} of ${settlement.name}` : `wandering ${role}`;
  return { id: citizen.id, name, detail: `${Math.floor(citizen.age)}, ${detail}` };
}

export function overlayFacts(input: FactsInput): OverlayFacts {
  const frame = input.frame;
  const ladder = ladderView(frame?.stats.escape_rung ?? 0, ESCAPE_RUNGS);
  if (!frame) {
    return { title: "Tiny Civilization", when: "", ticker: [], headline: null, ladder, agents: 0, follow: null };
  }
  const place = largestSettlement(frame);
  const title = place ?? (input.mode === "live" ? "A shared world" : `World ${input.seed}`);
  const when = `Year ${Math.max(1, Math.floor(frame.year))} · ${frame.season} · ${String(frame.stats.era)} era`;
  const ticker: TickerItem[] = [
    { label: "people", value: groupDigits(frame.stats.population) },
    { label: "food", value: groupDigits(frame.stats.food_total) },
    { label: frame.settlements.length === 1 ? "settlement" : "settlements", value: groupDigits(frame.settlements.length) },
    { label: "born · died", value: `${groupDigits(frame.stats.births)} · ${groupDigits(frame.stats.deaths)}` },
  ];
  return { title, when, ticker, headline: headlineOf(input.events), ladder, agents: agentsPresent(frame), follow: followFacts(input) };
}

export function agentBugText(agents: number): string {
  return agents > 0 ? `${count(agents, "agent", "agents")} here` : "";
}

export function fileStem(mode: "local" | "live", seed: number, frame: Frame | null): string {
  const year = frame ? Math.max(1, Math.floor(frame.year)) : 1;
  return `tiny-civilization-${mode === "live" ? "live" : seed}-y${year}`;
}

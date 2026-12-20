import { ESCAPE_RUNGS } from "../sim/scenarios";
import type { ChronicleEntry } from "../sim/types";
import { joinNames, plural } from "../ui/plural";
import { humanizeTitle, yearOfTick } from "./chronicleText";

export interface RecapWorld {
  tick: number;
  era: string;
  population: number;
  rung: number;
  settlements: readonly { name: string; population: number }[];
}

export interface Recap {
  title: string;
  lines: string[];
  chronicle: ChronicleEntry[];
}

const MAX_LINES = 3;
const MAX_LINE_CHARS = 160;
const MAX_NAMED_SETTLEMENTS = 3;

function clip(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > MAX_LINE_CHARS ? `${flat.slice(0, MAX_LINE_CHARS - 1)}…` : flat;
}

export function serverRecapLines(body: unknown): string[] | null {
  const pick = (value: unknown): unknown => {
    if (Array.isArray(value)) return value;
    if (typeof value === "object" && value !== null) {
      const record = value as Record<string, unknown>;
      return record.lines ?? record.recap ?? (typeof record.text === "string" ? record.text.split(/\n+/) : null);
    }
    return typeof value === "string" ? value.split(/\n+/) : null;
  };
  const raw = pick(body);
  if (!Array.isArray(raw)) return null;
  const lines = raw.filter((line): line is string => typeof line === "string" && line.trim().length > 0).map(clip);
  return lines.length > 0 ? lines.slice(0, MAX_LINES) : null;
}

function largestSettlement(world: RecapWorld): string | null {
  let best: RecapWorld["settlements"][number] | null = null;
  for (const settlement of world.settlements) if (!best || settlement.population > best.population) best = settlement;
  return best?.name ?? null;
}

function situationLine(world: RecapWorld): string {
  const year = yearOfTick(world.tick);
  const named = world.settlements
    .slice()
    .sort((a, b) => b.population - a.population)
    .slice(0, MAX_NAMED_SETTLEMENTS)
    .map((settlement) => settlement.name);
  const others = world.settlements.length - named.length;
  const where = named.length === 0 ? "with no settlement yet" : `in ${joinNames(others > 0 ? [...named, plural(others, "more settlement")] : named)}`;
  return `Year ${year}. ${world.era} era. ${plural(world.population, "person", "people")} ${where}.`;
}

function storyLine(chronicle: readonly ChronicleEntry[]): string | null {
  const recent = chronicle
    .slice()
    .sort((a, b) => b.tick - a.tick)
    .slice(0, 2)
    .reverse()
    .map((entry) => {
      const body = entry.text.trim().length > 0 ? entry.text.trim().replace(/\.$/, "") : humanizeTitle(entry.title);
      return `Year ${yearOfTick(entry.tick)}: ${body}.`;
    });
  return recent.length > 0 ? clip(recent.join(" ")) : null;
}

function ladderLine(rung: number): string {
  const reached = ESCAPE_RUNGS.find((entry) => entry.rung === rung);
  const next = ESCAPE_RUNGS.find((entry) => entry.rung === rung + 1);
  if (!reached) return next ? `Escape Ladder: no rung yet; next is ${next.name}.` : "Escape Ladder: no rung yet.";
  return next ? `Escape Ladder: rung ${rung} of 6 (${reached.name}); next is ${next.name}.` : `Escape Ladder: all 6 rungs reached.`;
}

export function buildRecap(world: RecapWorld, chronicle: readonly ChronicleEntry[], serverLines: readonly string[] | null = null): Recap {
  const place = largestSettlement(world);
  const title = place ? `Previously on ${place}` : "Previously in this world";
  const kept = chronicle.slice();
  if (serverLines && serverLines.length > 0) return { title, lines: serverLines.slice(0, MAX_LINES).map(clip), chronicle: kept };
  const lines = [situationLine(world), storyLine(chronicle), ladderLine(world.rung)].filter((line): line is string => line !== null);
  return { title, lines: lines.slice(0, MAX_LINES), chronicle: kept };
}

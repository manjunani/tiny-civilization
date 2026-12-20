import { hasLocation } from "../sim/eventTiers";
import type { ChronicleEntry, CivEvent } from "../sim/types";

const TICKS_PER_DAY = 24;
const DEFAULT_TICKS_PER_YEAR = 720;

export interface ChronicleRow {
  key: string;
  tick: number;
  year: number;
  era: string;
  title: string;
  text: string;
}

export function humanizeTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed.length === 0 || /\s/.test(trimmed)) return trimmed;
  const words = trimmed.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(" ");
  return words.map((word, index) => (index === 0 ? word : word.toLowerCase())).join(" ");
}

export function yearOfTick(tick: number, ticksPerYear: number = DEFAULT_TICKS_PER_YEAR): number {
  const perYear = ticksPerYear > 0 ? ticksPerYear : DEFAULT_TICKS_PER_YEAR;
  return Math.floor(Math.max(0, tick) / perYear) + 1;
}

export function dayOfTick(tick: number, ticksPerYear: number = DEFAULT_TICKS_PER_YEAR): number {
  const perYear = ticksPerYear > 0 ? ticksPerYear : DEFAULT_TICKS_PER_YEAR;
  return Math.floor((Math.max(0, tick) % perYear) / TICKS_PER_DAY) + 1;
}

export function chronicleRows(entries: readonly ChronicleEntry[], ticksPerYear: number = DEFAULT_TICKS_PER_YEAR): ChronicleRow[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.tick - a.entry.tick || b.index - a.index)
    .map(({ entry, index }) => ({
      key: `${entry.tick}:${index}`,
      tick: entry.tick,
      year: yearOfTick(entry.tick, ticksPerYear),
      era: String(entry.era || "Unknown"),
      title: humanizeTitle(entry.title),
      text: entry.text.trim(),
    }));
}

export function latestChronicleLine(entries: readonly ChronicleEntry[], ticksPerYear: number = DEFAULT_TICKS_PER_YEAR): string | null {
  const newest = chronicleRows(entries, ticksPerYear)[0];
  if (!newest) return null;
  const body = newest.text.length > 0 ? newest.text : newest.title;
  return `Year ${newest.year}: ${body}`;
}

export const CHRONICLE_MATCH_TICKS = 72;
const MIN_WORD_LENGTH = 4;

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= MIN_WORD_LENGTH),
  );
}

function overlap(a: Set<string>, b: Set<string>): number {
  let count = 0;
  for (const word of a) if (b.has(word)) count += 1;
  return count;
}

export function matchChronicleEvent(
  entry: Pick<ChronicleEntry, "tick" | "title" | "text">,
  events: readonly CivEvent[],
  maxTicks: number = CHRONICLE_MATCH_TICKS,
): CivEvent | null {
  const wanted = words(`${humanizeTitle(entry.title)} ${entry.title} ${entry.text}`);
  let best: CivEvent | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const event of events) {
    const gap = Math.abs(event.tick - entry.tick);
    if (gap > maxTicks || !hasLocation(event)) continue;
    const shared = overlap(wanted, words(`${event.kind} ${event.text}`));
    if (shared === 0 && gap > 0) continue;
    const score = shared * 10 - gap / maxTicks;
    if (score > bestScore) {
      best = event;
      bestScore = score;
    }
  }
  return best;
}

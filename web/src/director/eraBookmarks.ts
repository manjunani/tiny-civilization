import { hasLocation } from "../sim/eventTiers";
import { ERAS, type ChronicleEntry, type CivEvent } from "../sim/types";
import { humanizeTitle, matchChronicleEvent, yearOfTick } from "../story/chronicleText";

export interface EraBookmark {
  era: string;
  tick: number;
  year: number;
  title: string;
  text: string;
  x: number | null;
  y: number | null;
  citizen: number | null;
}

function eraName(value: unknown): string {
  const text = String(value ?? "").trim();
  const known = ERAS.find((era) => text === era || text.startsWith(era));
  return known ?? text;
}

function eraRank(era: string): number {
  const index = (ERAS as readonly string[]).indexOf(era);
  return index < 0 ? ERAS.length : index;
}

function eraOfEvent(event: CivEvent): string | null {
  if (event.kind !== "EraReached") return null;
  const summary = event.summary;
  if (summary && typeof summary === "object" && typeof summary.era === "string") return eraName(summary.era);
  const named = ERAS.find((era) => new RegExp(`\\b${era}\\b`).test(event.text));
  return named ?? null;
}

function nearestLocated(events: readonly CivEvent[], tick: number, maxTicks: number): CivEvent | null {
  let best: CivEvent | null = null;
  for (const event of events) {
    if (!hasLocation(event) || Math.abs(event.tick - tick) > maxTicks) continue;
    if (!best || Math.abs(event.tick - tick) < Math.abs(best.tick - tick)) best = event;
  }
  return best;
}

export function eraBookmarks(chronicle: readonly ChronicleEntry[], events: readonly CivEvent[], maxTicks = 72): EraBookmark[] {
  const firstEntry = new Map<string, ChronicleEntry>();
  for (const entry of chronicle) {
    const era = eraName(entry.era);
    if (era.length === 0) continue;
    const known = firstEntry.get(era);
    if (!known || entry.tick < known.tick) firstEntry.set(era, entry);
  }
  const reached = new Map<string, CivEvent>();
  for (const event of events) {
    const era = eraOfEvent(event);
    if (era === null) continue;
    const known = reached.get(era);
    if (!known || event.tick < known.tick) reached.set(era, event);
  }
  const eras = new Set<string>([...firstEntry.keys(), ...reached.keys()]);
  const bookmarks: EraBookmark[] = [];
  for (const era of eras) {
    const entry = firstEntry.get(era) ?? null;
    const marker = reached.get(era) ?? null;
    const tick = marker?.tick ?? entry?.tick ?? 0;
    const place =
      (marker && hasLocation(marker) ? marker : null) ??
      (entry ? matchChronicleEvent(entry, events, maxTicks) : null) ??
      nearestLocated(events, tick, maxTicks);
    const title = entry ? humanizeTitle(entry.title) : `The ${era} era`;
    const text = entry && entry.text.trim().length > 0 ? entry.text.trim() : (marker?.text ?? "");
    bookmarks.push({
      era,
      tick,
      year: yearOfTick(tick),
      title,
      text,
      x: place ? place.x : null,
      y: place ? place.y : null,
      citizen: place?.citizens[0] ?? null,
    });
  }
  return bookmarks.sort((a, b) => a.tick - b.tick || eraRank(a.era) - eraRank(b.era));
}

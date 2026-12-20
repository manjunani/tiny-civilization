import { mergeContact } from "../story/contact";
import { mergeColdFrames } from "./coldLists";
import type { CivEvent, Frame, TileChange } from "./types";

export const EVENT_LOG_CAP = 1000;

function keepLast<T>(items: T[], cap: number): T[] {
  return items.length > cap ? items.slice(items.length - cap) : items;
}

export function mergeEvents(
  older: readonly CivEvent[],
  newer: readonly CivEvent[],
  cap: number = EVENT_LOG_CAP,
): CivEvent[] {
  if (older.length === 0) return keepLast(newer.slice(), cap);
  if (newer.length === 0) return keepLast(older.slice(), cap);
  const seen = new Set<number>();
  const merged: CivEvent[] = [];
  for (const event of older) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    merged.push(event);
  }
  for (const event of newer) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    merged.push(event);
  }
  return keepLast(merged, cap);
}

export function mergeTileChanges(older: readonly TileChange[], newer: readonly TileChange[]): TileChange[] {
  if (older.length === 0) return newer.slice();
  if (newer.length === 0) return older.slice();
  const latestByTile = new Map<string, TileChange>();
  for (const change of older) {
    const key = `${change.x},${change.y}`;
    latestByTile.delete(key);
    latestByTile.set(key, change);
  }
  for (const change of newer) {
    const key = `${change.x},${change.y}`;
    latestByTile.delete(key);
    latestByTile.set(key, change);
  }
  return Array.from(latestByTile.values());
}

export function mergeFrames(older: Frame, newer: Frame): Frame {
  return {
    ...newer,
    events: mergeEvents(older.events, newer.events, EVENT_LOG_CAP),
    tile_changes: mergeTileChanges(older.tile_changes, newer.tile_changes),
    contact: older.contact || newer.contact ? mergeContact(older.contact ?? [], newer.contact ?? []) : undefined,
    ...mergeColdFrames(older, newer),
  };
}

export function appendToEventLog(log: readonly CivEvent[], incoming: readonly CivEvent[], cap: number): CivEvent[] {
  if (incoming.length === 0) return log as CivEvent[];
  const lastKnownId = log.length > 0 ? (log[log.length - 1] as CivEvent).id : Number.NEGATIVE_INFINITY;
  const fresh = incoming.filter((event) => event.id > lastKnownId);
  if (fresh.length === 0) return log as CivEvent[];
  fresh.sort((a, b) => a.id - b.id);
  const unique = fresh.filter((event, index) => index === 0 || (fresh[index - 1] as CivEvent).id !== event.id);
  const combined = log.concat(unique);
  return combined.length > cap ? combined.slice(combined.length - cap) : combined;
}

export const WITHDRAWN_WORDS = "(words withdrawn)";
const SPOKEN_KINDS: ReadonlySet<CivEvent["kind"]> = new Set(["AgentSaid", "Enlightenment"]);
const QUOTING_KINDS: ReadonlySet<CivEvent["kind"]> = new Set([
  "DiaryFound",
  "Reading",
  "NetCeremony",
  "DoctrineRetold",
  "AgentsTalked",
  "InstitutionFounded",
]);
const QUOTED = /"[^"]*"|“[^”]*”/g;

function withdrawText(text: string): string {
  if (text.endsWith(WITHDRAWN_WORDS)) return text;
  const split = text.indexOf(": ");
  return split < 0 ? WITHDRAWN_WORDS : text.slice(0, split + 2) + WITHDRAWN_WORDS;
}

export function withdrawQuotes(text: string): string {
  return text.replace(QUOTED, `"${WITHDRAWN_WORDS}"`);
}

function withdrawnEvent(event: CivEvent, departed: ReadonlySet<number>): string {
  const speaker = event.citizens[0];
  if (SPOKEN_KINDS.has(event.kind)) return speaker !== undefined && departed.has(speaker) ? withdrawText(event.text) : event.text;
  if (QUOTING_KINDS.has(event.kind) && event.citizens.some((id) => departed.has(id))) return withdrawQuotes(event.text);
  return event.text;
}

export function withdrawDepartedWords(log: readonly CivEvent[], fresh: readonly CivEvent[]): CivEvent[] {
  const departed = new Set<number>();
  for (const event of fresh) {
    const citizenId = event.citizens[0];
    if (event.kind === "AgentLeft" && citizenId !== undefined) departed.add(citizenId);
  }
  if (departed.size === 0) return log as CivEvent[];
  let changed = false;
  const next = log.map((event) => {
    const text = withdrawnEvent(event, departed);
    if (text === event.text) return event;
    changed = true;
    return { ...event, text };
  });
  return changed ? next : (log as CivEvent[]);
}

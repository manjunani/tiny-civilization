import type { CivEvent } from "../sim/types";

export const TICKS_PER_YEAR = 720;
export const BEATS_SHOWN = 3;

export interface Beat {
  id: number;
  tick: number;
  year: number;
  kind: string;
  label: string;
  text: string;
}

export function yearOf(tick: number): number {
  return Math.floor(Math.max(0, tick) / TICKS_PER_YEAR) + 1;
}

export function humanizeKind(kind: string): string {
  const words = kind.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(" ");
  return words.map((word, index) => (index === 0 ? word : word.toLowerCase())).join(" ");
}

export function beatsFor(events: readonly CivEvent[], id: number, limit: number = BEATS_SHOWN): Beat[] {
  const beats: Beat[] = [];
  for (let index = events.length - 1; index >= 0 && beats.length < limit; index -= 1) {
    const event = events[index] as CivEvent;
    if (!event.citizens.includes(id)) continue;
    beats.push({ id: event.id, tick: event.tick, year: yearOf(event.tick), kind: event.kind, label: humanizeKind(event.kind), text: event.text });
  }
  return beats;
}

export function isNewBeat(beat: Beat, sinceEventId: number): boolean {
  return beat.id > sinceEventId;
}

export function lastEventId(events: readonly CivEvent[]): number {
  const last = events[events.length - 1];
  return last ? last.id : Number.NEGATIVE_INFINITY;
}

export function deathOf(events: readonly CivEvent[], id: number): CivEvent | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index] as CivEvent;
    if (event.kind === "Death" && event.citizens[0] === id) return event;
  }
  return null;
}

export function endingLine(death: CivEvent | null, lastSeenTick: number): string {
  return `Their story ended in Year ${yearOf(death ? death.tick : lastSeenTick)}.`;
}

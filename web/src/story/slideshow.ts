import type { ChronicleEntry } from "../sim/types";
import { humanizeTitle, yearOfTick } from "./chronicleText";

export const SLIDESHOW_MS = 15_000;
export const MAX_ARC_SLIDES = 4;
export const MIN_ARC_SLIDES = 2;
export const ENTRIES_PER_SLIDE = 3;
const MAX_ARC_ENTRIES = MAX_ARC_SLIDES * ENTRIES_PER_SLIDE;
const MAX_LINE_CHARS = 140;

export interface Slide {
  key: string;
  heading: string;
  lines: string[];
}

export interface RecapLike {
  title: string;
  lines: readonly string[];
}

function clip(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > MAX_LINE_CHARS ? `${flat.slice(0, MAX_LINE_CHARS - 1)}…` : flat;
}

function entryLine(entry: ChronicleEntry): string {
  const body = entry.text.trim().length > 0 ? entry.text.trim() : humanizeTitle(entry.title);
  return clip(body);
}

function yearsHeading(entries: readonly ChronicleEntry[]): string {
  const first = yearOfTick((entries[0] as ChronicleEntry).tick);
  const last = yearOfTick((entries[entries.length - 1] as ChronicleEntry).tick);
  return first === last ? `Year ${first}` : `Years ${first} to ${last}`;
}

export function chunkCount(entries: number): number {
  if (entries <= 0) return 0;
  if (entries <= ENTRIES_PER_SLIDE) return entries >= MIN_ARC_SLIDES ? MIN_ARC_SLIDES : 1;
  return Math.min(MAX_ARC_SLIDES, Math.ceil(entries / ENTRIES_PER_SLIDE));
}

export function arcSlides(chronicle: readonly ChronicleEntry[]): Slide[] {
  const latest = chronicle
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => a.entry.tick - b.entry.tick || a.index - b.index)
    .map(({ entry }) => entry)
    .slice(-MAX_ARC_ENTRIES);
  const slides = chunkCount(latest.length);
  if (slides === 0) return [];
  const size = Math.ceil(latest.length / slides);
  const result: Slide[] = [];
  for (let start = 0; start < latest.length; start += size) {
    const group = latest.slice(start, start + size);
    result.push({ key: `arc:${(group[0] as ChronicleEntry).tick}:${start}`, heading: yearsHeading(group), lines: group.map(entryLine) });
  }
  return result;
}

export function buildSlides(recap: RecapLike, chronicle: readonly ChronicleEntry[]): Slide[] {
  const opening: Slide = { key: "recap", heading: recap.title, lines: recap.lines.slice() };
  return [opening, ...arcSlides(chronicle)];
}

export function slideDuration(count: number, totalMs: number = SLIDESHOW_MS): number {
  return count > 0 ? totalMs / count : totalMs;
}

export function slideAt(elapsedMs: number, count: number, totalMs: number = SLIDESHOW_MS): number {
  if (count <= 0) return 0;
  const index = Math.floor(Math.max(0, elapsedMs) / slideDuration(count, totalMs));
  return Math.min(count - 1, index);
}

export function slideProgress(elapsedMs: number, count: number, totalMs: number = SLIDESHOW_MS): number {
  if (count <= 0) return 1;
  const duration = slideDuration(count, totalMs);
  const index = slideAt(elapsedMs, count, totalMs);
  return Math.min(1, Math.max(0, (Math.max(0, elapsedMs) - index * duration) / duration));
}

export function showProgress(elapsedMs: number, totalMs: number = SLIDESHOW_MS): number {
  return Math.min(1, Math.max(0, elapsedMs / totalMs));
}

export function slideStart(index: number, count: number, totalMs: number = SLIDESHOW_MS): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, index)) * slideDuration(count, totalMs);
}

export function showEnded(elapsedMs: number, totalMs: number = SLIDESHOW_MS): boolean {
  return elapsedMs >= totalMs;
}

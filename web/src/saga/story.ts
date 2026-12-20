import {
  STORY_ARC_KINDS,
  STORY_ENTITY_KINDS,
  type Annal,
  type CitizenSummary,
  type CivEvent,
  type House,
  type Settlement,
  type StoryArc,
  type StoryArcKind,
  type StoryChapter,
  type StoryEntity,
  type StoryEntityKind,
  type StoryEra,
  type WorldStory,
} from "../sim/types";
import { isRecord, plainText } from "./normalize";

export const STORY_CAPS = {
  arcs: 24,
  chapters: 10,
  entities: 8,
  annals: 120,
  annalLines: 4,
  eras: 12,
} as const;

const TITLE_CHARS = 120;
const TEXT_CHARS = 600;
const LINE_CHARS = 400;

function whole(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): T | null {
  return typeof value === "string" && (options as readonly string[]).includes(value) ? (value as T) : null;
}

function cleanText(value: unknown, limit: number): string {
  return plainText(value, limit).replace(/[\p{Cf}\u2028\u2029]/gu, "").replace(/\s+/g, " ").trim();
}

function readEntity(raw: unknown): StoryEntity | null {
  if (!isRecord(raw)) return null;
  const kind = oneOf<StoryEntityKind>(raw.kind, STORY_ENTITY_KINDS);
  const id = whole(raw.id);
  return kind === null || id === null ? null : { kind, id };
}

function readChapter(raw: unknown): StoryChapter | null {
  if (!isRecord(raw)) return null;
  const text = cleanText(raw.text, TEXT_CHARS);
  if (text.length === 0) return null;
  const callback = cleanText(raw.callback, LINE_CHARS);
  return { year: whole(raw.year) ?? 0, event: whole(raw.event) ?? 0, text, callback: callback.length > 0 ? callback : null };
}

function readArc(raw: unknown): StoryArc | null {
  if (!isRecord(raw)) return null;
  const id = whole(raw.id);
  const kind = oneOf<StoryArcKind>(raw.kind, STORY_ARC_KINDS);
  const title = cleanText(raw.title, TITLE_CHARS);
  if (id === null || kind === null || title.length === 0) return null;
  const chapters: StoryChapter[] = [];
  if (Array.isArray(raw.chapters)) {
    for (const entry of raw.chapters) {
      const chapter = readChapter(entry);
      if (chapter !== null) chapters.push(chapter);
      if (chapters.length >= STORY_CAPS.chapters) break;
    }
  }
  const entities: StoryEntity[] = [];
  if (Array.isArray(raw.entities)) {
    for (const entry of raw.entities) {
      const entity = readEntity(entry);
      if (entity !== null) entities.push(entity);
      if (entities.length >= STORY_CAPS.entities) break;
    }
  }
  const ended = whole(raw.ended_year);
  return {
    id,
    kind,
    title,
    status: raw.status === "Closed" ? "Closed" : "Open",
    began_year: whole(raw.began_year) ?? 0,
    ended_year: ended !== null && ended > 0 ? ended : null,
    entities,
    chapters,
    summary: cleanText(raw.summary, TEXT_CHARS),
  };
}

function readAnnal(raw: unknown): Annal | null {
  if (!isRecord(raw)) return null;
  const year = whole(raw.year);
  if (year === null) return null;
  const lines: string[] = [];
  if (Array.isArray(raw.lines)) {
    for (const entry of raw.lines) {
      const line = cleanText(entry, LINE_CHARS);
      if (line.length > 0) lines.push(line);
      if (lines.length >= STORY_CAPS.annalLines) break;
    }
  }
  return { year, population: whole(raw.population) ?? 0, settlements: whole(raw.settlements) ?? 0, lines };
}

function readEra(raw: unknown): StoryEra | null {
  if (!isRecord(raw)) return null;
  const era = cleanText(raw.era, 40);
  const from = whole(raw.from_year);
  if (era.length === 0 || from === null) return null;
  const to = whole(raw.to_year);
  return { era, from_year: from, to_year: to !== null && to > 0 ? to : null, summary: cleanText(raw.summary, TEXT_CHARS) };
}

function listOf<T>(value: unknown, cap: number, read: (raw: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  const result: T[] = [];
  for (const entry of value) {
    const item = read(entry);
    if (item !== null) result.push(item);
    if (result.length >= cap) break;
  }
  return result;
}

export function normalizeWorldStory(raw: unknown): WorldStory | null {
  if (!isRecord(raw)) return null;
  return {
    arcs: listOf(raw.arcs, STORY_CAPS.arcs, readArc),
    annals: listOf(raw.annals, STORY_CAPS.annals, readAnnal),
    eras: listOf(raw.eras, STORY_CAPS.eras, readEra),
  };
}

export interface JumpTarget {
  x: number;
  y: number;
  citizen: number | null;
  label: string;
}

export interface StoryPlaces {
  events: readonly CivEvent[];
  citizens: readonly Pick<CitizenSummary, "id" | "x" | "y" | "name">[];
  settlements: readonly Pick<Settlement, "id" | "x" | "y" | "name">[];
  houses: readonly Pick<House, "id" | "settlement" | "name">[];
}

export interface TextPart {
  text: string;
  quoted: boolean;
}

export interface ChapterRow {
  key: string;
  year: number;
  parts: TextPart[];
  callback: string | null;
  target: JumpTarget | null;
}

export interface ArcCard {
  id: number;
  kind: StoryArcKind;
  kindLabel: string;
  title: string;
  open: boolean;
  years: string;
  summary: string;
  chapters: ChapterRow[];
  target: JumpTarget | null;
}

export const ARC_KIND_LABELS: Record<StoryArcKind, string> = {
  House: "The rise of a house",
  Famine: "Famine and recovery",
  Rivalry: "A rivalry",
  Life: "A life",
};

const QUOTE = /"([^"]+)"|“([^”]+)”/g;

export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(QUOTE)) {
    const at = match.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at), quoted: false });
    parts.push({ text: match[1] ?? match[2] ?? "", quoted: true });
    last = at + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), quoted: false });
  return parts.filter((part) => part.text.length > 0);
}

function hasPlace(event: CivEvent): boolean {
  return Number.isFinite(event.x) && Number.isFinite(event.y) && (event.x !== 0 || event.y !== 0);
}

export function entityTarget(entity: StoryEntity, places: StoryPlaces): JumpTarget | null {
  if (entity.kind === "Citizen") {
    const citizen = places.citizens.find((entry) => entry.id === entity.id);
    return citizen ? { x: citizen.x, y: citizen.y, citizen: citizen.id, label: citizen.name ?? `Citizen #${citizen.id}` } : null;
  }
  const settlementId = entity.kind === "Settlement" ? entity.id : (places.houses.find((entry) => entry.id === entity.id)?.settlement ?? null);
  if (settlementId === null) return null;
  const settlement = places.settlements.find((entry) => entry.id === settlementId);
  if (!settlement) return null;
  const house = entity.kind === "House" ? places.houses.find((entry) => entry.id === entity.id) : undefined;
  return { x: settlement.x, y: settlement.y, citizen: null, label: house ? `${house.name} of ${settlement.name}` : settlement.name };
}

function arcTarget(arc: StoryArc, places: StoryPlaces): JumpTarget | null {
  for (const entity of arc.entities) {
    const target = entityTarget(entity, places);
    if (target !== null) return target;
  }
  return null;
}

function eventTarget(eventId: number, places: StoryPlaces): JumpTarget | null {
  if (eventId <= 0) return null;
  const event = places.events.find((entry) => entry.id === eventId);
  if (!event) return null;
  const first = event.citizens[0];
  const citizen = first === undefined ? undefined : places.citizens.find((entry) => entry.id === first);
  if (citizen) return { x: citizen.x, y: citizen.y, citizen: citizen.id, label: citizen.name ?? `Citizen #${citizen.id}` };
  if (!hasPlace(event)) return null;
  return { x: event.x, y: event.y, citizen: null, label: "where it happened" };
}

function latestYear(arc: StoryArc): number {
  return arc.chapters.reduce((best, chapter) => Math.max(best, chapter.year), arc.ended_year ?? arc.began_year);
}

function yearsText(arc: StoryArc): string {
  if (arc.status === "Open") return `Year ${arc.began_year} to now`;
  const end = arc.ended_year ?? latestYear(arc);
  return end === arc.began_year ? `Year ${arc.began_year}` : `Years ${arc.began_year} to ${end}`;
}

export function arcCards(story: WorldStory, places: StoryPlaces): ArcCard[] {
  return story.arcs
    .slice(0, STORY_CAPS.arcs)
    .map((arc) => ({ arc, latest: latestYear(arc) }))
    .sort((a, b) => Number(b.arc.status === "Open") - Number(a.arc.status === "Open") || b.latest - a.latest || b.arc.id - a.arc.id)
    .map(({ arc }) => {
      const fallback = arcTarget(arc, places);
      return {
        id: arc.id,
        kind: arc.kind,
        kindLabel: ARC_KIND_LABELS[arc.kind],
        title: arc.title,
        open: arc.status === "Open",
        years: yearsText(arc),
        summary: arc.summary,
        target: fallback,
        chapters: arc.chapters.slice(0, STORY_CAPS.chapters).map((chapter, index) => ({
          key: `${arc.id}:${index}:${chapter.event}`,
          year: chapter.year,
          parts: textParts(chapter.text),
          callback: chapter.callback,
          target: eventTarget(chapter.event, places) ?? fallback,
        })),
      };
    });
}

export interface AnnalRow {
  year: number;
  heading: string;
  lines: TextPart[][];
}

export function annalRows(story: WorldStory): AnnalRow[] {
  return story.annals
    .slice()
    .sort((a, b) => b.year - a.year)
    .slice(0, STORY_CAPS.annals)
    .map((annal) => ({
      year: annal.year,
      heading: `Year ${annal.year} · ${annal.population} ${annal.population === 1 ? "person" : "people"} · ${annal.settlements} ${annal.settlements === 1 ? "settlement" : "settlements"}`,
      lines: annal.lines.map(textParts),
    }));
}

export interface EraBand {
  era: string;
  from: number;
  to: number;
  current: boolean;
  share: number;
  summary: string;
}

export function eraBands(story: WorldStory, nowYear: number): EraBand[] {
  const ordered = story.eras.slice().sort((a, b) => a.from_year - b.from_year);
  if (ordered.length === 0) return [];
  const first = ordered[0]?.from_year ?? 0;
  const end = Math.max(nowYear, ...ordered.map((era) => era.to_year ?? era.from_year));
  const span = Math.max(1, end - first);
  return ordered.map((era) => {
    const to = era.to_year ?? end;
    return { era: era.era, from: era.from_year, to, current: era.to_year === null, share: Math.max(0.04, (to - era.from_year) / span), summary: era.summary };
  });
}

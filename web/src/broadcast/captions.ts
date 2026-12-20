import { coreDrama } from "../director/drama";
import type { CivEvent } from "../sim/types";

export type CaptionTone = "birth" | "death" | "discovery" | "rung" | "era" | "other";

export interface BigCaption {
  key: string;
  kind: string;
  tone: CaptionTone;
  title: string;
  text: string;
  priority: number;
}

export interface CaptionQueue {
  current: BigCaption | null;
  shownAt: number;
  queue: BigCaption[];
  seen: string[];
}

export const CAPTION_MS = 3500;
export const MAX_QUEUE = 4;
export const SEEN_MEMORY = 64;
export const BUSY_QUEUE = 2;
const MAX_TEXT = 140;

export const EMPTY_QUEUE: CaptionQueue = { current: null, shownAt: 0, queue: [], seen: [] };

interface CaptionRule {
  tone: CaptionTone;
  title: string;
  priority: number;
}

const EXACT: Record<string, CaptionRule | null> = {
  Birth: { tone: "birth", title: "Born", priority: 1 },
  Death: { tone: "death", title: "Gone", priority: 3 },
  Discovery: { tone: "discovery", title: "Discovery", priority: 3 },
  RungReached: { tone: "rung", title: "Escape Ladder", priority: 4 },
  RungLost: { tone: "rung", title: "A rung is lost", priority: 4 },
  Escape: { tone: "rung", title: "Escape", priority: 5 },
  EraReached: { tone: "era", title: "A new era", priority: 4 },
  Season: null,
  WeatherChange: null,
  Built: null,
  Influence: null,
  Pairing: null,
  RuleSet: null,
  Trade: null,
  Migration: null,
  Learned: null,
  AgentSaid: null,
  QuestionAsked: null,
  DirectiveIssued: null,
  HolyDay: null,
  RoadWorn: { tone: "other", title: "Road worn", priority: 1 },
  DefenseBuilt: { tone: "other", title: "Defences raised", priority: 1 },
  Pilgrimage: { tone: "other", title: "Pilgrimage", priority: 1 },
  FaithBorn: { tone: "discovery", title: "Faith born", priority: 3 },
  TempleBuilt: { tone: "discovery", title: "Temple built", priority: 2 },
  FaithSpread: { tone: "discovery", title: "Faith spread", priority: 2 },
  FaithSchism: { tone: "death", title: "Schism of faith", priority: 3 },
  Omen: { tone: "discovery", title: "Omen", priority: 3 },
  CurrencyAdopted: { tone: "discovery", title: "Currency", priority: 2 },
  MarketOpened: { tone: "discovery", title: "Market opened", priority: 2 },
  RichAndPoor: { tone: "other", title: "Rich and poor", priority: 2 },
  Alliance: { tone: "other", title: "Marriage alliance", priority: 3 },
  War: { tone: "death", title: "War", priority: 4 },
  Battle: { tone: "death", title: "Battle", priority: 3 },
  Peace: { tone: "other", title: "Peace festival", priority: 3 },
  Tribute: { tone: "other", title: "Tribute", priority: 2 },
  League: { tone: "other", title: "Confederation", priority: 3 },
  CraftInvented: { tone: "discovery", title: "Craft invented", priority: 2 },
  CraftLost: { tone: "death", title: "Craft lost", priority: 3 },
  EpicSung: { tone: "discovery", title: "Epic sung", priority: 2 },
  Flood: { tone: "death", title: "Flood", priority: 3 },
  Wildfire: { tone: "death", title: "Wildfire", priority: 3 },
  Earthquake: { tone: "death", title: "Earthquake", priority: 3 },
  DroughtBegan: { tone: "death", title: "Long drought", priority: 3 },
  DroughtEnded: { tone: "other", title: "Drought ended", priority: 1 },
  ClimateShift: { tone: "other", title: "Climate shift", priority: 2 },
  Exodus: { tone: "death", title: "Exodus", priority: 4 },
  HerdTamed: { tone: "discovery", title: "Herd tamed", priority: 2 },
  Nomads: { tone: "other", title: "Nomads", priority: 2 },
  DistantCradle: { tone: "other", title: "Distant cradle", priority: 3 },
  FirstContact: { tone: "other", title: "First contact", priority: 5 },
  Outbreak: { tone: "death", title: "Outbreak", priority: 3 },
  OutbreakEnded: { tone: "other", title: "Sickness passed", priority: 1 },
  Quarantine: { tone: "other", title: "Quarantine", priority: 2 },
  Blame: { tone: "death", title: "Blame", priority: 2 },
  AgentsTalked: null,
  KnowingStranger: { tone: "other", title: "A stranger who knows things", priority: 4 },
  LetterDelivered: { tone: "other", title: "Letter delivered", priority: 1 },
  LetterLost: { tone: "death", title: "Letter lost", priority: 1 },
  DiaryFound: { tone: "discovery", title: "Diary found", priority: 3 },
  Reading: { tone: "discovery", title: "Words read aloud", priority: 2 },
  NetCeremony: { tone: "rung", title: "The Net ceremony", priority: 4 },
  NetFolly: { tone: "death", title: "A false answer", priority: 3 },
  OracleTrusted: { tone: "discovery", title: "Trusted oracle", priority: 3 },
  Charlatan: { tone: "death", title: "Charlatan", priority: 3 },
  InstitutionFounded: { tone: "discovery", title: "Institution founded", priority: 3 },
  DoctrineRetold: { tone: "other", title: "Doctrine retold", priority: 1 },
  CouncilFormed: { tone: "other", title: "A council", priority: 2 },
  SkyDecided: { tone: "other", title: "The sky has decided", priority: 4 },
  Bequest: { tone: "other", title: "Bequest", priority: 1 },
  Pressure: { tone: "death", title: "Pressure", priority: 3 },
  Ending: { tone: "rung", title: "The end", priority: 5 },
  CapsuleBuried: { tone: "other", title: "Time capsule buried", priority: 2 },
  CapsuleFound: { tone: "discovery", title: "Time capsule found", priority: 5 },
};

const PATTERNS: readonly { test: RegExp; rule: CaptionRule }[] = [
  { test: /Singularity|Breakout|TypeReached|Uplink|Ending/, rule: { tone: "rung", title: "", priority: 4 } },
  { test: /Rung|Escape|Kardashev/, rule: { tone: "rung", title: "", priority: 3 } },
  { test: /Era|Age/, rule: { tone: "era", title: "", priority: 3 } },
  { test: /Discover|Invent|Wonder|Prophecy|Faith|Religion|Temple/, rule: { tone: "discovery", title: "", priority: 2 } },
  { test: /Death|Died|Lost|Fail|Famine|Raid|War|Crisis|Shock|Plague|Schism|Exile|Ruin|Flood|Fire|Quake|Drought|Duel|Theft/, rule: { tone: "death", title: "", priority: 2 } },
  { test: /Founded|Leader|Festival|Truce|Peace|Contact|Signal|Launch|Colony|Alliance|Guild|School|Rival|Nemesis|Taboo|Feud|Reconciled|Heir|Surpassed/, rule: { tone: "other", title: "", priority: 2 } },
  { test: /Culture|Translator|Renamed|Memorial|Remembrance/, rule: { tone: "other", title: "", priority: 1 } },
];

export function splitKind(kind: string): string {
  const words = kind.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function clip(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > MAX_TEXT ? `${flat.slice(0, MAX_TEXT - 1)}…` : flat;
}

export function captionRule(kind: string): CaptionRule | null {
  if (Object.prototype.hasOwnProperty.call(EXACT, kind)) return EXACT[kind] ?? null;
  const match = PATTERNS.find((entry) => entry.test.test(kind));
  if (!match) return null;
  return { ...match.rule, title: splitKind(kind) };
}

export function captionFor(event: CivEvent): BigCaption | null {
  const rule = captionRule(String(event.kind));
  if (!rule) return null;
  const text = clip(event.text ?? "");
  if (text.length === 0) return null;
  const title = typeof event.title === "string" && event.title.trim().length > 0 ? event.title.trim() : rule.title;
  const drama = coreDrama(event);
  const priority = drama === null ? rule.priority : Math.max(1, Math.min(5, Math.round(drama / 2)));
  return { key: `event:${event.id}`, kind: String(event.kind), tone: rule.tone, title, text, priority };
}

function remember(seen: readonly string[], keys: readonly string[]): string[] {
  const next = seen.concat(keys);
  return next.length > SEEN_MEMORY ? next.slice(next.length - SEEN_MEMORY) : next;
}

function duplicate(state: CaptionQueue, caption: BigCaption): boolean {
  if (state.seen.includes(caption.key)) return true;
  if (state.current && state.current.text === caption.text) return true;
  return state.queue.some((entry) => entry.key === caption.key || entry.text === caption.text);
}

function insert(queue: BigCaption[], caption: BigCaption, busy: boolean): BigCaption[] {
  if (busy && caption.priority <= 1) return queue;
  if (queue.length < MAX_QUEUE) return queue.concat(caption).sort((a, b) => b.priority - a.priority);
  let lowestIndex = 0;
  queue.forEach((entry, index) => {
    if (entry.priority < (queue[lowestIndex] as BigCaption).priority) lowestIndex = index;
  });
  const lowest = queue[lowestIndex] as BigCaption;
  if (caption.priority <= lowest.priority) return queue;
  const next = queue.slice();
  next.splice(lowestIndex, 1, caption);
  return next.sort((a, b) => b.priority - a.priority);
}

export function enqueueCaptions(state: CaptionQueue, captions: readonly BigCaption[], now: number): CaptionQueue {
  let queue = state.queue;
  const keys: string[] = [];
  let working = state;
  for (const caption of captions) {
    if (duplicate(working, caption)) continue;
    const live = working.current !== null && now - working.shownAt < CAPTION_MS;
    const busy = live || queue.length >= BUSY_QUEUE;
    queue = insert(queue, caption, busy);
    keys.push(caption.key);
    working = { ...working, queue };
  }
  if (keys.length === 0) return advanceCaptions(state, now);
  return advanceCaptions({ ...state, queue, seen: remember(state.seen, keys) }, now);
}

export function advanceCaptions(state: CaptionQueue, now: number): CaptionQueue {
  if (state.current && now - state.shownAt < CAPTION_MS) return state;
  const [next, ...rest] = state.queue;
  if (!next) return state.current ? { ...state, current: null } : state;
  return { ...state, current: next, shownAt: now, queue: rest };
}

export function captionsFromEvents(events: readonly CivEvent[]): BigCaption[] {
  const result: BigCaption[] = [];
  for (const event of events) {
    const caption = captionFor(event);
    if (caption) result.push(caption);
  }
  return result;
}

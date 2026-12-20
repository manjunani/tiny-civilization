import {
  COLD_LIST_KEYS,
  FOOD_TABOOS,
  GUILD_NORMS,
  OCCUPATIONS,
  PROPHECY_STATUSES,
  WONDER_KINDS,
  WONDER_PHASES,
  type ColdListKey,
  type ColdLists,
  type Culture,
  type Exonym,
  type FoodTaboo,
  type GraveMarker,
  type Guild,
  type GuildNorm,
  type House,
  type MemorialStone,
  type Occupation,
  type Prophecy,
  type ProphecyStatus,
  type Rivalry,
  type Ruin,
  type Wonder,
  type WonderKind,
  type WonderPhase,
} from "../sim/types";

export const COLD_LIST_CAPS: Readonly<Record<ColdListKey, number>> = {
  wonders: 64,
  houses: 64,
  rivalries: 64,
  prophecies: 64,
  graves: 200,
  stones: 100,
  ruins: 64,
};

const NAME_CHARS = 80;
const TEXT_CHARS = 280;
const LINE_LIMIT = 12;

type Loose = Record<string, unknown>;

function isRecord(value: unknown): value is Loose {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function count(value: unknown, fallback = 0): number {
  const number = finite(value);
  return number === null ? fallback : Math.max(0, Math.floor(number));
}

function idOrNull(value: unknown): number | null {
  const number = finite(value);
  return number === null || number < 0 ? null : Math.floor(number);
}

function text(value: unknown, limit: number, fallback = ""): string {
  return typeof value === "string" ? value.slice(0, limit) : fallback;
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): T | null {
  return typeof value === "string" && (options as readonly string[]).includes(value) ? (value as T) : null;
}

function idList(value: unknown, limit: number): number[] {
  if (!Array.isArray(value)) return [];
  const result: number[] = [];
  for (const entry of value) {
    const id = idOrNull(entry);
    if (id !== null) result.push(id);
    if (result.length >= limit) break;
  }
  return result;
}

function textList(value: unknown, limit: number, chars: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .slice(0, limit)
    .map((entry) => entry.slice(0, chars));
}

function listOf<T>(value: unknown, cap: number, read: (entry: Loose) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  const result: T[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const item = read(entry);
    if (item !== null) result.push(item);
    if (result.length >= cap) break;
  }
  return result;
}

export function normalizeWonder(raw: Loose): Wonder | null {
  const id = idOrNull(raw.id);
  const kind = oneOf<WonderKind>(raw.kind, WONDER_KINDS);
  const x = finite(raw.x);
  const y = finite(raw.y);
  if (id === null || kind === null || x === null || y === null) return null;
  const ruinedYear = idOrNull(raw.ruined_year);
  const completedYear = idOrNull(raw.completed_year);
  const phase = oneOf<WonderPhase>(raw.phase, WONDER_PHASES) ?? (ruinedYear !== null ? "Ruin" : completedYear !== null ? "Complete" : "Foundations");
  return {
    id,
    kind,
    name: text(raw.name, NAME_CHARS, "A wonder"),
    settlement: idOrNull(raw.settlement),
    builder: idOrNull(raw.builder),
    x,
    y,
    phase,
    progress: Math.min(100, count(raw.progress, phase === "Complete" || phase === "Ruin" ? 100 : 0)),
    patron: idOrNull(raw.patron),
    started_year: count(raw.started_year),
    completed_year: completedYear,
    ruined_year: ruinedYear,
  };
}

export function normalizeHouse(raw: Loose): House | null {
  const id = idOrNull(raw.id);
  if (id === null) return null;
  return {
    id,
    name: text(raw.name, NAME_CHARS, `House ${id}`),
    founder: idOrNull(raw.founder),
    head: idOrNull(raw.head),
    settlement: idOrNull(raw.settlement),
    members: count(raw.members),
    founded_year: count(raw.founded_year),
    grudges: idList(raw.grudges, 16),
  };
}

export function normalizeRivalry(raw: Loose): Rivalry | null {
  const a = idOrNull(raw.a);
  const b = idOrNull(raw.b);
  if (a === null || b === null || a === b) return null;
  return {
    a,
    b,
    score: finite(raw.score) ?? 0,
    since_year: count(raw.since_year),
    cause: text(raw.cause, TEXT_CHARS),
  };
}

export function normalizeProphecy(raw: Loose): Prophecy | null {
  const id = idOrNull(raw.id);
  const words = text(raw.text, TEXT_CHARS);
  if (id === null || words.trim().length === 0) return null;
  return {
    id,
    settlement: idOrNull(raw.settlement),
    prophet: idOrNull(raw.prophet),
    prophet_name: text(raw.prophet_name, NAME_CHARS, "A prophet"),
    text: words,
    made_year: count(raw.made_year),
    deadline_year: count(raw.deadline_year),
    status: oneOf<ProphecyStatus>(raw.status, PROPHECY_STATUSES) ?? "Open",
  };
}

export function normalizeGraveMarker(raw: Loose): GraveMarker | null {
  const citizen = idOrNull(raw.citizen);
  const x = finite(raw.x);
  const y = finite(raw.y);
  if (citizen === null || x === null || y === null) return null;
  return { citizen, name: text(raw.name, NAME_CHARS, "Someone"), x, y, died_year: count(raw.died_year) };
}

export function normalizeStone(raw: Loose): MemorialStone | null {
  const citizen = idOrNull(raw.citizen);
  const x = finite(raw.x);
  const y = finite(raw.y);
  if (citizen === null || x === null || y === null) return null;
  return {
    citizen,
    name: text(raw.name, NAME_CHARS, "Someone"),
    epithet: text(raw.epithet, TEXT_CHARS),
    x,
    y,
    settlement: idOrNull(raw.settlement),
    died_year: count(raw.died_year),
    agent: raw.agent === true,
  };
}

export function normalizeRuin(raw: Loose): Ruin | null {
  const id = idOrNull(raw.id);
  const x = finite(raw.x);
  const y = finite(raw.y);
  if (id === null || x === null || y === null) return null;
  return {
    id,
    name: text(raw.name, NAME_CHARS, "A lost town"),
    x,
    y,
    founded_year: count(raw.founded_year),
    fell_year: count(raw.fell_year),
    peak_population: count(raw.peak_population),
    wonders: textList(raw.wonders, 8, NAME_CHARS),
    discovered: raw.discovered === true,
  };
}

const READERS: { [K in ColdListKey]: (raw: Loose) => ColdLists[K][number] | null } = {
  wonders: normalizeWonder,
  houses: normalizeHouse,
  rivalries: normalizeRivalry,
  prophecies: normalizeProphecy,
  graves: normalizeGraveMarker,
  stones: normalizeStone,
  ruins: normalizeRuin,
};

export function normalizeColdList<K extends ColdListKey>(key: K, value: unknown): ColdLists[K] {
  return listOf(value, COLD_LIST_CAPS[key], READERS[key] as (raw: Loose) => ColdLists[K][number] | null) as ColdLists[K];
}

export function emptyColdLists(): ColdLists {
  return { wonders: [], houses: [], rivalries: [], prophecies: [], graves: [], stones: [], ruins: [] };
}

export function coldListsOf(frame: Partial<ColdLists> | null | undefined): ColdLists {
  const lists = emptyColdLists();
  if (!frame) return lists;
  for (const key of COLD_LIST_KEYS) {
    const value = frame[key];
    if (Array.isArray(value)) (lists as unknown as Record<ColdListKey, unknown[]>)[key] = value;
  }
  return lists;
}

export function normalizeGuild(raw: Loose): Guild | null {
  const craft = oneOf<Occupation>(raw.craft, OCCUPATIONS);
  const name = text(raw.name, NAME_CHARS);
  if (name.trim().length === 0 || craft === null) return null;
  const norm = oneOf<GuildNorm>(raw.norm, GUILD_NORMS) ?? "TeachTheYoung";
  return {
    name,
    craft,
    master: idOrNull(raw.master),
    norm,
    norm_text: text(raw.norm_text, TEXT_CHARS),
    members: count(raw.members),
    founded_year: count(raw.founded_year),
  };
}

export function normalizeGuilds(value: unknown): Guild[] {
  return listOf(value, 16, normalizeGuild);
}

export function normalizeExonyms(value: unknown): Exonym[] {
  return listOf(value, 64, (raw) => {
    const id = idOrNull(raw.id);
    const name = text(raw.name, NAME_CHARS);
    return id === null || name.trim().length === 0 ? null : { id, name };
  });
}

export function normalizeCulture(value: unknown): Culture | null {
  if (!isRecord(value)) return null;
  const foodTaboo = oneOf<FoodTaboo>(value.food_taboo, FOOD_TABOOS);
  return {
    motto: text(value.motto, TEXT_CHARS),
    festival_season: text(value.festival_season, 24),
    taboo: text(value.taboo, 24),
    food_taboo: foodTaboo,
    food_taboo_since_year: foodTaboo === null ? null : idOrNull(value.food_taboo_since_year),
    dialect: textList(value.dialect, LINE_LIMIT, NAME_CHARS),
    lines: textList(value.lines, LINE_LIMIT, TEXT_CHARS),
  };
}

export function normalizeFaith(value: unknown): number {
  const number = finite(value);
  return number === null ? 0 : Math.max(-50, Math.min(50, Math.round(number)));
}

export interface CitizenBonds {
  house: number | null;
  houseName: string | null;
  master: number | null;
  apprentices: number[];
  rivals: number[];
}

export function citizenBonds(detail: unknown): CitizenBonds {
  const loose = isRecord(detail) ? detail : {};
  const name = text(loose.house_name, NAME_CHARS);
  return {
    house: idOrNull(loose.house),
    houseName: name.trim().length > 0 ? name : null,
    master: idOrNull(loose.master),
    apprentices: idList(loose.apprentices, 32),
    rivals: idList(loose.rivals, 32),
  };
}

import {
  CRAFTS,
  CURRENCIES,
  DEFENCES,
  FAITH_KINDS,
  HAZARD_KINDS,
  HERD_KINDS,
  JOURNEY_KINDS,
  STANDINGS,
  type Caravan,
  type Climate,
  type Craft,
  type CraftRecord,
  type CradleView,
  type Currency,
  type Defence,
  type FaithKind,
  type Hazard,
  type HazardKind,
  type Herd,
  type HerdKind,
  type JourneyKind,
  type League,
  type Outbreak,
  type Prices,
  type Religion,
  type RoadTile,
  type Settlement,
  type Standing,
  type Tie,
} from "../sim/types";

type Loose = Record<string, unknown>;

export const REALM_CAPS = {
  religions: 24,
  caravans: 48,
  roads: 1600,
  ties: 64,
  leagues: 8,
  herds: 16,
  hazards: 32,
  outbreaks: 16,
  crafts: 12,
} as const;

const NAME_CHARS = 80;
const TEXT_CHARS = 280;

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

export function readPoint(value: unknown): RoadTile | null {
  if (Array.isArray(value)) {
    const x = finite(value[0]);
    const y = finite(value[1]);
    return x === null || y === null ? null : [x, y];
  }
  if (isRecord(value)) {
    const x = finite(value.x);
    const y = finite(value.y);
    return x === null || y === null ? null : [x, y];
  }
  return null;
}

export function normalizeReligion(raw: Loose): Religion | null {
  const id = idOrNull(raw.id);
  const kind = oneOf<FaithKind>(raw.kind, FAITH_KINDS);
  const x = finite(raw.x);
  const y = finite(raw.y);
  if (id === null || kind === null || x === null || y === null) return null;
  return {
    id,
    name: text(raw.name, NAME_CHARS, "A faith"),
    kind,
    deity: text(raw.deity, NAME_CHARS, "the unnamed"),
    origin: idOrNull(raw.origin),
    origin_name: text(raw.origin_name, NAME_CHARS),
    x,
    y,
    founded_year: count(raw.founded_year),
    founder: idOrNull(raw.founder),
    founder_name: text(raw.founder_name, NAME_CHARS),
    parent: idOrNull(raw.parent),
    tenets: textList(raw.tenets, 8, TEXT_CHARS),
    followers: idList(raw.followers, 64),
    temples: count(raw.temples),
  };
}

export function normalizeCaravan(raw: Loose): Caravan | null {
  const id = idOrNull(raw.id);
  const x = finite(raw.x);
  const y = finite(raw.y);
  if (id === null || x === null || y === null) return null;
  return {
    id,
    kind: oneOf<JourneyKind>(raw.kind, JOURNEY_KINDS) ?? "Caravan",
    from: idOrNull(raw.from),
    to: idOrNull(raw.to),
    x,
    y,
    people: count(raw.people),
    leader: idOrNull(raw.leader),
    sick: raw.sick === true,
    progress: Math.min(100, count(raw.progress)),
  };
}

export function normalizeRoads(value: unknown): RoadTile[] {
  if (!Array.isArray(value)) return [];
  const result: RoadTile[] = [];
  for (const entry of value) {
    const point = readPoint(entry);
    if (point !== null) result.push(point);
    if (result.length >= REALM_CAPS.roads) break;
  }
  return result;
}

export function normalizeTie(raw: Loose): Tie | null {
  const a = idOrNull(raw.a);
  const b = idOrNull(raw.b);
  if (a === null || b === null || a === b) return null;
  return {
    a,
    b,
    kinship: count(raw.kinship),
    trade: count(raw.trade),
    grievance: count(raw.grievance),
    relation: Math.max(-100, Math.min(100, Math.round(finite(raw.relation) ?? 0))),
    standing: oneOf<Standing>(raw.standing, STANDINGS) ?? "Neutral",
    since_year: idOrNull(raw.since_year),
    payer: idOrNull(raw.payer),
  };
}

export function normalizeLeague(raw: Loose): League | null {
  const id = idOrNull(raw.id);
  if (id === null) return null;
  return { id, name: text(raw.name, NAME_CHARS, "A league"), members: idList(raw.members, 32), founded_year: count(raw.founded_year) };
}

export function normalizeHerd(raw: Loose): Herd | null {
  const id = idOrNull(raw.id);
  const kind = oneOf<HerdKind>(raw.kind, HERD_KINDS);
  const x = finite(raw.x);
  const y = finite(raw.y);
  if (id === null || kind === null || x === null || y === null) return null;
  return {
    id,
    kind,
    x,
    y,
    size: count(raw.size),
    tamed_by: idOrNull(raw.tamed_by),
    summer: readPoint(raw.summer) ?? [x, y],
    winter: readPoint(raw.winter) ?? [x, y],
  };
}

export function normalizeHazard(raw: Loose): Hazard | null {
  const kind = oneOf<HazardKind>(raw.kind, HAZARD_KINDS);
  const x = finite(raw.x);
  const y = finite(raw.y);
  if (kind === null || x === null || y === null) return null;
  const radius = finite(raw.radius);
  return {
    kind,
    x,
    y,
    settlement: idOrNull(raw.settlement),
    year: count(raw.year),
    radius: radius === null ? null : Math.max(0, Math.min(64, radius)),
    until_year: idOrNull(raw.until_year),
    active: raw.active === true,
  };
}

export function normalizeOutbreak(raw: Loose): Outbreak | null {
  const id = idOrNull(raw.id);
  const x = finite(raw.x);
  const y = finite(raw.y);
  if (id === null || x === null || y === null) return null;
  const blamed = text(raw.blamed, NAME_CHARS);
  return {
    id,
    settlement: idOrNull(raw.settlement),
    place: text(raw.place, NAME_CHARS),
    name: text(raw.name, NAME_CHARS, "a sickness"),
    x,
    y,
    since_year: count(raw.since_year),
    ended_year: idOrNull(raw.ended_year),
    sick: count(raw.sick),
    cases: count(raw.cases),
    deaths: count(raw.deaths),
    blamed: blamed.trim().length > 0 ? blamed : null,
    quarantine: raw.quarantine === true,
  };
}

export function normalizeClimate(value: unknown): Climate | null {
  if (!isRecord(value)) return null;
  const climate = { desert_crept: count(value.desert_crept), sea_rose: count(value.sea_rose), droughts: count(value.droughts) };
  return climate.desert_crept + climate.sea_rose + climate.droughts > 0 ? climate : null;
}

export function normalizeCradle(value: unknown): CradleView | null {
  if (!isRecord(value)) return null;
  const x = finite(value.x);
  const y = finite(value.y);
  if (x === null || y === null) return null;
  return {
    x,
    y,
    label: text(value.label, NAME_CHARS, "a far river"),
    year: count(value.year),
    people: count(value.people),
    settlements: idList(value.settlements, 32),
    dialect: textList(value.dialect, 8, NAME_CHARS),
    contact_year: idOrNull(value.contact_year),
  };
}

export function normalizeCraft(raw: Loose): CraftRecord | null {
  const craft = oneOf<Craft>(raw.craft, CRAFTS);
  if (craft === null) return null;
  return {
    craft,
    barred: oneOf<Craft>(raw.barred, CRAFTS),
    since_year: count(raw.since_year),
    inventor: idOrNull(raw.inventor),
    inventor_name: text(raw.inventor_name, NAME_CHARS),
    holders: idList(raw.holders, 64),
    epics: textList(raw.epics, 16, 40),
  };
}

function normalizePrices(value: unknown): Prices | null {
  if (!isRecord(value)) return null;
  return { food: count(value.food), wood: count(value.wood), stone: count(value.stone) };
}

function defences(value: unknown): Defence[] {
  const list = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  const result: Defence[] = [];
  for (const entry of list) {
    const defence = oneOf<Defence>(entry, DEFENCES);
    if (defence !== null && !result.includes(defence)) result.push(defence);
  }
  return result;
}

export function realmSettlementFields(raw: Loose): Partial<Settlement> {
  return {
    religion: idOrNull(raw.religion),
    temple: raw.temple === true,
    priests: count(raw.priests),
    currency: oneOf<Currency>(raw.currency, CURRENCIES),
    market: raw.market === true,
    trade_volume: count(raw.trade_volume),
    prices: normalizePrices(raw.prices),
    wealth_spread: Math.min(100, count(raw.wealth_spread)),
    richest: idOrNull(raw.richest),
    crafts: listOf(raw.crafts, REALM_CAPS.crafts, normalizeCraft),
    defences: defences(raw.defences),
    nomadic: raw.nomadic === true,
    camp: readPoint(raw.camp),
    people: count(raw.people),
    sick: count(raw.sick),
    quarantine: raw.quarantine === true,
    league: idOrNull(raw.league),
  };
}

export interface RealmLists {
  religions: Religion[];
  caravans: Caravan[];
  roads: RoadTile[];
  ties: Tie[];
  leagues: League[];
  herds: Herd[];
  hazards: Hazard[];
  outbreaks: Outbreak[];
  climate: Climate | null;
  cradle: CradleView | null;
}

const memo = new WeakMap<object, unknown>();

function remembered<T>(value: unknown, read: (value: unknown) => T): T {
  if (!Array.isArray(value)) return read(value);
  const known = memo.get(value);
  if (known !== undefined) return known as T;
  const result = read(value);
  memo.set(value, result);
  return result;
}

export function normalizeRealm(frame: Loose): RealmLists {
  return {
    religions: remembered(frame.religions, (value) => listOf(value, REALM_CAPS.religions, normalizeReligion)),
    caravans: listOf(frame.caravans, REALM_CAPS.caravans, normalizeCaravan),
    roads: remembered(frame.roads, normalizeRoads),
    ties: remembered(frame.ties, (value) => listOf(value, REALM_CAPS.ties, normalizeTie)),
    leagues: remembered(frame.leagues, (value) => listOf(value, REALM_CAPS.leagues, normalizeLeague)),
    herds: remembered(frame.herds, (value) => listOf(value, REALM_CAPS.herds, normalizeHerd)),
    hazards: remembered(frame.hazards, (value) => listOf(value, REALM_CAPS.hazards, normalizeHazard)),
    outbreaks: remembered(frame.outbreaks, (value) => listOf(value, REALM_CAPS.outbreaks, normalizeOutbreak)),
    climate: normalizeClimate(frame.climate),
    cradle: normalizeCradle(frame.cradle),
  };
}

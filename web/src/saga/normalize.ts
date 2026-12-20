import {
  CRADLES,
  ENDING_KINDS,
  INSTITUTION_KINDS,
  SCENARIO_KINDS,
  SCENARIO_STATUSES,
  WRITING_KINDS,
  type CapsuleSite,
  type Council,
  type Cradle,
  type Ending,
  type EndingKind,
  type Institution,
  type InstitutionKind,
  type NetCandidate,
  type ScenarioBrief,
  type ScenarioKind,
  type ScenarioStatus,
  type Writing,
  type WritingKind,
} from "../sim/types";

type Loose = Record<string, unknown>;

export const SAGA_CAPS = {
  institutions: 12,
  councils: 64,
  councilMembers: 12,
  writings: 8,
  endings: 6,
  doctrine: 3,
  readAt: 32,
  capsulePlaces: 8,
  watch: 8,
  answers: 12,
} as const;

const NAME_CHARS = 80;
const LINE_CHARS = 400;
const WRITING_CHARS = 600;

export function isRecord(value: unknown): value is Loose {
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

export function plainText(value: unknown, limit: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").slice(0, limit);
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): T | null {
  return typeof value === "string" && (options as readonly string[]).includes(value) ? (value as T) : null;
}

function idList(value: unknown, limit: number): number[] {
  if (!Array.isArray(value)) return [];
  const result: number[] = [];
  for (const entry of value) {
    const id = idOrNull(entry);
    if (id !== null && !result.includes(id)) result.push(id);
    if (result.length >= limit) break;
  }
  return result;
}

function textList(value: unknown, limit: number, chars: number): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const entry of value) {
    const text = plainText(entry, chars).trim();
    if (text.length > 0) result.push(text);
    if (result.length >= limit) break;
  }
  return result;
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

export function normalizeInstitution(raw: Loose): Institution | null {
  const id = idOrNull(raw.id);
  const kind = oneOf<InstitutionKind>(raw.kind, INSTITUTION_KINDS);
  const name = plainText(raw.name, NAME_CHARS).trim();
  if (id === null || kind === null || name.length === 0) return null;
  return {
    id,
    kind,
    name,
    founder: count(raw.founder),
    founder_name: plainText(raw.founder_name, NAME_CHARS),
    settlement: idOrNull(raw.settlement),
    x: count(raw.x),
    y: count(raw.y),
    founded_year: count(raw.founded_year),
    followers: count(raw.followers),
    skill: plainText(raw.skill, 24),
    doctrine: textList(raw.doctrine, SAGA_CAPS.doctrine, LINE_CHARS),
    building: count(raw.building),
  };
}

export function normalizeCouncil(raw: Loose): Council | null {
  const settlement = idOrNull(raw.settlement);
  if (settlement === null) return null;
  const members = idList(raw.members, SAGA_CAPS.councilMembers);
  return members.length === 0 ? null : { settlement, members };
}

export function normalizeWriting(raw: Loose): Writing | null {
  const id = idOrNull(raw.id);
  const kind = oneOf<WritingKind>(raw.kind, WRITING_KINDS);
  if (id === null || kind === null) return null;
  return {
    id,
    kind,
    author: count(raw.author),
    author_name: plainText(raw.author_name, NAME_CHARS),
    year: count(raw.year),
    place: idOrNull(raw.place),
    to: idOrNull(raw.to),
    text: plainText(raw.text, WRITING_CHARS),
    delivered: raw.delivered === true,
    read_at: idList(raw.read_at, SAGA_CAPS.readAt),
  };
}

export function normalizeEnding(raw: Loose): Ending | null {
  const kind = oneOf<EndingKind>(raw.kind, ENDING_KINDS);
  if (kind === null) return null;
  return {
    kind,
    title: plainText(raw.title, NAME_CHARS) || kind,
    year: count(raw.year),
    tick: count(raw.tick),
    ceremony: plainText(raw.ceremony, 1200),
    epitaph: plainText(raw.epitaph, LINE_CHARS),
  };
}

export function normalizeCapsuleSite(value: unknown): CapsuleSite | null {
  if (!isRecord(value)) return null;
  const x = finite(value.x);
  const y = finite(value.y);
  if (x === null || y === null) return null;
  const found = value.found === true;
  const epitaph = plainText(value.epitaph, LINE_CHARS);
  return {
    x: Math.max(0, Math.floor(x)),
    y: Math.max(0, Math.floor(y)),
    buried_year: count(value.buried_year),
    found,
    found_year: found ? idOrNull(value.found_year) : null,
    finder: found ? idOrNull(value.finder) : null,
    from_year: found ? idOrNull(value.from_year) : null,
    ending: found ? oneOf<EndingKind>(value.ending, ENDING_KINDS) : null,
    epitaph: found && epitaph.length > 0 ? epitaph : null,
    places: found ? textList(value.places, SAGA_CAPS.capsulePlaces, 32) : [],
  };
}

export function normalizeScenarioBrief(value: unknown): ScenarioBrief | null {
  if (!isRecord(value)) return null;
  const title = plainText(value.title, NAME_CHARS).trim();
  const question = plainText(value.question, LINE_CHARS).trim();
  if (title.length === 0 || question.length === 0) return null;
  const win = plainText(value.win, LINE_CHARS).trim();
  const lose = plainText(value.lose, LINE_CHARS).trim();
  const byYear = idOrNull(value.by_year);
  return {
    kind: oneOf<ScenarioKind>(value.kind, SCENARIO_KINDS),
    cradle: oneOf<Cradle>(value.cradle, CRADLES),
    title,
    question,
    watch: textList(value.watch, SAGA_CAPS.watch, NAME_CHARS),
    win: win.length > 0 ? win : null,
    lose: lose.length > 0 ? lose : null,
    status: oneOf<ScenarioStatus>(value.status, SCENARIO_STATUSES),
    by_year: byYear !== null && byYear > 0 ? byYear : null,
  };
}

export function normalizeCandidates(value: unknown): NetCandidate[] {
  return listOf(value, SAGA_CAPS.answers, (raw) => {
    const citizen = idOrNull(raw.citizen);
    if (citizen === null) return null;
    return { citizen, by: plainText(raw.by, NAME_CHARS), text: plainText(raw.text, LINE_CHARS), votes: count(raw.votes) };
  });
}

export interface NetCeremonyFields {
  vote_tick?: number;
  asker?: number | null;
  answers?: NetCandidate[];
  chosen?: number | null;
  outcome?: string;
}

export function netCeremonyFields(raw: Loose): NetCeremonyFields {
  const fields: NetCeremonyFields = {};
  const voteTick = finite(raw.vote_tick);
  if (voteTick !== null && voteTick > 0) fields.vote_tick = Math.floor(voteTick);
  const asker = idOrNull(raw.asker);
  if (asker !== null) fields.asker = asker;
  const answers = normalizeCandidates(raw.answers);
  if (answers.length > 0) fields.answers = answers;
  const chosen = idOrNull(raw.chosen);
  if (chosen !== null) fields.chosen = chosen;
  const outcome = plainText(raw.outcome, LINE_CHARS).trim();
  if (outcome.length > 0) fields.outcome = outcome;
  return fields;
}

export interface SagaLists {
  institutions: Institution[];
  councils: Council[];
  writings: Writing[];
  endings: Ending[];
  capsule: CapsuleSite | null;
  scenario_brief: ScenarioBrief | null;
}

const memo = new WeakMap<object, unknown>();

function remembered<T>(value: unknown, read: (value: unknown) => T): T {
  if (typeof value !== "object" || value === null) return read(value);
  const known = memo.get(value);
  if (known !== undefined) return known as T;
  const result = read(value);
  memo.set(value, result);
  return result;
}

export function normalizeSaga(frame: Loose): SagaLists {
  return {
    institutions: remembered(frame.institutions, (value) => listOf(value, SAGA_CAPS.institutions, normalizeInstitution)),
    councils: remembered(frame.councils, (value) => listOf(value, SAGA_CAPS.councils, normalizeCouncil)),
    writings: remembered(frame.writings, (value) => listOf(value, SAGA_CAPS.writings, normalizeWriting)),
    endings: remembered(frame.endings, (value) => listOf(value, SAGA_CAPS.endings, normalizeEnding)),
    capsule: remembered(frame.capsule, normalizeCapsuleSite),
    scenario_brief: remembered(frame.scenario_brief, normalizeScenarioBrief),
  };
}

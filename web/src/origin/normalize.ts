import { bodyTraits } from "./body";
import {
  BODY_BLOCK_BYTES,
  type OrganismDetail,
  type OriginEvent,
  type OriginMilestone,
  type OriginRule,
  type OriginStats,
  type OriginTail,
  type OriginTree,
  type SpeciesNode,
} from "./types";

type Loose = Record<string, unknown>;

function isRecord(value: unknown): value is Loose {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pick(record: Loose, ...keys: string[]): unknown {
  for (const key of keys) {
    if (key in record && record[key] !== undefined) return record[key];
  }
  return undefined;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function nullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export const EMPTY_ORIGIN_STATS: OriginStats = {
  organisms: 0,
  species_alive: 0,
  species_total: 0,
  colonies: 0,
  biomass: 0,
  detritus: 0,
  max_generation: 0,
};

export function normalizeOriginStats(raw: unknown): OriginStats {
  if (!isRecord(raw)) return { ...EMPTY_ORIGIN_STATS };
  return {
    organisms: numberOr(raw.organisms, 0),
    species_alive: numberOr(raw.species_alive, 0),
    species_total: numberOr(raw.species_total, 0),
    colonies: numberOr(raw.colonies, 0),
    biomass: numberOr(raw.biomass, 0),
    detritus: numberOr(raw.detritus, 0),
    max_generation: numberOr(pick(raw, "max_generation", "generation"), 0),
  };
}

function normalizeEvent(raw: unknown): OriginEvent | null {
  if (typeof raw === "string") return { tick: 0, kind: "Event", text: raw, species: null };
  if (!isRecord(raw)) return null;
  const text = stringOr(pick(raw, "text", "message", "description"), "");
  const kind = stringOr(pick(raw, "kind", "type"), "Event");
  if (text.length === 0 && kind === "Event") return null;
  return {
    tick: numberOr(raw.tick, 0),
    kind,
    text: text.length > 0 ? text : kind,
    species: nullableNumber(pick(raw, "species", "species_id")),
  };
}

function normalizeMilestone(raw: unknown): OriginMilestone | null {
  if (typeof raw === "string") return { kind: raw, tick: 0, species: null, speciesName: null, text: "" };
  if (!isRecord(raw)) return null;
  const kind = stringOr(pick(raw, "kind", "milestone", "name", "type"), "");
  if (kind.length === 0) return null;
  return {
    kind,
    tick: numberOr(raw.tick, 0),
    species: nullableNumber(pick(raw, "species", "species_id")),
    speciesName: nullableString(pick(raw, "species_name", "speciesName")),
    text: stringOr(pick(raw, "text", "description"), ""),
  };
}

function compact<T>(values: (T | null)[]): T[] {
  return values.filter((value): value is T => value !== null);
}

function fieldsDirtyOf(raw: unknown): boolean {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") return raw !== 0;
  if (Array.isArray(raw)) return raw.length > 0;
  return false;
}

export function normalizeOriginTail(raw: unknown): OriginTail {
  const record = isRecord(raw) ? raw : {};
  return {
    stats: normalizeOriginStats(record.stats),
    events: Array.isArray(record.events) ? compact(record.events.map(normalizeEvent)) : [],
    milestones: Array.isArray(record.milestones) ? compact(record.milestones.map(normalizeMilestone)) : [],
    fieldsDirty: fieldsDirtyOf(pick(record, "fields_dirty", "fieldsDirty")),
  };
}

function normalizeRule(raw: unknown): OriginRule | null {
  if (typeof raw === "string") return { text: raw, firedCount: 0, isNew: false };
  if (!isRecord(raw)) return null;
  const text = stringOr(pick(raw, "text", "sentence"), "");
  if (text.length === 0) return null;
  return {
    text,
    firedCount: numberOr(pick(raw, "fired_count", "firedCount", "fired"), 0),
    isNew: pick(raw, "new_in_this_generation", "is_new", "new") === true,
  };
}

function idList(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const ids: number[] = [];
  for (const entry of raw) {
    if (typeof entry === "number" && Number.isFinite(entry)) ids.push(entry);
    else if (isRecord(entry) && typeof entry.id === "number") ids.push(entry.id);
  }
  return ids;
}

export function byteBlock(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array) return raw.length >= BODY_BLOCK_BYTES ? raw.slice(0, BODY_BLOCK_BYTES) : null;
  if (!Array.isArray(raw) || raw.length < BODY_BLOCK_BYTES) return null;
  const block = new Uint8Array(BODY_BLOCK_BYTES);
  for (let index = 0; index < BODY_BLOCK_BYTES; index += 1) {
    const value = raw[index];
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    block[index] = Math.max(0, Math.min(255, Math.round(value)));
  }
  return block;
}

export function normalizeOrganismDetail(raw: unknown): OrganismDetail | null {
  if (!isRecord(raw)) return null;
  const id = nullableNumber(raw.id);
  if (id === null) return null;
  const speciesRaw = pick(raw, "species", "species_id");
  const speciesRecord = isRecord(speciesRaw) ? speciesRaw : null;
  const species = speciesRecord ? numberOr(speciesRecord.id, 0) : numberOr(speciesRaw, 0);
  const speciesName = speciesRecord
    ? nullableString(speciesRecord.name)
    : nullableString(pick(raw, "species_name", "speciesName"));
  const parentRaw = pick(raw, "parent_species", "parentSpecies", "parent");
  const parentSpecies = isRecord(parentRaw) ? nullableNumber(parentRaw.id) : nullableNumber(parentRaw);
  const colony = pick(raw, "colony_members", "colonyMembers", "colony");
  return {
    id,
    species,
    speciesName,
    generation: numberOr(raw.generation, 0),
    energy: numberOr(raw.energy, 0),
    age: numberOr(raw.age, 0),
    body: bodyTraits(raw.body),
    rules: Array.isArray(raw.rules) ? compact(raw.rules.map(normalizeRule)) : [],
    parentSpecies,
    colonyMembers: isRecord(colony) ? idList(colony.members) : idList(colony),
    x: nullableNumber(raw.x),
    y: nullableNumber(raw.y),
  };
}

function ruleTexts(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const texts: string[] = [];
  for (const entry of raw) {
    if (typeof entry === "string") texts.push(entry);
    else if (isRecord(entry) && typeof entry.text === "string") texts.push(entry.text);
  }
  return texts;
}

function bodyOfNode(record: Loose, bodies: Map<number, Uint8Array>, id: number): Uint8Array | null {
  const direct = byteBlock(pick(record, "body", "body_block", "type_body"));
  if (direct) return direct;
  const genome = record.type_genome;
  if (isRecord(genome)) {
    const fromGenome = byteBlock(pick(genome, "body", "body_block"));
    if (fromGenome) return fromGenome;
  } else {
    const fromBytes = byteBlock(genome);
    if (fromBytes) return fromBytes;
  }
  return bodies.get(id) ?? null;
}

function rulesOfNode(record: Loose): string[] | null {
  const direct = ruleTexts(pick(record, "rules", "type_rules", "rule_texts"));
  if (direct) return direct;
  const genome = record.type_genome;
  if (isRecord(genome)) return ruleTexts(pick(genome, "rules", "rule_texts"));
  return null;
}

function normalizeNode(raw: unknown, bodies: Map<number, Uint8Array>): SpeciesNode | null {
  if (!isRecord(raw)) return null;
  const id = nullableNumber(pick(raw, "id", "species"));
  if (id === null) return null;
  return {
    id,
    parent: nullableNumber(pick(raw, "parent", "parent_id", "parent_species")),
    born: numberOr(pick(raw, "born", "born_tick"), 0),
    extinct: nullableNumber(pick(raw, "extinct", "extinct_tick")),
    peak: numberOr(pick(raw, "peak", "peak_population"), 0),
    name: stringOr(raw.name, `Species ${id}`),
    epithet: nullableString(pick(raw, "epithet", "trait")),
    body: bodyOfNode(raw, bodies, id),
    rules: rulesOfNode(raw),
    population: nullableNumber(pick(raw, "population", "alive", "count")),
  };
}

function bodiesOf(raw: unknown): Map<number, Uint8Array> {
  const bodies = new Map<number, Uint8Array>();
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!isRecord(entry)) continue;
      const id = nullableNumber(pick(entry, "species", "id"));
      const block = byteBlock(pick(entry, "body", "body_block"));
      if (id !== null && block) bodies.set(id, block);
    }
  } else if (isRecord(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      const id = Number(key);
      const block = byteBlock(value);
      if (Number.isFinite(id) && block) bodies.set(id, block);
    }
  }
  return bodies;
}

export function normalizeOriginTree(raw: unknown): OriginTree {
  const record = isRecord(raw) ? raw : null;
  const list = Array.isArray(raw) ? raw : record && Array.isArray(record.nodes) ? record.nodes : [];
  const bodies = record ? bodiesOf(pick(record, "bodies", "living", "living_bodies")) : new Map<number, Uint8Array>();
  const nodes = compact(list.map((entry) => normalizeNode(entry, bodies)));
  nodes.sort((a, b) => a.born - b.born || a.id - b.id);
  return { nodes };
}

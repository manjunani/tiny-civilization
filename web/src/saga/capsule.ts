import { ENDING_KINDS, TECHNOLOGIES, type Capsule, type EndingKind, type Technology } from "../sim/types";

export const CAPSULE_MAX_BYTES = 4096;
const CAPSULE_KEYS = ["v", "seed", "year", "ending", "epitaph", "people", "places", "techs", "faith", "motto", "check"] as const;
const REQUIRED_KEYS = ["v", "seed", "year", "ending", "epitaph", "check"] as const;
const UNSAFE_CHARS = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
const MARKUP = /[<>]/;
const UNIT_SEPARATOR = "\u001f";
const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const FNV_MASK = 0xffffffffffffffffn;

export type CapsuleRead = { ok: true; capsule: Capsule; seedText: string; text: string } | { ok: false; error: string };

function fail(error: string): CapsuleRead {
  return { ok: false, error };
}

function plainWithin(value: unknown, limit: number): value is string {
  if (typeof value !== "string") return false;
  if (value.length === 0 || value.trim() !== value) return false;
  if (Array.from(value).length > limit) return false;
  return !UNSAFE_CHARS.test(value) && !MARKUP.test(value);
}

function plainList(value: unknown, max: number, limit: number): value is string[] {
  return Array.isArray(value) && value.length <= max && value.every((entry) => plainWithin(entry, limit));
}

function seedDigits(text: string, parsed: number): string | null {
  const match = /"seed"\s*:\s*(\d{1,20})\s*[,}]/.exec(text);
  if (match) return (match[1] as string).replace(/^0+(?=\d)/, "");
  return Number.isSafeInteger(parsed) ? String(parsed) : null;
}

export function fnv1a64(text: string): string {
  let hash = FNV_OFFSET;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= BigInt(byte);
    hash = (hash * FNV_PRIME) & FNV_MASK;
  }
  return hash.toString(16).padStart(16, "0");
}

export function capsuleCanonical(capsule: Capsule, seedText: string = String(capsule.seed)): string {
  return [
    capsule.v,
    seedText,
    capsule.year,
    capsule.ending,
    capsule.epitaph,
    capsule.people.join(UNIT_SEPARATOR),
    capsule.places.join(UNIT_SEPARATOR),
    capsule.techs.join(","),
    capsule.faith ?? "",
    capsule.motto ?? "",
  ].join("|");
}

export function parseCapsuleText(text: string): CapsuleRead {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes === 0) return fail("The file is empty.");
  if (bytes > CAPSULE_MAX_BYTES) return fail(`A time capsule is at most ${CAPSULE_MAX_BYTES} bytes; this file has ${bytes}.`);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail("This is not a time capsule: the file is not JSON.");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return fail("This is not a time capsule: it holds no object.");
  const record = raw as Record<string, unknown>;
  const unknown = Object.keys(record).filter((key) => !(CAPSULE_KEYS as readonly string[]).includes(key));
  if (unknown.length > 0) return fail(`This is not a time capsule: it has fields a capsule never has (${unknown.slice(0, 3).join(", ")}).`);
  const missing = REQUIRED_KEYS.filter((key) => !(key in record));
  if (missing.length > 0) return fail(`This is not a time capsule: it lacks ${missing.join(", ")}.`);
  if (record.v !== 1) return fail("This capsule was made by another version of Tiny Civilization (version 1 is read here).");
  const seed = record.seed;
  if (typeof seed !== "number" || !Number.isInteger(seed) || seed < 0) return fail("The capsule's seed is not a whole number.");
  const seedText = seedDigits(text, seed);
  if (seedText === null) return fail("The capsule's seed could not be read exactly.");
  const year = record.year;
  if (typeof year !== "number" || !Number.isInteger(year) || year < 0 || year > 100_000) return fail("The capsule's year is out of range.");
  if (typeof record.ending !== "string" || !(ENDING_KINDS as readonly string[]).includes(record.ending)) return fail("The capsule names an ending this world does not know.");
  if (!plainWithin(record.epitaph, 400)) return fail("The capsule's epitaph must be 1 to 400 plain characters, without markup.");
  const people = record.people ?? [];
  if (!plainList(people, 12, 24)) return fail("The capsule's people must be at most 12 plain names of up to 24 characters.");
  const places = record.places ?? [];
  if (!plainList(places, 8, 32)) return fail("The capsule's places must be at most 8 plain names of up to 32 characters.");
  const techs = record.techs ?? [];
  if (
    !Array.isArray(techs) ||
    techs.length > 16 ||
    techs.some((tech, index) => typeof tech !== "string" || !(TECHNOLOGIES as readonly string[]).includes(tech) || techs.indexOf(tech) !== index)
  ) {
    return fail("The capsule's discoveries must be at most 16 known technologies, each once.");
  }
  const faith = record.faith ?? null;
  const motto = record.motto ?? null;
  if (faith !== null && !plainWithin(faith, 60)) return fail("The capsule's faith must be up to 60 plain characters.");
  if (motto !== null && !plainWithin(motto, 60)) return fail("The capsule's motto must be up to 60 plain characters.");
  if (typeof record.check !== "string" || !/^[0-9a-f]{16}$/.test(record.check)) return fail("The capsule's seal is missing or malformed.");
  const capsule: Capsule = {
    v: 1,
    seed,
    year,
    ending: record.ending as EndingKind,
    epitaph: record.epitaph as string,
    people: people as string[],
    places: places as string[],
    techs: techs as Technology[],
    faith: faith as string | null,
    motto: motto as string | null,
    check: record.check,
  };
  if (fnv1a64(capsuleCanonical(capsule, seedText)) !== capsule.check) {
    return fail("The capsule's seal does not match its contents: the file was changed or damaged.");
  }
  return { ok: true, capsule, seedText, text };
}

export async function readCapsuleFile(file: Blob): Promise<CapsuleRead> {
  if (file.size === 0) return fail("The file is empty.");
  if (file.size > CAPSULE_MAX_BYTES) return fail(`A time capsule is at most ${CAPSULE_MAX_BYTES} bytes; this file has ${file.size}.`);
  let text: string;
  try {
    text = await file.text();
  } catch {
    return fail("The file could not be read.");
  }
  return parseCapsuleText(text);
}

export function capsuleFileName(seed: number | string, year: number): string {
  const cleanSeed = String(seed).replace(/[^0-9]/g, "") || "world";
  return `capsule-${cleanSeed}-y${Math.max(0, Math.floor(year))}.json`;
}

export function capsuleCommandSafe(read: { capsule: Capsule; seedText: string }): boolean {
  return Number.isSafeInteger(read.capsule.seed) && String(read.capsule.seed) === read.seedText;
}

export interface CapsuleSummary {
  title: string;
  epitaph: string;
  lines: string[];
}

export function capsuleSummary(capsule: Capsule): CapsuleSummary {
  const lines: string[] = [];
  if (capsule.places.length > 0) lines.push(`Places: ${capsule.places.join(", ")}`);
  if (capsule.people.length > 0) lines.push(`People: ${capsule.people.join(", ")}`);
  if (capsule.techs.length > 0) lines.push(`They knew: ${capsule.techs.join(", ")}`);
  if (capsule.faith) lines.push(`Faith: ${capsule.faith}`);
  if (capsule.motto) lines.push(`Motto: ${capsule.motto}`);
  return { title: `A world that ended by ${capsule.ending} in Year ${capsule.year}`, epitaph: capsule.epitaph, lines };
}

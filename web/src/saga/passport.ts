export const PASSPORT_TOKEN_MAX = 3072;
export const PASSPORT_MAX_LIVES = 8;
export const PASSPORT_MAX_TITLES = 8;
export const PASSPORT_MAX_FRIENDS = 8;
export const PASSPORT_NOT_VERIFIED = "Not verified by this page: only the server that signed it can check the seal.";

const UNSAFE = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
const MARKUP = /[<>]/;
const LIFE_KEYS = ["seed", "years", "occupation", "friends", "ending"] as const;
const PASSPORT_KEYS = ["v", "name", "lives", "titles"] as const;

export interface PastLifeView {
  seed: string;
  years: number;
  occupation: string;
  friends: string[];
  ending: string;
}

export interface CurrentLife {
  years: number;
  occupation: string;
  place: string | null;
  friends: string[];
}

export interface PassportModel {
  name: string;
  lives: PastLifeView[];
  pastLivesCount: number;
  latestOccupation: string | null;
  titles: string[];
  current: CurrentLife | null;
  source: "token" | "world";
}

export type PassportDecode = { ok: true; passport: PassportModel } | { ok: false; error: string };

function fail(error: string): PassportDecode {
  return { ok: false, error };
}

function plain(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && Array.from(value).length <= limit && !UNSAFE.test(value) && !MARKUP.test(value);
}

function base64UrlToText(input: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input) || input.length % 4 === 1) return null;
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function rawSeeds(text: string): string[] {
  const seeds: string[] = [];
  const pattern = /"seed"\s*:\s*(\d{1,20})/g;
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) seeds.push(match[1] as string);
  return seeds;
}

export function humanOccupation(value: string): string {
  return value.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}

export function decodePassportToken(token: string): PassportDecode {
  const trimmed = token.trim();
  if (trimmed.length === 0) return fail("Paste a passport token first.");
  if (trimmed.length > PASSPORT_TOKEN_MAX) return fail(`A passport token is at most ${PASSPORT_TOKEN_MAX} characters; this one has ${trimmed.length}.`);
  const parts = trimmed.split(".");
  if (parts.length !== 2 || (parts[0] as string).length === 0 || (parts[1] as string).length === 0) return fail("A passport token has two parts joined by a dot.");
  const text = base64UrlToText(parts[0] as string);
  if (text === null) return fail("The token's first part is not base64url text.");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail("The token does not hold a passport.");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return fail("The token does not hold a passport.");
  const record = raw as Record<string, unknown>;
  if (Object.keys(record).some((key) => !(PASSPORT_KEYS as readonly string[]).includes(key))) return fail("The token holds fields a passport never has.");
  if (record.v !== 1) return fail("This passport was made by another version (version 1 is read here).");
  if (!plain(record.name, 24)) return fail("The passport's name must be 1 to 24 plain characters.");
  const livesRaw = record.lives ?? [];
  const titlesRaw = record.titles ?? [];
  if (!Array.isArray(livesRaw) || livesRaw.length > PASSPORT_MAX_LIVES) return fail(`A passport holds at most ${PASSPORT_MAX_LIVES} lives.`);
  if (!Array.isArray(titlesRaw) || titlesRaw.length > PASSPORT_MAX_TITLES || !titlesRaw.every((title) => plain(title, 48))) {
    return fail(`A passport holds at most ${PASSPORT_MAX_TITLES} plain titles.`);
  }
  const seeds = rawSeeds(text);
  const lives: PastLifeView[] = [];
  for (const [index, entry] of livesRaw.entries()) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return fail("A past life in the passport is malformed.");
    const life = entry as Record<string, unknown>;
    if (Object.keys(life).some((key) => !(LIFE_KEYS as readonly string[]).includes(key))) return fail("A past life holds unknown fields.");
    const { seed, years, occupation, ending } = life;
    const friends = life.friends ?? [];
    if (typeof seed !== "number" || !Number.isInteger(seed) || seed < 0) return fail("A past life has no world seed.");
    if (typeof years !== "number" || !Number.isInteger(years) || years < 0 || years > 100_000) return fail("A past life has an impossible length.");
    if (!plain(occupation, 24) || !plain(ending, 80)) return fail("A past life's occupation and ending must be plain text.");
    if (!Array.isArray(friends) || friends.length > PASSPORT_MAX_FRIENDS || !friends.every((friend) => plain(friend, 24))) return fail("A past life's friends must be plain names.");
    lives.push({ seed: seeds[index] ?? String(seed), years, occupation, friends: friends as string[], ending });
  }
  const last = lives[lives.length - 1];
  return {
    ok: true,
    passport: {
      name: record.name,
      lives,
      pastLivesCount: lives.length,
      latestOccupation: last ? humanOccupation(last.occupation) : null,
      titles: titlesRaw as string[],
      current: null,
      source: "token",
    },
  };
}

export interface StrangerClaim {
  lives: number;
  occupation: string | null;
  title: string | null;
}

export function parseStrangerText(text: string): StrangerClaim | null {
  const match = /speak of (\d+) other li(?:fe|ves)(?:, once as an? ([^;]+?))?(?:; some call them (.+?))?\.?$/.exec(text);
  if (!match) return null;
  return { lives: Number(match[1]), occupation: match[2]?.trim() || null, title: match[3]?.trim() || null };
}

export function parsePassportMemory(text: string): number | null {
  const match = /Remembers (\d+) other li(?:fe|ves)/.exec(text);
  return match ? Number(match[1]) : null;
}

export interface WorldPassportInput {
  name: string;
  claim: StrangerClaim | null;
  memoryLives: number | null;
  titles: readonly string[];
  current: CurrentLife | null;
}

export function passportFromWorld(input: WorldPassportInput): PassportModel {
  const titles: string[] = [];
  for (const title of [input.claim?.title ?? null, ...input.titles]) {
    if (title && !titles.includes(title)) titles.push(title);
    if (titles.length >= PASSPORT_MAX_TITLES) break;
  }
  return {
    name: input.name,
    lives: [],
    pastLivesCount: Math.max(input.claim?.lives ?? 0, input.memoryLives ?? 0),
    latestOccupation: input.claim?.occupation ?? null,
    titles,
    current: input.current,
    source: "world",
  };
}

export type PassportFormat = "4:5" | "9:16";
export type PassportMeasure = (text: string, size: number) => number;

export const PASSPORT_SIZES: Record<PassportFormat, { width: number; height: number }> = {
  "4:5": { width: 1080, height: 1350 },
  "9:16": { width: 1080, height: 1920 },
};

export const PASSPORT_STAMP_CAP: Record<PassportFormat, number> = { "4:5": 4, "9:16": 6 };

export interface PassportStamp {
  x: number;
  y: number;
  width: number;
  height: number;
  heading: string;
  lines: string[];
  current: boolean;
}

export interface PassportLine {
  text: string;
  y: number;
  size: number;
}

export interface PassportLayout {
  format: PassportFormat;
  width: number;
  height: number;
  inset: number;
  title: PassportLine;
  subtitle: PassportLine;
  stamps: PassportStamp[];
  hiddenLives: number;
  titlesHeading: PassportLine | null;
  titles: PassportLine[];
  footer: PassportLine;
  notice: PassportLine | null;
}

export const approximateMeasure: PassportMeasure = (text, size) => Array.from(text).length * size * 0.55;

export function wrapText(text: string, maxWidth: number, size: number, measure: PassportMeasure, maxLines: number): string[] {
  const words = text.split(/\s+/).filter((word) => word.length > 0);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line.length === 0 ? word : `${line} ${word}`;
    if (measure(candidate, size) <= maxWidth || line.length === 0) {
      line = candidate;
      continue;
    }
    lines.push(line);
    line = word;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && line.length > 0) lines.push(line);
  if (lines.length === maxLines && lines.join(" ").length < words.join(" ").length) {
    let last = lines[maxLines - 1] as string;
    while (last.length > 1 && measure(`${last}…`, size) > maxWidth) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last.trimEnd()}…`;
  }
  return lines.map((entry) => {
    let fitted = entry;
    while (fitted.length > 1 && measure(fitted, size) > maxWidth) fitted = fitted.slice(0, -2) + "…";
    return fitted;
  });
}

function lifeLines(life: PastLifeView): { heading: string; text: string[] } {
  const text = [`${life.years} ${life.years === 1 ? "year" : "years"} as a ${humanOccupation(life.occupation)}`, life.ending];
  if (life.friends.length > 0) text.push(`Friends: ${life.friends.slice(0, 3).join(", ")}`);
  return { heading: `World ${life.seed}`, text };
}

function stampEntries(model: PassportModel): { heading: string; text: string[]; current: boolean }[] {
  const entries: { heading: string; text: string[]; current: boolean }[] = [];
  if (model.current) {
    const text = [`${model.current.years} ${model.current.years === 1 ? "year" : "years"} so far as a ${humanOccupation(model.current.occupation)}`];
    if (model.current.place) text.push(`Lives in ${model.current.place}`);
    if (model.current.friends.length > 0) text.push(`Friends: ${model.current.friends.slice(0, 3).join(", ")}`);
    entries.push({ heading: "This life", text, current: true });
  }
  if (model.lives.length > 0) {
    for (const life of model.lives.slice().reverse()) entries.push({ ...lifeLines(life), current: false });
  } else if (model.pastLivesCount > 0) {
    const text = [`${model.pastLivesCount} ${model.pastLivesCount === 1 ? "other life" : "other lives"} in other worlds`];
    if (model.latestOccupation) text.push(`once as a ${model.latestOccupation}`);
    entries.push({ heading: "Earlier lives", text, current: false });
  }
  return entries;
}

export function passportCardLayout(model: PassportModel, format: PassportFormat, measure: PassportMeasure = approximateMeasure): PassportLayout {
  const { width, height } = PASSPORT_SIZES[format];
  const tall = format === "9:16";
  const inset = 72;
  const inner = width - inset * 2;
  const titleSize = tall ? 84 : 76;
  const title: PassportLine = { text: wrapText(model.name, inner, titleSize, measure, 1)[0] ?? model.name, y: inset + 150, size: titleSize };
  const totalLives = model.lives.length > 0 ? model.lives.length : model.pastLivesCount;
  const subtitle: PassportLine = {
    text: totalLives === 0 ? "A first life, carried in no passport yet" : `${totalLives} ${totalLives === 1 ? "life" : "lives"} in other worlds`,
    y: title.y + 64,
    size: 34,
  };
  const entries = stampEntries(model);
  const cap = PASSPORT_STAMP_CAP[format];
  const shown = entries.slice(0, cap);
  const stampSize = 26;
  const gap = 28;
  const columns = 2;
  const stampWidth = (inner - gap) / columns;
  const stampHeight = tall ? 250 : 220;
  const top = subtitle.y + 60;
  const stamps: PassportStamp[] = shown.map((entry, index) => ({
    x: inset + (index % columns) * (stampWidth + gap),
    y: top + Math.floor(index / columns) * (stampHeight + gap),
    width: stampWidth,
    height: stampHeight,
    heading: wrapText(entry.heading, stampWidth - 48, 30, measure, 1)[0] ?? entry.heading,
    lines: entry.text.flatMap((line) => wrapText(line, stampWidth - 48, stampSize, measure, 2)).slice(0, tall ? 6 : 5),
    current: entry.current,
  }));
  const pastShown = shown.filter((entry) => !entry.current).length;
  const pastAll = entries.filter((entry) => !entry.current).length;
  const hiddenLives = model.lives.length > 0 ? model.lives.length - pastShown : Math.max(0, pastAll - pastShown);
  const rows = Math.ceil(stamps.length / columns);
  let cursor = top + rows * (stampHeight + gap) + 40;
  const titleCap = tall ? 8 : 4;
  const titles: PassportLine[] = [];
  let titlesHeading: PassportLine | null = null;
  if (model.titles.length > 0) {
    titlesHeading = { text: "Known as", y: cursor, size: 28 };
    cursor += 50;
    for (const entry of model.titles.slice(0, titleCap)) {
      for (const line of wrapText(entry, inner, 34, measure, 2)) {
        titles.push({ text: line, y: cursor, size: 34 });
        cursor += 46;
      }
    }
  }
  const footer: PassportLine = { text: "Tiny Civilization · agent passport", y: height - inset - 20, size: 26 };
  const notice: PassportLine | null =
    model.source === "token" ? { text: wrapText(PASSPORT_NOT_VERIFIED, inner, 22, measure, 1)[0] ?? "", y: footer.y - 44, size: 22 } : null;
  return { format, width, height, inset, title, subtitle, stamps, hiddenLives, titlesHeading, titles, footer, notice };
}

export function passportFileName(name: string, format: PassportFormat): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "agent";
  return `passport-${slug}-${format === "4:5" ? "4x5" : "9x16"}.png`;
}

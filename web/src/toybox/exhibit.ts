import { eventDrama } from "../director/drama";
import { hasLocation } from "../sim/eventTiers";
import { commandsAllowedIn, isLogEntry, simVersionText } from "../sim/replay";
import { TILE_KINDS, type ChronicleEntry, type CivEvent, type CommandLogEntry, type Frame, type MapKind } from "../sim/types";
import type { WorldSettings } from "../store";
import { humanizeTitle, yearOfTick } from "../story/chronicleText";
import { cleanInteger, cleanNumber, cleanText, FileRefused, isRecord, requireFormat } from "./files";
import { settingsFromRecord } from "./gallery";

export const EXHIBIT_FORMAT = "tiny-civilization-exhibit";
export const EXHIBIT_VERSION = 1;
export const MAX_EXHIBIT_BYTES = 2 * 1024 * 1024;
export const MAX_MAP_SIDE = 512;
export const MAX_CHRONICLE = 400;
export const MAX_NOTABLE = 12;
export const MAX_PLACES = 64;
export const MAX_COMMANDS = 5000;
const MAX_SEED = 2 ** 32 - 1;
const TICKS_PER_YEAR = 720;

export interface ExhibitPlace {
  name: string;
  x: number;
  y: number;
  note: string;
}

export interface ExhibitCitizen {
  name: string;
  note: string;
  x: number | null;
  y: number | null;
}

export interface ExhibitChapter {
  year: number;
  era: string;
  title: string;
  text: string;
}

export interface Exhibit {
  title: string;
  exportedOn: string;
  source: "local" | "live";
  seed: number | null;
  settings: WorldSettings | null;
  tick: number | null;
  year: number;
  era: string;
  population: number;
  maxRung: number;
  map: { width: number; height: number; wrap: boolean; tiles: Uint8Array };
  settlements: (ExhibitPlace & { population: number })[];
  ruins: ExhibitPlace[];
  notable: ExhibitCitizen[];
  chronicle: ExhibitChapter[];
  epitaph: string;
  commands: CommandLogEntry[];
  simVersion: string | null;
}

export interface ExhibitInput {
  title?: string;
  source: "local" | "live";
  seed: number | null;
  settings: WorldSettings | null;
  map: { width: number; height: number; kind: MapKind; tiles: ArrayLike<number> };
  frame: Frame;
  events: readonly CivEvent[];
  chronicle: readonly ChronicleEntry[];
  names: Readonly<Record<number, string>>;
  commands: readonly CommandLogEntry[];
  today: string;
}

export function encodeRuns(tiles: ArrayLike<number>): number[] {
  const runs: number[] = [];
  let index = 0;
  while (index < tiles.length) {
    const kind = (tiles[index] as number) & 0xff;
    let count = 1;
    while (index + count < tiles.length && ((tiles[index + count] as number) & 0xff) === kind) count += 1;
    runs.push(kind, count);
    index += count;
  }
  return runs;
}

export function decodeRuns(runs: unknown, width: number, height: number): Uint8Array {
  const area = width * height;
  if (!Array.isArray(runs) || runs.length % 2 !== 0 || runs.length > area * 2) throw new FileRefused("The exhibit map is damaged.");
  const tiles = new Uint8Array(area);
  let cursor = 0;
  for (let index = 0; index < runs.length; index += 2) {
    const kind = cleanInteger(runs[index], 0, 255);
    const count = cleanInteger(runs[index + 1], 1, area);
    if (kind === null || count === null || cursor + count > area) throw new FileRefused("The exhibit map is damaged.");
    tiles.fill(kind >= TILE_KINDS.length ? 255 : kind, cursor, cursor + count);
    cursor += count;
  }
  if (cursor !== area) throw new FileRefused("The exhibit map does not fill its own size.");
  return tiles;
}

function foundedName(text: string): string | null {
  const match = /^(.+?) founded\b/.exec(text.trim());
  return match ? (match[1] as string).trim() : null;
}

export function ruinsOf(frame: Frame, events: readonly CivEvent[]): ExhibitPlace[] {
  const alive = new Set(frame.settlements.map((settlement) => settlement.name));
  const ruins = new Map<string, ExhibitPlace>();
  for (const event of events) {
    if (event.kind !== "SettlementFounded" || !hasLocation(event)) continue;
    const name = foundedName(event.text);
    if (!name || alive.has(name)) continue;
    ruins.set(name, { name, x: event.x, y: event.y, note: `Founded in year ${yearOfTick(event.tick)}, gone by the end.` });
  }
  for (const ruin of (frame.ruins ?? []).slice(0, MAX_PLACES)) {
    const wonders = ruin.wonders.length > 0 ? ` Its broken stones: ${ruin.wonders.join(", ")}.` : "";
    const note = `Years ${ruin.founded_year} to ${ruin.fell_year}, up to ${ruin.peak_population} people.${wonders}`;
    ruins.set(ruin.name, { name: ruin.name, x: ruin.x, y: ruin.y, note: cleanText(note, 140, "A ruin.") });
  }
  return Array.from(ruins.values()).slice(0, MAX_PLACES);
}

export function notableCitizens(events: readonly CivEvent[], names: Readonly<Record<number, string>>): ExhibitCitizen[] {
  const tally = new Map<number, { score: number; best: CivEvent; bestDrama: number }>();
  for (const event of events) {
    const drama = eventDrama(event);
    if (!(drama > 0)) continue;
    event.citizens.slice(0, 3).forEach((id, position) => {
      const weight = position === 0 ? drama : drama / 2;
      const known = tally.get(id);
      if (!known) tally.set(id, { score: weight, best: event, bestDrama: drama });
      else {
        known.score += weight;
        if (drama >= known.bestDrama) {
          known.best = event;
          known.bestDrama = drama;
        }
      }
    });
  }
  return Array.from(tally.entries())
    .sort((a, b) => b[1].score - a[1].score || a[0] - b[0])
    .slice(0, MAX_NOTABLE)
    .map(([id, entry]) => ({
      name: cleanText(names[id], 40, `Citizen #${id}`),
      note: cleanText(`Year ${yearOfTick(entry.best.tick)}: ${entry.best.text}`, 180, ""),
      x: hasLocation(entry.best) ? entry.best.x : null,
      y: hasLocation(entry.best) ? entry.best.y : null,
    }));
}

export function epitaphFor(frame: Frame, events: readonly CivEvent[]): string {
  const year = Math.max(1, Math.floor(frame.year));
  const biggest = frame.settlements.reduce<Frame["settlements"][number] | null>((best, entry) => (!best || entry.population > best.population ? entry : best), null);
  const home = biggest ? biggest.name : "the open country";
  const others = Math.max(0, frame.settlements.length - 1);
  const where = others > 0 ? `${home} and ${others} other ${others === 1 ? "settlement" : "settlements"}` : home;
  const ending =
    frame.stats.population <= 0
      ? `By year ${year} the last of them was gone.`
      : `In year ${year}, ${frame.stats.population} of them were still alive.`;
  let remembered = "";
  let bestDrama = 0;
  for (const event of events) {
    const drama = eventDrama(event);
    if (drama > bestDrama && event.text.trim().length > 0) {
      bestDrama = drama;
      remembered = event.text.trim();
    }
  }
  const rung = frame.stats.max_rung > 0 ? ` and rung ${frame.stats.max_rung} of the Escape Ladder` : "";
  const parts = [`Here lie the people of ${where}.`, `They reached the ${String(frame.stats.era)} era${rung}.`, ending];
  if (remembered) parts.push(`Remember them for this: ${remembered}`);
  return cleanText(parts.join(" "), 600, "");
}

export function buildExhibit(input: ExhibitInput): Record<string, unknown> {
  const { frame } = input;
  return {
    format: EXHIBIT_FORMAT,
    version: EXHIBIT_VERSION,
    title: cleanText(input.title, 80, input.seed !== null ? `World ${input.seed}, year ${Math.max(1, Math.floor(frame.year))}` : `A shared world, year ${Math.max(1, Math.floor(frame.year))}`),
    exportedOn: input.today,
    source: input.source,
    seed: input.seed,
    settings: input.settings
      ? {
          mode: input.settings.mode,
          scenario: input.settings.scenario,
          map: input.settings.map,
          cradle: input.settings.start,
          citizens: input.settings.citizens,
          firewall: input.settings.firewall,
        }
      : null,
    tick: frame.tick,
    simVersion: simVersionText(frame.sim_version),
    year: Math.max(1, Math.floor(frame.year)),
    era: String(frame.stats.era),
    population: frame.stats.population,
    maxRung: frame.stats.max_rung,
    map: { width: input.map.width, height: input.map.height, kind: input.map.kind, runs: encodeRuns(input.map.tiles) },
    settlements: frame.settlements.slice(0, MAX_PLACES).map((settlement) => ({
      name: settlement.name,
      x: settlement.x,
      y: settlement.y,
      population: settlement.population,
      note: settlement.culture?.motto ? `Motto: ${settlement.culture.motto}` : "",
    })),
    ruins: ruinsOf(frame, input.events),
    notable: notableCitizens(input.events, input.names),
    chronicle: input.chronicle.slice(-MAX_CHRONICLE).map((entry) => ({
      year: yearOfTick(entry.tick, TICKS_PER_YEAR),
      era: String(entry.era),
      title: humanizeTitle(entry.title),
      text: entry.text,
    })),
    epitaph: epitaphFor(frame, input.events),
    commands: input.commands.slice(0, MAX_COMMANDS),
  };
}

function parsePlace(raw: unknown, width: number, height: number): ExhibitPlace | null {
  if (!isRecord(raw)) return null;
  const x = cleanNumber(raw.x, 0, width - 1);
  const y = cleanNumber(raw.y, 0, height - 1);
  const name = cleanText(raw.name, 48, "");
  if (x === null || y === null || name.length === 0) return null;
  return { name, x, y, note: cleanText(raw.note, 160, "") };
}

function places(value: unknown, width: number, height: number): ExhibitPlace[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_PLACES)
    .map((raw) => parsePlace(raw, width, height))
    .filter((place): place is ExhibitPlace => place !== null);
}

export function parseExhibit(value: unknown): Exhibit {
  const file = requireFormat(value, EXHIBIT_FORMAT, EXHIBIT_VERSION, "museum exhibit");
  const map = file.map;
  if (!isRecord(map)) throw new FileRefused("That exhibit has no map.");
  const width = cleanInteger(map.width, 1, MAX_MAP_SIDE);
  const height = cleanInteger(map.height, 1, MAX_MAP_SIDE);
  if (width === null || height === null) throw new FileRefused("That exhibit's map size is out of range.");
  const tiles = decodeRuns(map.runs, width, height);
  const seed = file.seed === null || file.seed === undefined ? null : cleanInteger(file.seed, 0, MAX_SEED);
  const settings = isRecord(file.settings) ? settingsFromRecord(file.settings) : null;
  const rawCommands = Array.isArray(file.commands) ? file.commands : [];
  if (rawCommands.length > MAX_COMMANDS) throw new FileRefused(`That exhibit has more than ${MAX_COMMANDS} commands.`);
  const commands = seed !== null && settings ? commandsAllowedIn(settings.mode, rawCommands.filter(isLogEntry)) : [];
  const settlements = (Array.isArray(file.settlements) ? file.settlements.slice(0, MAX_PLACES) : []).flatMap((raw) => {
    const place = parsePlace(raw, width, height);
    if (!place || !isRecord(raw)) return [];
    return [{ ...place, population: Math.round(cleanNumber(raw.population, 0, 1e6) ?? 0) }];
  });
  const notable: ExhibitCitizen[] = (Array.isArray(file.notable) ? file.notable.slice(0, MAX_NOTABLE) : []).filter(isRecord).map((raw) => ({
    name: cleanText(raw.name, 40, "Someone"),
    note: cleanText(raw.note, 180, ""),
    x: cleanNumber(raw.x, 0, width - 1),
    y: cleanNumber(raw.y, 0, height - 1),
  }));
  const chronicle: ExhibitChapter[] = (Array.isArray(file.chronicle) ? file.chronicle.slice(0, MAX_CHRONICLE) : []).filter(isRecord).map((raw) => ({
    year: cleanInteger(raw.year, 1, 1_000_000) ?? 1,
    era: cleanText(raw.era, 24, ""),
    title: cleanText(raw.title, 120, ""),
    text: cleanText(raw.text, 600, ""),
  }));
  const source = file.source === "live" ? "live" : "local";
  return {
    title: cleanText(file.title, 80, "An exhibit"),
    exportedOn: cleanText(file.exportedOn, 32, ""),
    source,
    seed,
    settings,
    tick: cleanInteger(file.tick, 0, 1_000_000_000),
    year: cleanInteger(file.year, 1, 1_000_000) ?? 1,
    era: cleanText(file.era, 24, "Stone"),
    population: Math.round(cleanNumber(file.population, 0, 1e6) ?? 0),
    maxRung: cleanInteger(file.maxRung, 0, 99) ?? 0,
    map: { width, height, wrap: map.kind === "Earth", tiles },
    settlements,
    ruins: places(file.ruins, width, height),
    notable,
    chronicle,
    epitaph: cleanText(file.epitaph, 600, ""),
    commands,
    simVersion: simVersionText(file.simVersion),
  };
}

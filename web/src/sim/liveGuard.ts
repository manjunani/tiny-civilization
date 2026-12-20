import { SPECTATOR_COLD_KEYS } from "./compact";
import { isFrameMessageType } from "./frameDelta";
import { COLD_LIST_KEYS, type ChronicleEntry, type CitizenDetail, type Frame } from "./types";

export const LIVE_LIMITS = {
  mapSide: 4096,
  mapTiles: 1 << 20,
  citizens: 20_000,
  buildings: 50_000,
  settlements: 2_000,
  events: 5_000,
  tileChanges: 100_000,
  listItems: 5_000,
  textChars: 4_000,
  chronicleEntries: 5_000,
} as const;

type Shape = Record<string, unknown>;

function isRecord(value: unknown): value is Shape {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isShortText(value: unknown): value is string {
  return typeof value === "string" && value.length <= LIVE_LIMITS.textChars;
}

function isOptionalText(value: unknown): boolean {
  return value === undefined || value === null || isShortText(value);
}

function isOptionalNumber(value: unknown): boolean {
  return value === undefined || value === null || isFiniteNumber(value);
}

function isListOf(value: unknown, max: number, item: (entry: unknown) => boolean): boolean {
  if (value === undefined || value === null) return true;
  if (!Array.isArray(value) || value.length > max) return false;
  for (const entry of value) if (!item(entry)) return false;
  return true;
}

function isCitizenSummary(value: unknown): boolean {
  return isRecord(value) && isFiniteNumber(value.id) && isFiniteNumber(value.x) && isFiniteNumber(value.y) && isOptionalText(value.name);
}

function isBuilding(value: unknown): boolean {
  return isRecord(value) && isFiniteNumber(value.id) && isFiniteNumber(value.x) && isFiniteNumber(value.y) && isShortText(value.kind);
}

function isSettlement(value: unknown): boolean {
  return isRecord(value) && isFiniteNumber(value.id) && isShortText(value.name) && isOptionalNumber(value.x) && isOptionalNumber(value.y);
}

function isEvent(value: unknown): boolean {
  return (
    isRecord(value) &&
    isFiniteNumber(value.id) &&
    isFiniteNumber(value.tick) &&
    isShortText(value.kind) &&
    isShortText(value.text) &&
    isListOf(value.citizens, LIVE_LIMITS.listItems, isFiniteNumber)
  );
}

function isTileChange(value: unknown): boolean {
  return isRecord(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y) && isFiniteNumber(value.kind);
}

function isColdPayload(value: unknown): boolean {
  if (value === undefined || value === null || Array.isArray(value)) return isListOf(value, LIVE_LIMITS.listItems, isRecord);
  if (!isRecord(value)) return false;
  return isListOf(value.items ?? value.list ?? value.values ?? value.data, LIVE_LIMITS.listItems, isRecord);
}

function hasSaneColdLists(value: Shape): boolean {
  const holders = [value, isRecord(value.cold) ? value.cold : null, isRecord(value.lists) ? value.lists : null];
  for (const holder of holders) {
    if (holder === null) continue;
    for (const key of COLD_LIST_KEYS) if (!isColdPayload(holder[key])) return false;
  }
  return true;
}

export function isLiveFrame(value: unknown): value is Frame {
  if (!isRecord(value)) return false;
  if (!isFiniteNumber(value.tick) || value.tick < 0) return false;
  if (!isOptionalNumber(value.day) || !isOptionalNumber(value.year)) return false;
  if (!isOptionalText(value.season) || !isOptionalText(value.local_season)) return false;
  if (value.stats !== undefined && value.stats !== null && !isRecord(value.stats)) return false;
  return (
    isListOf(value.citizens, LIVE_LIMITS.citizens, isCitizenSummary) &&
    isListOf(value.buildings, LIVE_LIMITS.buildings, isBuilding) &&
    isListOf(value.settlements, LIVE_LIMITS.settlements, isSettlement) &&
    isListOf(value.events, LIVE_LIMITS.events, isEvent) &&
    isListOf(value.tile_changes, LIVE_LIMITS.tileChanges, isTileChange) &&
    isListOf(value.directives, LIVE_LIMITS.listItems, isRecord) &&
    isListOf(value.net_questions, LIVE_LIMITS.listItems, isRecord) &&
    isListOf(value.contact, LIVE_LIMITS.listItems, isRecord) &&
    isListOf(value.weather_cells, LIVE_LIMITS.mapTiles, isShortText) &&
    hasSaneColdLists(value)
  );
}

const COMPACT_ROW_CELLS = 64;
const OBJECT_PAYLOADS: ReadonlySet<string> = new Set(["legend", "kardashev", "climate", "cradle", "capsule", "scenario_brief"]);

function isNumberRow(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > COMPACT_ROW_CELLS) return false;
  for (const cell of value) if (!isFiniteNumber(cell)) return false;
  return true;
}

function isNameRow(value: unknown): boolean {
  return Array.isArray(value) && value.length <= COMPACT_ROW_CELLS && isFiniteNumber(value[0]) && isOptionalText(value[1]);
}

function isColdItem(key: string): (entry: unknown) => boolean {
  if (key === "names") return isNameRow;
  if (key === "buildings") return isBuilding;
  if (key === "settlements") return isSettlement;
  if (key === "weather_cells") return isShortText;
  if (key === "roads") return isNumberRow;
  return isRecord;
}

function coldCap(key: string): number {
  if (key === "names") return LIVE_LIMITS.citizens;
  if (key === "buildings") return LIVE_LIMITS.buildings;
  if (key === "settlements") return LIVE_LIMITS.settlements;
  if (key === "weather_cells") return LIVE_LIMITS.mapTiles;
  return LIVE_LIMITS.listItems;
}

function isCompactCold(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (!isRecord(value)) return false;
  for (const key of SPECTATOR_COLD_KEYS) {
    if (!Object.hasOwn(value, key)) continue;
    const payload = value[key];
    if (!isRecord(payload)) return false;
    if (!isOptionalNumber(payload.version)) return false;
    const items = payload.items;
    if (OBJECT_PAYLOADS.has(key)) {
      if (items !== null && items !== undefined && !isRecord(items)) return false;
      continue;
    }
    if (!isListOf(items, coldCap(key), isColdItem(key))) return false;
  }
  return true;
}

function isVersionMap(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (!isRecord(value)) return false;
  for (const key of SPECTATOR_COLD_KEYS) if (Object.hasOwn(value, key) && !isFiniteNumber(value[key])) return false;
  return true;
}

export function isLiveCompactFrame(value: unknown): value is Shape {
  if (!isRecord(value)) return false;
  const { citizens, settlement_stats: stats, cold, cold_versions: versions, ...hot } = value;
  return (
    isLiveFrame(hot) &&
    isListOf(citizens, LIVE_LIMITS.citizens, isNumberRow) &&
    isListOf(stats, LIVE_LIMITS.settlements, isNumberRow) &&
    isListOf(hot.caravans, LIVE_LIMITS.listItems, isRecord) &&
    isCompactCold(cold) &&
    isVersionMap(versions)
  );
}

export function isLiveTerrain(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const { width, height, tiles } = value;
  if (!isFiniteNumber(width) || !isFiniteNumber(height)) return false;
  if (!Number.isInteger(width) || !Number.isInteger(height)) return false;
  if (width <= 0 || height <= 0 || width > LIVE_LIMITS.mapSide || height > LIVE_LIMITS.mapSide) return false;
  if (!Array.isArray(tiles) || tiles.length !== width * height || tiles.length > LIVE_LIMITS.mapTiles) return false;
  for (const tile of tiles) if (!isFiniteNumber(tile)) return false;
  return isListOf(value.flags, LIVE_LIMITS.mapTiles, isFiniteNumber) && isListOf(value.labels, LIVE_LIMITS.listItems, isRecord);
}

export function isLiveCitizenDetail(value: unknown): value is CitizenDetail {
  return (
    isRecord(value) &&
    isFiniteNumber(value.id) &&
    isShortText(value.name) &&
    isListOf(value.memories, LIVE_LIMITS.listItems, (memory) => isRecord(memory) && isFiniteNumber(memory.tick) && isShortText(memory.kind) && isShortText(memory.text)) &&
    isListOf(value.relationships, LIVE_LIMITS.listItems, isRecord) &&
    isListOf(value.lineage, LIVE_LIMITS.listItems, isFiniteNumber)
  );
}

export function isChronicleEntry(value: unknown): value is ChronicleEntry {
  return isRecord(value) && isFiniteNumber(value.tick) && isShortText(value.era) && isShortText(value.title) && isShortText(value.text);
}

export function liveChronicle(entries: readonly unknown[]): ChronicleEntry[] {
  return entries.slice(-LIVE_LIMITS.chronicleEntries).filter(isChronicleEntry);
}

export type SpectatorMessageKind = "terrain" | "frame" | "unknown" | "malformed";

export function spectatorMessageKind(value: unknown): SpectatorMessageKind {
  if (!isRecord(value) || typeof value.type !== "string") return "malformed";
  if (value.type === "terrain") return isLiveTerrain(value.terrain) ? "terrain" : "malformed";
  if (!isFrameMessageType(value.type)) return "unknown";
  const readable = value.compact === true ? isLiveCompactFrame(value.frame) : isLiveFrame(value.frame);
  return readable ? "frame" : "malformed";
}

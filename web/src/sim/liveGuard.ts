import type { ChronicleEntry, CitizenDetail, Frame } from "./types";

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
    isListOf(value.weather_cells, LIVE_LIMITS.mapTiles, isShortText)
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

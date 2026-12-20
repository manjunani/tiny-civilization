import { settingsFromParams, simVersionText } from "../sim/replay";
import type { WorldSettings } from "../store";
import { cleanInteger, cleanText, FileRefused, isRecord, requireFormat } from "./files";
import galleryText from "./gallery.json?raw";

export const GALLERY_FORMAT = "tiny-civilization-gallery";
export const GALLERY_VERSION = 1;
export const MAX_GALLERY_ENTRIES = 200;
export const MAX_GALLERY_BYTES = 256 * 1024;
export const MAX_TITLE = 60;
export const MAX_HOOK = 140;
const MAX_SEED = 2 ** 32 - 1;

export interface GalleryEntry {
  key: string;
  seed: number;
  settings: WorldSettings;
  title: string;
  hook: string;
  simVersion: string | null;
}

export function entryKey(seed: number, settings: WorldSettings): string {
  return [seed, settings.map, settings.start ?? "-", settings.mode, settings.scenario ?? "-", settings.citizens, settings.firewall].join(":");
}

function stringParam(params: URLSearchParams, key: string, value: unknown): void {
  if (typeof value === "string" && value.length <= 32) params.set(key, value);
  else if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 9999) params.set(key, String(value));
}

export function settingsFromRecord(record: Record<string, unknown>): WorldSettings {
  const params = new URLSearchParams();
  stringParam(params, "mode", record.mode);
  stringParam(params, "scenario", record.scenario);
  stringParam(params, "map", record.map);
  stringParam(params, "start", record.cradle ?? record.start);
  stringParam(params, "citizens", record.citizens);
  stringParam(params, "firewall", record.firewall);
  return settingsFromParams(params);
}

export function parseEntry(value: unknown): GalleryEntry | null {
  if (!isRecord(value)) return null;
  const seed = cleanInteger(value.seed, 0, MAX_SEED);
  if (seed === null) return null;
  const settings = settingsFromRecord(value);
  const title = cleanText(value.title, MAX_TITLE, `Seed ${seed}`);
  const hook = cleanText(value.hook, MAX_HOOK, "");
  return { key: entryKey(seed, settings), seed, settings, title, hook, simVersion: simVersionText(value.sim) };
}

export function parseGallery(value: unknown): GalleryEntry[] {
  const file = requireFormat(value, GALLERY_FORMAT, GALLERY_VERSION, "gallery file");
  if (!Array.isArray(file.entries)) throw new FileRefused("That gallery file has no list of seeds.");
  if (file.entries.length > MAX_GALLERY_ENTRIES) throw new FileRefused(`That gallery file has more than ${MAX_GALLERY_ENTRIES} seeds.`);
  const entries: GalleryEntry[] = [];
  const keys = new Set<string>();
  for (const raw of file.entries) {
    const entry = parseEntry(raw);
    if (!entry || keys.has(entry.key)) continue;
    keys.add(entry.key);
    entries.push(entry);
  }
  return entries;
}

export function mergeGallery(existing: readonly GalleryEntry[], incoming: readonly GalleryEntry[]): GalleryEntry[] {
  const merged = existing.slice();
  const keys = new Set(existing.map((entry) => entry.key));
  for (const entry of incoming) {
    if (keys.has(entry.key)) continue;
    if (merged.length >= MAX_GALLERY_ENTRIES) break;
    keys.add(entry.key);
    merged.push(entry);
  }
  return merged;
}

export function galleryFile(entries: readonly GalleryEntry[], title = "My seeds"): Record<string, unknown> {
  return {
    format: GALLERY_FORMAT,
    version: GALLERY_VERSION,
    title,
    entries: entries.slice(0, MAX_GALLERY_ENTRIES).map((entry) => ({
      seed: entry.seed,
      map: entry.settings.map,
      ...(entry.settings.start ? { cradle: entry.settings.start } : {}),
      mode: entry.settings.mode,
      ...(entry.settings.scenario ? { scenario: entry.settings.scenario } : {}),
      citizens: entry.settings.citizens,
      ...(entry.settings.firewall > 0 ? { firewall: entry.settings.firewall } : {}),
      title: entry.title,
      hook: entry.hook,
      ...(entry.simVersion !== null ? { sim: entry.simVersion } : {}),
    })),
  };
}

export const CURATED_GALLERY: readonly GalleryEntry[] = parseGallery(JSON.parse(galleryText) as unknown);

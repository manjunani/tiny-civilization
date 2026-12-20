import type { WorldSettings } from "../store";
import { settingsFromParams } from "./replay";

export interface WorldLink {
  seed: number;
  settings: WorldSettings;
}

export interface LaunchLink {
  live: boolean;
  citizen: number | null;
  world: WorldLink | null;
}

const WORLD_PARAMS = ["seed", "mode", "scenario", "map", "cradle", "start", "citizens", "firewall"] as const;
const LIVE_PARAMS = ["live", "citizen"] as const;
const MAX_SEED = 2 ** 32 - 1;

function idParam(text: string | null, max: number): number | null {
  if (text === null || !/^\d{1,10}$/.test(text)) return null;
  const value = Number(text);
  return value <= max ? value : null;
}

function truthy(text: string | null): boolean {
  return text === "1" || text === "true" || text === "";
}

export function parseLaunchSearch(search: string): LaunchLink {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const live = params.has("live") && truthy(params.get("live"));
  const citizen = live ? idParam(params.get("citizen"), 2 ** 31 - 1) : null;
  const seed = idParam(params.get("seed"), MAX_SEED);
  if (live || seed === null) return { live, citizen, world: null };
  const withStart = new URLSearchParams(params);
  if (!withStart.has("start") && withStart.has("cradle")) withStart.set("start", withStart.get("cradle") ?? "");
  return { live: false, citizen: null, world: { seed, settings: settingsFromParams(withStart) } };
}

function cleared(href: string, keys: readonly string[]): URL {
  const url = new URL(href);
  url.hash = "";
  for (const key of [...WORLD_PARAMS, ...LIVE_PARAMS, ...keys]) url.searchParams.delete(key);
  return url;
}

export function worldShareUrl(href: string, seed: number, settings: WorldSettings): string {
  const url = cleared(href, []);
  url.searchParams.set("seed", String(seed));
  url.searchParams.set("mode", settings.mode);
  if (settings.mode === "Directive" && settings.scenario) url.searchParams.set("scenario", settings.scenario);
  url.searchParams.set("map", settings.map);
  if (settings.map === "Earth" && settings.start) url.searchParams.set("cradle", settings.start);
  url.searchParams.set("citizens", String(settings.citizens));
  if (settings.firewall > 0) url.searchParams.set("firewall", String(settings.firewall));
  return url.href;
}

export function liveShareUrl(href: string, citizen: number | null): string {
  const url = cleared(href, []);
  url.searchParams.set("live", "1");
  if (citizen !== null) url.searchParams.set("citizen", String(citizen));
  return url.href;
}

export function withoutLaunchParams(href: string): string {
  const url = new URL(href);
  for (const key of [...WORLD_PARAMS, ...LIVE_PARAMS]) url.searchParams.delete(key);
  return url.href;
}

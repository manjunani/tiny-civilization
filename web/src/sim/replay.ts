import type { WorldSettings } from "../store";
import {
  CRADLES,
  GAME_MODES,
  MAP_KINDS,
  MAX_CITIZENS,
  MAX_FIREWALL,
  MIN_CITIZENS,
  SCENARIO_KINDS,
  type Command,
  type CommandLogEntry,
  type Config,
  type Cradle,
  type GameMode,
  type MapKind,
  type ScenarioKind,
} from "./types";

const COMMAND_TYPES: ReadonlySet<Command["type"]> = new Set([
  "DropFood",
  "SetWeather",
  "Blight",
  "Bless",
  "SpawnCitizen",
  "Meteor",
  "Directive",
  "GrantTech",
  "SetFirewall",
]);

const DEFAULT_REPLAY_SETTINGS: WorldSettings = {
  mode: "Freedom",
  scenario: null,
  citizens: 40,
  firewall: 0,
  map: "Island",
  start: null,
};

const FREEDOM_COMMAND_TYPES: ReadonlySet<Command["type"]> = new Set(["SetFirewall"]);

const MAX_LOG_ENTRIES = 5000;

export interface ReplayLink {
  seed: number;
  log: CommandLogEntry[];
  tick: number | null;
  settings: WorldSettings;
  simVersion: string | null;
  savedAs?: string;
}

export const SIM_VERSION_PARAM = "sim";

export function simVersionText(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && /^[0-9A-Za-z._-]{1,32}$/.test(value)) return value;
  return null;
}

export function simVersionWarning(saved: string | null, running: unknown, what: string): string | null {
  const current = simVersionText(running);
  if (saved === null || current === null || saved === current) return null;
  return `${what} was made with simulation version ${saved}; this build runs version ${current}, so the world may differ.`;
}

function boundedParam(text: string | null, min: number, max: number, fallback: number): number {
  if (text === null || !/^\d{1,4}$/.test(text)) return fallback;
  return Math.min(max, Math.max(min, Number(text)));
}

export function settingsFromParams(params: URLSearchParams): WorldSettings {
  const modeText = params.get("mode");
  const mode: GameMode = GAME_MODES.includes(modeText as GameMode) ? (modeText as GameMode) : DEFAULT_REPLAY_SETTINGS.mode;
  const scenarioText = params.get("scenario");
  const scenario =
    mode === "Directive" && SCENARIO_KINDS.includes(scenarioText as ScenarioKind) ? (scenarioText as ScenarioKind) : null;
  const mapText = params.get("map");
  const map: MapKind = MAP_KINDS.includes(mapText as MapKind) ? (mapText as MapKind) : DEFAULT_REPLAY_SETTINGS.map;
  const startText = params.get("start");
  const start = map === "Earth" && CRADLES.includes(startText as Cradle) ? (startText as Cradle) : null;
  return {
    mode,
    scenario,
    citizens: boundedParam(params.get("citizens"), MIN_CITIZENS, MAX_CITIZENS, DEFAULT_REPLAY_SETTINGS.citizens),
    firewall: boundedParam(params.get("firewall"), 0, MAX_FIREWALL, DEFAULT_REPLAY_SETTINGS.firewall),
    map,
    start,
  };
}

export function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeBase64Url(encoded: string): string {
  const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new TextDecoder().decode(bytes);
}

export function isLogEntry(value: unknown): value is CommandLogEntry {
  if (typeof value !== "object" || value === null) return false;
  const { tick, command } = value as { tick?: unknown; command?: unknown };
  if (typeof tick !== "number" || !Number.isInteger(tick) || tick < 0) return false;
  if (typeof command !== "object" || command === null) return false;
  const type = (command as { type?: unknown }).type;
  return typeof type === "string" && COMMAND_TYPES.has(type as Command["type"]);
}

export function commandsAllowedIn(mode: GameMode, log: readonly CommandLogEntry[]): CommandLogEntry[] {
  if (mode === "Directive") return log.slice();
  return log.filter((entry) => FREEDOM_COMMAND_TYPES.has(entry.command.type));
}

export function buildReplayFragment(config: Config, log: readonly CommandLogEntry[], tick: number, frameSimVersion?: unknown): string {
  const params = new URLSearchParams();
  params.set("seed", String(config.seed));
  params.set("mode", config.mode);
  if (config.scenario) params.set("scenario", config.scenario);
  params.set("citizens", String(config.citizens));
  params.set("firewall", String(config.firewall));
  params.set("map", config.map ?? "Island");
  if (config.start) params.set("start", config.start);
  const simVersion = simVersionText(config.sim_version) ?? simVersionText(frameSimVersion);
  if (simVersion !== null) params.set(SIM_VERSION_PARAM, simVersion);
  params.set("tick", String(tick));
  params.set("log", encodeBase64Url(JSON.stringify(log)));
  return `#${params.toString()}`;
}

export function parseReplayFragment(hash: string): ReplayLink | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (raw.length === 0) return null;
  const params = new URLSearchParams(raw);
  const seedText = params.get("seed");
  if (seedText === null || !/^\d{1,10}$/.test(seedText)) return null;
  const seed = Number(seedText);
  const tickText = params.get("tick");
  const tick = tickText !== null && /^\d{1,12}$/.test(tickText) ? Number(tickText) : null;
  const settings = settingsFromParams(params);
  const simVersion = simVersionText(params.get(SIM_VERSION_PARAM));
  const logText = params.get("log");
  if (logText === null || logText.length === 0) return { seed, log: [], tick, settings, simVersion };
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeBase64Url(logText));
  } catch {
    throw new Error("The replay link is damaged: its command log could not be read.");
  }
  if (!Array.isArray(parsed) || parsed.length > MAX_LOG_ENTRIES || !parsed.every(isLogEntry)) {
    throw new Error("The replay link is damaged: its command log has unexpected entries.");
  }
  return { seed, log: commandsAllowedIn(settings.mode, parsed), tick, settings, simVersion };
}

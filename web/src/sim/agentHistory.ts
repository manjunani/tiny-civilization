import { yearOfTick } from "../story/chronicleText";
import type { CivEvent } from "./types";

export type AgentStatus = "active" | "dormant" | "left";

export interface AgentEntry {
  name: string;
  citizenId: number | null;
  joinedTick: number | null;
  leftTick: number | null;
  status: AgentStatus;
  idleSecondsLeft: number | null;
}

export interface AgentRoll {
  present: AgentEntry[];
  history: AgentEntry[];
  lastLeftTick: number | null;
  everJoined: number | null;
}

const MAX_ENTRIES = 500;
const MAX_NAME = 64;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function statusOf(entry: Record<string, unknown>, fallback: AgentStatus): AgentStatus {
  const raw = entry.status ?? entry.state;
  if (raw === "dormant" || entry.dormant === true) return "dormant";
  if (raw === "left" || raw === "departed" || raw === "gone") return "left";
  if (raw === "active" || raw === "present") return "active";
  return finite(entry.left_tick) !== null ? "left" : fallback;
}

function entryOf(value: unknown, fallback: AgentStatus): AgentEntry | null {
  const entry = record(value);
  if (!entry) return null;
  const name = typeof entry.name === "string" ? entry.name.slice(0, MAX_NAME) : null;
  if (!name) return null;
  return {
    name,
    citizenId: finite(entry.citizen_id ?? entry.citizen),
    joinedTick: finite(entry.joined_tick),
    leftTick: finite(entry.left_tick ?? entry.departed_tick),
    status: statusOf(entry, fallback),
    idleSecondsLeft: finite(entry.idle_seconds_left),
  };
}

function entries(value: unknown, fallback: AgentStatus): AgentEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(-MAX_ENTRIES)
    .map((item) => entryOf(item, fallback))
    .filter((item): item is AgentEntry => item !== null);
}

export function normalizeAgentRoll(body: unknown): AgentRoll {
  if (Array.isArray(body)) {
    const all = entries(body, "active");
    return { present: all.filter((entry) => entry.status !== "left"), history: all.filter((entry) => entry.status === "left"), lastLeftTick: latestLeft(all), everJoined: null };
  }
  const shape = record(body);
  if (!shape) return { present: [], history: [], lastLeftTick: null, everJoined: null };
  const summary = record(shape.history);
  const present = entries(shape.agents ?? shape.present, "active").filter((entry) => entry.status !== "left");
  const history = entries(Array.isArray(shape.history) ? shape.history : (shape.departed ?? shape.recent ?? shape.past), "left");
  const explicit = finite(shape.last_left_tick ?? shape.last_departure_tick ?? summary?.last_left_tick);
  return { present, history, lastLeftTick: explicit ?? latestLeft(history), everJoined: finite(shape.ever_joined ?? summary?.ever_joined) };
}

function latestLeft(list: readonly AgentEntry[]): number | null {
  let latest: number | null = null;
  for (const entry of list) if (entry.leftTick !== null && (latest === null || entry.leftTick > latest)) latest = entry.leftTick;
  return latest;
}

export interface Departure {
  name: string | null;
  tick: number;
}

export function lastDeparture(roll: AgentRoll | null, events: readonly CivEvent[]): Departure | null {
  let fromEvents: Departure | null = null;
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index] as CivEvent;
    if (event.kind !== "AgentLeft") continue;
    fromEvents = { name: event.text.split(/\s/)[0] ?? null, tick: event.tick };
    break;
  }
  const rollTick = roll?.lastLeftTick ?? null;
  if (rollTick === null) return fromEvents;
  if (fromEvents && fromEvents.tick >= rollTick) return fromEvents;
  const named = roll?.history.find((entry) => entry.leftTick === rollTick) ?? null;
  return { name: named?.name ?? null, tick: rollTick };
}

export function departureText(departure: Departure | null): string | null {
  if (!departure) return null;
  const who = departure.name ? `the last agent, ${departure.name},` : "the last agent";
  return `Quiet since Year ${yearOfTick(departure.tick)}, when ${who} left.`;
}

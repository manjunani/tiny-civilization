import type { CivEvent, GraveMarker, MemorialStone } from "../sim/types";

export const GRAVE_TICKS_PER_YEAR = 720;
export const UNSETTLED = "The wilds";

export interface GraveSettlement {
  id: number;
  name: string;
  x: number;
  y: number;
}

export interface Grave {
  id: number;
  eventId: number;
  name: string;
  cause: string | null;
  age: number | null;
  tick: number;
  year: number;
  x: number;
  y: number;
  settlement: string;
  leader: boolean;
  agent: boolean;
  founder: boolean;
  children: number;
  epitaph: string;
  stone?: string | null;
  marked?: boolean;
}

export interface GraveGroup {
  settlement: string;
  graves: Grave[];
}

interface ParsedDeath {
  name: string;
  cause: string | null;
  age: number | null;
}

const DEATH_PATTERN = /^(.+?) died (.+?) at (\d+)\.?\s*$/;
const LOOSE_DEATH_PATTERN = /^(.+?) died\b\s*(.*?)\.?\s*$/;

export function parseDeathText(text: string): ParsedDeath {
  const flat = text.replace(/\s+/g, " ").trim();
  const exact = DEATH_PATTERN.exec(flat);
  if (exact) return { name: exact[1] as string, cause: (exact[2] as string).trim() || null, age: Number.parseInt(exact[3] as string, 10) };
  const loose = LOOSE_DEATH_PATTERN.exec(flat);
  if (loose) return { name: loose[1] as string, cause: (loose[2] as string).trim() || null, age: null };
  return { name: flat.length > 0 ? flat : "Someone", cause: null, age: null };
}

export function yearOfGraveTick(tick: number): number {
  return Math.max(1, Math.floor(Math.max(0, tick) / GRAVE_TICKS_PER_YEAR) + 1);
}

export function nearestSettlementName(x: number, y: number, settlements: readonly GraveSettlement[], maxDistance = 12): string {
  let best: GraveSettlement | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const settlement of settlements) {
    const distance = Math.hypot(settlement.x - x, settlement.y - y);
    if (distance < bestDistance) {
      best = settlement;
      bestDistance = distance;
    }
  }
  return best && bestDistance <= maxDistance ? best.name : UNSETTLED;
}

interface Roles {
  leaders: Set<number>;
  agents: Set<number>;
  founders: Set<number>;
  children: Map<number, number>;
}

function rolesFrom(events: readonly CivEvent[]): Roles {
  const roles: Roles = { leaders: new Set(), agents: new Set(), founders: new Set(), children: new Map() };
  for (const event of events) {
    switch (event.kind) {
      case "LeaderChosen":
        for (const id of event.citizens) roles.leaders.add(id);
        break;
      case "AgentJoined":
      case "AgentLeft":
        for (const id of event.citizens) roles.agents.add(id);
        break;
      case "SettlementFounded":
        for (const id of event.citizens) roles.founders.add(id);
        break;
      case "Birth":
        for (const parent of event.citizens.slice(1)) roles.children.set(parent, (roles.children.get(parent) ?? 0) + 1);
        break;
      default:
        break;
    }
  }
  return roles;
}

export function epitaphFor(grave: Omit<Grave, "epitaph">): string {
  const roles: string[] = [];
  if (grave.leader) roles.push(`led ${grave.settlement === UNSETTLED ? "their people" : grave.settlement}`);
  if (grave.founder) roles.push("founded a settlement");
  if (grave.agent) roles.push("came from outside the world");
  if (grave.children > 0) roles.push(`left ${grave.children} ${grave.children === 1 ? "child" : "children"}`);
  const life = grave.age !== null ? `${grave.name}, ${grave.age}` : grave.name;
  const death = grave.cause ? `Died ${grave.cause} in Year ${grave.year}.` : `Died in Year ${grave.year}.`;
  const deeds = roles.length > 0 ? ` ${roles.join(", ").replace(/^./, (first) => first.toUpperCase())}.` : "";
  return `${life}. ${death}${deeds}`;
}

export function buildGraves(
  events: readonly CivEvent[],
  settlements: readonly GraveSettlement[],
  names: Readonly<Record<number, string>> = {},
): Grave[] {
  const roles = rolesFrom(events);
  const seen = new Set<number>();
  const graves: Grave[] = [];
  for (const event of events) {
    if (event.kind !== "Death") continue;
    const id = event.citizens[0];
    if (id === undefined || seen.has(id)) continue;
    seen.add(id);
    const parsed = parseDeathText(event.text);
    const base = {
      id,
      eventId: event.id,
      name: parsed.name || names[id] || `Citizen #${id}`,
      cause: parsed.cause,
      age: parsed.age,
      tick: event.tick,
      year: yearOfGraveTick(event.tick),
      x: event.x,
      y: event.y,
      settlement: nearestSettlementName(event.x, event.y, settlements),
      leader: roles.leaders.has(id),
      agent: roles.agents.has(id),
      founder: roles.founders.has(id),
      children: roles.children.get(id) ?? 0,
    };
    graves.push({ ...base, epitaph: epitaphFor(base) });
  }
  return graves.sort((a, b) => b.tick - a.tick || b.eventId - a.eventId);
}

export function groupGraves(graves: readonly Grave[]): GraveGroup[] {
  const groups = new Map<string, Grave[]>();
  for (const grave of graves) {
    const list = groups.get(grave.settlement);
    if (list) list.push(grave);
    else groups.set(grave.settlement, [grave]);
  }
  return Array.from(groups, ([settlement, list]) => ({ settlement, graves: list })).sort((a, b) => {
    const newestA = a.graves[0]?.tick ?? 0;
    const newestB = b.graves[0]?.tick ?? 0;
    return newestB - newestA || a.settlement.localeCompare(b.settlement);
  });
}

export function notable(grave: Grave): boolean {
  return grave.leader || grave.agent || grave.founder || grave.children >= 3 || Boolean(grave.stone);
}

export function withCoreMarkers(
  graves: readonly Grave[],
  markers: readonly GraveMarker[],
  stones: readonly MemorialStone[],
  settlements: readonly GraveSettlement[],
): Grave[] {
  const markerOf = new Map(markers.map((marker) => [marker.citizen, marker]));
  const stoneOf = new Map(stones.map((stone) => [stone.citizen, stone]));
  const seen = new Set<number>();
  const result: Grave[] = graves.map((grave) => {
    seen.add(grave.id);
    const marker = markerOf.get(grave.id);
    const stone = stoneOf.get(grave.id);
    if (!marker && !stone) return grave;
    const place = stone ?? marker;
    return { ...grave, x: place?.x ?? grave.x, y: place?.y ?? grave.y, stone: stone?.epithet ?? null, marked: true };
  });
  const extra = [...markers.map((marker) => ({ marker, stone: stoneOf.get(marker.citizen) ?? null })), ...stones.filter((stone) => !markerOf.has(stone.citizen)).map((stone) => ({ marker: null, stone }))];
  for (const { marker, stone } of extra) {
    const id = marker?.citizen ?? stone?.citizen;
    const place = stone ?? marker;
    if (id === undefined || place === null || place === undefined || seen.has(id)) continue;
    seen.add(id);
    const year = marker?.died_year ?? stone?.died_year ?? 1;
    const base = {
      id,
      eventId: -1,
      name: (stone?.name ?? marker?.name ?? "").trim() || `Citizen #${id}`,
      cause: null,
      age: null,
      tick: Math.max(0, year - 1) * GRAVE_TICKS_PER_YEAR,
      year: Math.max(1, year),
      x: place.x,
      y: place.y,
      settlement: nearestSettlementName(place.x, place.y, settlements),
      leader: false,
      agent: stone?.agent ?? false,
      founder: false,
      children: 0,
    };
    result.push({ ...base, epitaph: epitaphFor(base), stone: stone?.epithet ?? null, marked: true });
  }
  return result.sort((a, b) => b.tick - a.tick || b.eventId - a.eventId);
}

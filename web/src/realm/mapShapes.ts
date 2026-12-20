import type { Caravan, CradleView, Hazard, Herd, HerdKind, RoadTile, Settlement } from "../sim/types";

export const CARAVAN_TELEPORT_TILES = 6;
export const MIN_GLIDE_MS = 200;
export const MAX_GLIDE_MS = 1500;
export const RECENT_HAZARD_YEARS = 1;
export const DEFAULT_DROUGHT_RADIUS = 8;

export interface Glide {
  id: number;
  caravan: Caravan;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export function wrapDelta(from: number, to: number, width: number | null): number {
  const raw = to - from;
  if (!width || width <= 0) return raw;
  return ((((raw + width / 2) % width) + width) % width) - width / 2;
}

export function glidePosition(glide: Glide, t: number): { x: number; y: number } {
  const clamped = Math.min(1, Math.max(0, t));
  return { x: glide.fromX + (glide.toX - glide.fromX) * clamped, y: glide.fromY + (glide.toY - glide.fromY) * clamped };
}

export function nextGlides(previous: ReadonlyMap<number, Glide>, caravans: readonly Caravan[], t: number, worldWidth: number | null): Map<number, Glide> {
  const next = new Map<number, Glide>();
  for (const caravan of caravans) {
    const before = previous.get(caravan.id);
    if (!before) {
      next.set(caravan.id, { id: caravan.id, caravan, fromX: caravan.x, fromY: caravan.y, toX: caravan.x, toY: caravan.y });
      continue;
    }
    const at = glidePosition(before, t);
    const dx = wrapDelta(at.x, caravan.x, worldWidth);
    const dy = caravan.y - at.y;
    if (Math.abs(dx) > CARAVAN_TELEPORT_TILES || Math.abs(dy) > CARAVAN_TELEPORT_TILES) {
      next.set(caravan.id, { id: caravan.id, caravan, fromX: caravan.x, fromY: caravan.y, toX: caravan.x, toY: caravan.y });
      continue;
    }
    next.set(caravan.id, { id: caravan.id, caravan, fromX: at.x, fromY: at.y, toX: at.x + dx, toY: caravan.y });
  }
  return next;
}

export function glideDuration(gapMs: number): number {
  if (!Number.isFinite(gapMs) || gapMs <= 0) return MAX_GLIDE_MS;
  return Math.min(MAX_GLIDE_MS, Math.max(MIN_GLIDE_MS, gapMs * 0.95));
}

export function roadsSignature(roads: readonly RoadTile[] | undefined): string {
  if (!roads || roads.length === 0) return "0";
  let hash = 2166136261;
  for (const [x, y] of roads) {
    hash ^= x * 73856093 + y * 19349663;
    hash = Math.imul(hash, 16777619);
  }
  return `${roads.length}:${hash >>> 0}`;
}

export function visibleHazards(hazards: readonly Hazard[] | undefined, year: number): Hazard[] {
  return (hazards ?? []).filter((hazard) => {
    if (hazard.kind === "Exodus" || hazard.kind === "Climate") return false;
    if (hazard.active) return true;
    return hazard.kind !== "Drought" && year - hazard.year <= RECENT_HAZARD_YEARS;
  });
}

export function hazardRadius(hazard: Hazard): number {
  if (hazard.radius !== null && hazard.radius > 0) return hazard.radius;
  if (hazard.kind === "Drought") return DEFAULT_DROUGHT_RADIUS;
  if (hazard.kind === "Flood") return 3;
  if (hazard.kind === "Wildfire") return 3;
  return 2;
}

export function groundSignature(
  hazards: readonly Hazard[],
  herds: readonly Herd[] | undefined,
  settlements: readonly Settlement[],
  cradle: CradleView | null | undefined,
  year: number,
): string {
  let signature = `y${year}`;
  for (const hazard of hazards) signature += `|h${hazard.kind}:${hazard.x}:${hazard.y}:${hazard.year}:${hazard.active ? 1 : 0}:${hazard.radius ?? 0}`;
  for (const herd of herds ?? []) if (herd.tamed_by !== null) signature += `|p${herd.id}:${herd.summer[0]}:${herd.summer[1]}:${herd.winter[0]}:${herd.winter[1]}`;
  for (const settlement of settlements) {
    if (settlement.quarantine || (settlement.sick ?? 0) > 0) signature += `|q${settlement.id}:${settlement.x}:${settlement.y}:${settlement.quarantine ? 1 : 0}`;
    if (settlement.nomadic && settlement.camp) signature += `|c${settlement.id}:${settlement.camp[0]}:${settlement.camp[1]}`;
  }
  if (cradle) signature += `|r${cradle.x}:${cradle.y}:${cradle.contact_year ?? -1}`;
  return signature;
}

export const HERD_TINTS: Readonly<Record<HerdKind, number>> = {
  Aurochs: 0x5b3a29,
  Goats: 0xe7e5e4,
  Reindeer: 0x8b6b4a,
  Horses: 0x9a5b2e,
  Bison: 0x3f2a1d,
  Llamas: 0xf5e6c8,
};

export function herdHeadCount(size: number): number {
  return Math.max(3, Math.min(7, Math.round(size / 4)));
}

function noise(seed: number): number {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

export function herdOffsets(herd: Pick<Herd, "id" | "size">): { dx: number; dy: number; phase: number }[] {
  const count = herdHeadCount(herd.size);
  const offsets: { dx: number; dy: number; phase: number }[] = [];
  for (let index = 0; index < count; index += 1) {
    const angle = noise(herd.id * 31 + index) * Math.PI * 2;
    const distance = 0.35 + noise(herd.id * 17 + index * 5) * 1.25;
    offsets.push({ dx: Math.cos(angle) * distance, dy: Math.sin(angle) * distance * 0.7, phase: noise(herd.id + index * 11) * Math.PI * 2 });
  }
  return offsets;
}

export function caravanHeads(people: number): number {
  return Math.max(1, Math.min(3, Math.round(people)));
}

export function herdLabel(herd: Pick<Herd, "kind" | "size" | "tamed_by">, settlements: readonly Pick<Settlement, "id" | "name">[]): string {
  const animal = herd.kind === "Goats" || herd.kind === "Horses" || herd.kind === "Llamas" ? herd.kind.slice(0, -1).toLowerCase() : herd.kind.toLowerCase();
  if (herd.tamed_by === null) return `Wild ${animal} herd (${herd.size})`;
  const owner = settlements.find((settlement) => settlement.id === herd.tamed_by)?.name;
  const title = animal.charAt(0).toUpperCase() + animal.slice(1);
  return owner ? `${title} herd tamed by ${owner} (${herd.size})` : `Tamed ${animal} herd (${herd.size})`;
}

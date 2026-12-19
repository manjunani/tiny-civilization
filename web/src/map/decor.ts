import { Graphics } from "pixi.js";
import type { Building, Era, Settlement, TerrainView } from "../sim/types";
import {
  BUILDING_OUTLINE,
  BUILDING_STYLES,
  ERA_SKINS,
  RELATION_FRIENDLY,
  RELATION_HOSTILE,
  RELATION_NEUTRAL,
  RELAY_COLOR,
  RIVER_COLOR,
  TILE_PX,
  TRADE_COLOR,
} from "./palette";

const RELATION_DISC_TILES = 5;

function center(value: number): number {
  return value * TILE_PX + TILE_PX / 2;
}

export function drawRivers(graphics: Graphics, terrain: TerrainView, isRiver: (x: number, y: number) => boolean): void {
  graphics.clear();
  const { width, height } = terrain;
  let any = false;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!isRiver(x, y)) continue;
      any = true;
      const cx = center(x);
      const cy = center(y);
      let linked = false;
      const neighbors: [number, number][] = [
        [1, 0],
        [0, 1],
        [1, 1],
        [-1, 1],
      ];
      for (const [dx, dy] of neighbors) {
        if (!isRiver(x + dx, y + dy)) continue;
        if (dx !== 0 && dy !== 0 && (isRiver(x + dx, y) || isRiver(x, y + dy))) continue;
        graphics.moveTo(cx, cy).lineTo(center(x + dx), center(y + dy));
        linked = true;
      }
      if (!linked) graphics.circle(cx, cy, 1.2);
    }
  }
  if (any) graphics.stroke({ width: 2, color: RIVER_COLOR, alpha: 0.95, cap: "round", join: "round" });
}

export function buildingsSignature(buildings: readonly Building[], era: string): string {
  let signature = `${era}|${buildings.length}`;
  for (const building of buildings) signature += `|${building.id}:${building.kind}:${building.x}:${building.y}`;
  return signature;
}

export function drawBuildings(graphics: Graphics, buildings: readonly Building[], era: Era, minWorldSize = 0): void {
  graphics.clear();
  const skin = ERA_SKINS[era] ?? ERA_SKINS.Stone;
  for (const building of buildings) {
    const style = BUILDING_STYLES[building.kind] ?? BUILDING_STYLES.House;
    const size = Math.max(style.size, minWorldSize);
    const left = building.x * TILE_PX + (TILE_PX - size) / 2;
    const top = building.y * TILE_PX + (TILE_PX - size) / 2;
    if (building.kind === "House") {
      if (skin.round) {
        graphics.circle(center(building.x), center(building.y), size / 2 + 0.3).fill(skin.wall).stroke({ width: 0.8, color: BUILDING_OUTLINE });
        graphics.circle(center(building.x), center(building.y) - 0.6, size / 3).fill(skin.roof);
        continue;
      }
      graphics.rect(left, top, size, size).fill(skin.wall).stroke({ width: 0.8, color: BUILDING_OUTLINE });
      graphics.rect(left, top, size, Math.max(2, Math.floor(size / 2.5))).fill(skin.roof);
      continue;
    }
    graphics.rect(left, top, size, size).fill(building.kind === "Storehouse" ? skin.wall : style.fill).stroke({ width: 0.8, color: BUILDING_OUTLINE });
    graphics.rect(left, top, size, Math.max(2, Math.floor(size / 2.5))).fill(building.kind === "Storehouse" ? skin.roof : style.roof);
    if (building.kind === "Storehouse") graphics.rect(left + size / 2 - 0.5, top + 2, 1, size - 2).fill(BUILDING_OUTLINE);
    if (building.kind === "Tower") graphics.rect(left + size / 2 - 0.5, top - 3, 1, 3).fill(RELAY_COLOR);
    if (building.kind === "Generator" && (era === "Industrial" || era === "Information")) {
      graphics.rect(left + size - 2, top - 2, 1.5, 3).fill(0x4b5563);
    }
  }
}

function relationColor(value: number): number {
  if (value <= -10) return RELATION_HOSTILE;
  if (value >= 10) return RELATION_FRIENDLY;
  return RELATION_NEUTRAL;
}

export function relationsSignature(settlements: readonly Settlement[]): string {
  let signature = "";
  for (const settlement of settlements) {
    signature += `|${settlement.id}:${settlement.x}:${settlement.y}`;
    for (const relation of settlement.relations) signature += `,${relation.id}=${relation.value}`;
  }
  return signature;
}

interface Pair {
  a: Settlement;
  b: Settlement;
  value: number;
}

function settlementPairs(settlements: readonly Settlement[]): Pair[] {
  const byId = new Map(settlements.map((settlement) => [settlement.id, settlement]));
  const pairs = new Map<string, { a: Settlement; b: Settlement; total: number; count: number }>();
  for (const settlement of settlements) {
    for (const relation of settlement.relations) {
      const other = byId.get(relation.id);
      if (!other || other.id === settlement.id) continue;
      const [a, b] = settlement.id < other.id ? [settlement, other] : [other, settlement];
      const key = `${a.id}-${b.id}`;
      const entry = pairs.get(key) ?? { a, b, total: 0, count: 0 };
      entry.total += relation.value;
      entry.count += 1;
      pairs.set(key, entry);
    }
  }
  return Array.from(pairs.values()).map((entry) => ({ a: entry.a, b: entry.b, value: entry.total / entry.count }));
}

export function drawRelations(graphics: Graphics, settlements: readonly Settlement[]): void {
  graphics.clear();
  for (const settlement of settlements) {
    const values = settlement.relations.map((relation) => relation.value);
    const mean = values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
    const strength = Math.min(1, Math.abs(mean) / 100);
    graphics
      .circle(center(settlement.x), center(settlement.y), RELATION_DISC_TILES * TILE_PX)
      .fill({ color: relationColor(mean), alpha: 0.08 + strength * 0.22 })
      .stroke({ width: 1, color: relationColor(mean), alpha: 0.6 });
  }
  for (const { a, b, value } of settlementPairs(settlements)) {
    graphics
      .moveTo(center(a.x), center(a.y))
      .lineTo(center(b.x), center(b.y))
      .stroke({ width: 1 + Math.min(4, Math.abs(value) / 25), color: relationColor(value), alpha: 0.85 });
  }
}

function dashedLine(graphics: Graphics, x1: number, y1: number, x2: number, y2: number, dash: number, gap: number): void {
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length === 0) return;
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  for (let along = 0; along < length; along += dash + gap) {
    const end = Math.min(length, along + dash);
    graphics.moveTo(x1 + ux * along, y1 + uy * along).lineTo(x1 + ux * end, y1 + uy * end);
  }
}

export function drawTradeLines(graphics: Graphics, settlements: readonly Settlement[]): void {
  graphics.clear();
  let any = false;
  for (const { a, b, value } of settlementPairs(settlements)) {
    if (value <= -10) continue;
    dashedLine(graphics, center(a.x), center(a.y), center(b.x), center(b.y), 4, 3);
    any = true;
  }
  if (any) graphics.stroke({ width: 1.4, color: TRADE_COLOR, alpha: 0.75 });
}

export function drawRelayBeams(graphics: Graphics, buildings: readonly Building[]): number {
  graphics.clear();
  const towers = buildings.filter((building) => building.kind === "Tower");
  const segments: [Building, Building][] = [];
  for (const tower of towers) {
    let best: Building | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const other of towers) {
      if (other === tower || (other.settlement !== null && other.settlement === tower.settlement)) continue;
      const distance = (other.x - tower.x) ** 2 + (other.y - tower.y) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = other;
      }
    }
    if (best && !segments.some(([a, b]) => (a === best && b === tower) || (a === tower && b === best))) segments.push([tower, best]);
  }
  if (segments.length === 0) return 0;
  const trace = () => {
    for (const [a, b] of segments) graphics.moveTo(center(a.x), center(a.y) - 3).lineTo(center(b.x), center(b.y) - 3);
  };
  trace();
  graphics.stroke({ width: 5, color: RELAY_COLOR, alpha: 0.2, cap: "round" });
  trace();
  graphics.stroke({ width: 1.2, color: RELAY_COLOR, alpha: 0.9, cap: "round" });
  for (const tower of towers) graphics.circle(center(tower.x), center(tower.y) - 3, 1.6).fill({ color: RELAY_COLOR, alpha: 0.95 });
  return segments.length;
}

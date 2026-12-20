import { Container, Graphics } from "pixi.js";
import {
  caravanHeads,
  glideDuration,
  glidePosition,
  groundSignature,
  hazardRadius,
  HERD_TINTS,
  herdOffsets,
  nextGlides,
  roadsSignature,
  visibleHazards,
  type Glide,
} from "../realm/mapShapes";
import type { Frame, Hazard, Herd, RoadTile } from "../sim/types";
import {
  BUILDING_OUTLINE,
  CARAVAN_COLOR,
  CRADLE_COLOR,
  DROUGHT_COLOR,
  FIRE_COLOR,
  FLOOD_COLOR,
  PILGRIM_COLOR,
  QUAKE_COLOR,
  ROAD_COLOR,
  SICK_COLOR,
  TILE_PX,
} from "./palette";
import { letterPlaces } from "./sagaMarks";

const MIN_DOT_SCREEN_PX = 2.2;
const ASH = 0x292524;
const LETTER_PAPER = 0xfafaf9;
const LETTER_SEAL = 0xb91c1c;
const NO_LETTERS: ReadonlySet<number> = new Set();

function center(value: number): number {
  return value * TILE_PX + TILE_PX / 2;
}

function dashed(graphics: Graphics, x1: number, y1: number, x2: number, y2: number, dash: number, gap: number): void {
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length < 1) return;
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  for (let along = 0; along < length; along += dash + gap) {
    const end = Math.min(length, along + dash);
    graphics.moveTo(x1 + ux * along, y1 + uy * along).lineTo(x1 + ux * end, y1 + uy * end);
  }
}

function dashedCircle(graphics: Graphics, cx: number, cy: number, radius: number, segments: number): void {
  for (let index = 0; index < segments; index += 1) {
    const from = (index / segments) * Math.PI * 2;
    const to = from + (Math.PI * 2) / segments / 2;
    graphics.moveTo(cx + Math.cos(from) * radius, cy + Math.sin(from) * radius).arc(cx, cy, radius, from, to);
  }
}

export function drawRoads(graphics: Graphics, roads: readonly RoadTile[]): void {
  graphics.clear();
  if (roads.length === 0) return;
  const tiles = new Set(roads.map(([x, y]) => `${x},${y}`));
  for (const [x, y] of roads) {
    graphics.rect(x * TILE_PX + 1, y * TILE_PX + 1, TILE_PX - 2, TILE_PX - 2);
  }
  graphics.fill({ color: ROAD_COLOR, alpha: 0.42 });
  for (const [x, y] of roads) {
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [1, 1],
      [-1, 1],
    ] as const) {
      if (!tiles.has(`${x + dx},${y + dy}`)) continue;
      graphics.moveTo(center(x), center(y)).lineTo(center(x + dx), center(y + dy));
    }
  }
  graphics.stroke({ width: 2.4, color: ROAD_COLOR, alpha: 0.7, cap: "round", join: "round" });
}

function drawHazard(graphics: Graphics, hazard: Hazard, year: number): void {
  const cx = center(hazard.x);
  const cy = center(hazard.y);
  const radius = hazardRadius(hazard) * TILE_PX;
  const fade = hazard.active ? 1 : Math.max(0.35, 1 - (year - hazard.year) * 0.5);
  switch (hazard.kind) {
    case "Drought":
      graphics.circle(cx, cy, radius).fill({ color: DROUGHT_COLOR, alpha: 0.13 * fade });
      dashedCircle(graphics, cx, cy, radius, 24);
      graphics.stroke({ width: 1.2, color: DROUGHT_COLOR, alpha: 0.55 * fade });
      return;
    case "Flood":
      graphics.ellipse(cx, cy, radius, radius * 0.7).fill({ color: FLOOD_COLOR, alpha: 0.22 * fade });
      for (let row = -1; row <= 1; row += 1) {
        const y = cy + row * TILE_PX * 0.8;
        graphics.moveTo(cx - radius * 0.6, y);
        for (let step = 1; step <= 6; step += 1) graphics.lineTo(cx - radius * 0.6 + (radius * 1.2 * step) / 6, y + (step % 2 === 0 ? -1 : 1));
      }
      graphics.stroke({ width: 0.8, color: FLOOD_COLOR, alpha: 0.75 * fade });
      return;
    case "Wildfire":
      for (let index = 0; index < 6; index += 1) {
        const angle = (index / 6) * Math.PI * 2 + hazard.x;
        const distance = radius * (0.25 + (index % 3) * 0.22);
        const x = cx + Math.cos(angle) * distance;
        const y = cy + Math.sin(angle) * distance * 0.7;
        graphics.circle(x, y, TILE_PX * 0.6).fill({ color: ASH, alpha: 0.45 * fade });
        if (hazard.active || year - hazard.year < 1) graphics.circle(x, y - 1, TILE_PX * 0.32).fill({ color: FIRE_COLOR, alpha: 0.8 * fade });
      }
      return;
    case "Earthquake": {
      const points: number[] = [cx - radius, cy];
      for (let step = 1; step <= 6; step += 1) points.push(cx - radius + (radius * 2 * step) / 6, cy + (step % 2 === 0 ? -2.2 : 2.2));
      graphics.poly(points, false).stroke({ width: 1.1, color: QUAKE_COLOR, alpha: 0.85 * fade });
      graphics.moveTo(cx, cy).lineTo(cx + 2.5, cy + radius * 0.6).stroke({ width: 0.8, color: QUAKE_COLOR, alpha: 0.7 * fade });
      return;
    }
    default:
      return;
  }
}

function drawHerdPath(graphics: Graphics, herd: Herd): void {
  dashed(graphics, center(herd.summer[0]), center(herd.summer[1]), center(herd.winter[0]), center(herd.winter[1]), 3, 3);
  graphics.stroke({ width: 0.8, color: HERD_TINTS[herd.kind], alpha: 0.6 });
  for (const point of [herd.summer, herd.winter]) graphics.circle(center(point[0]), center(point[1]), 1.4).stroke({ width: 0.6, color: HERD_TINTS[herd.kind], alpha: 0.8 });
}

function drawCamp(graphics: Graphics, x: number, y: number, color: number, alpha: number): void {
  const cx = center(x);
  const base = center(y) + 2;
  for (const offset of [-4, 0, 4]) {
    const left = cx + offset - 2;
    graphics.poly([left, base, left + 2, base - 3.4 - (offset === 0 ? 0.8 : 0), left + 4, base]).fill({ color, alpha }).stroke({ width: 0.4, color: BUILDING_OUTLINE, alpha });
  }
}

export function drawGround(graphics: Graphics, frame: Frame): void {
  graphics.clear();
  const year = frame.year;
  for (const hazard of visibleHazards(frame.hazards, year)) drawHazard(graphics, hazard, year);
  for (const herd of frame.herds ?? []) if (herd.tamed_by !== null) drawHerdPath(graphics, herd);
  for (const settlement of frame.settlements) {
    if (settlement.nomadic && settlement.camp) drawCamp(graphics, settlement.camp[0], settlement.camp[1], 0xe7dcc4, 0.9);
    if (!settlement.quarantine && (settlement.sick ?? 0) === 0) continue;
    const cx = center(settlement.x);
    const cy = center(settlement.y);
    if (settlement.quarantine) {
      dashedCircle(graphics, cx, cy, TILE_PX * 4.5, 20);
      graphics.stroke({ width: 1.4, color: SICK_COLOR, alpha: 0.85 });
    } else {
      graphics.circle(cx, cy, TILE_PX * 4).stroke({ width: 0.8, color: SICK_COLOR, alpha: 0.45 });
    }
  }
  const cradle = frame.cradle;
  if (cradle && cradle.contact_year === null) {
    graphics.circle(center(cradle.x), center(cradle.y), TILE_PX * 3).stroke({ width: 0.8, color: CRADLE_COLOR, alpha: 0.6 });
    drawCamp(graphics, cradle.x, cradle.y, CRADLE_COLOR, 0.95);
  }
}

export class RealmLayer {
  readonly under = new Container();
  readonly world = new Container();
  private readonly roads = new Graphics();
  private readonly ground = new Graphics();
  private readonly moving = new Graphics();
  private roadsKey = "";
  private roadsRef: readonly RoadTile[] | null = null;
  private groundKey = "";
  private glides = new Map<number, Glide>();
  private herds: readonly Herd[] = [];
  private letters: ReadonlySet<number> = NO_LETTERS;
  private writingsRef: unknown = null;
  private arrivedAt = 0;
  private glideMs = 500;

  constructor() {
    this.under.addChild(this.roads, this.ground);
    this.world.addChild(this.moving);
  }

  update(frame: Frame, now: number, worldWidth: number | null): void {
    const roads = frame.roads ?? [];
    if (roads !== this.roadsRef) {
      this.roadsRef = roads;
      const key = roadsSignature(roads);
      if (key !== this.roadsKey) {
        this.roadsKey = key;
        drawRoads(this.roads, roads);
      }
    }
    const hazards = visibleHazards(frame.hazards, frame.year);
    const ground = groundSignature(hazards, frame.herds, frame.settlements, frame.cradle, frame.year);
    if (ground !== this.groundKey) {
      this.groundKey = ground;
      drawGround(this.ground, frame);
    }
    const t = this.arrivedAt === 0 ? 1 : Math.min(1, (now - this.arrivedAt) / this.glideMs);
    this.glides = nextGlides(this.glides, frame.caravans ?? [], t, worldWidth);
    if (this.arrivedAt > 0) this.glideMs = glideDuration(now - this.arrivedAt);
    this.arrivedAt = now;
    this.herds = frame.herds ?? [];
    if (frame.writings !== this.writingsRef) {
      this.writingsRef = frame.writings;
      const places = letterPlaces(frame.writings ?? []);
      this.letters = places.size === 0 ? NO_LETTERS : places;
    }
  }

  animating(now: number): boolean {
    if (this.glides.size === 0) return false;
    return now - this.arrivedAt < this.glideMs;
  }

  layout(now: number, far: boolean, zoom: number, reducedMotion: boolean): void {
    this.ground.visible = true;
    const graphics = this.moving;
    graphics.clear();
    if (this.glides.size === 0 && this.herds.length === 0) return;
    const dot = Math.max(1.4, MIN_DOT_SCREEN_PX / Math.max(0.01, zoom));
    const t = this.arrivedAt === 0 ? 1 : Math.min(1, (now - this.arrivedAt) / this.glideMs);
    for (const herd of this.herds) {
      const cx = center(herd.x);
      const cy = center(herd.y);
      const tint = HERD_TINTS[herd.kind];
      if (far) {
        graphics.circle(cx, cy, dot * 1.6).fill({ color: tint, alpha: 0.9 }).stroke({ width: dot * 0.35, color: BUILDING_OUTLINE, alpha: 0.7 });
        continue;
      }
      for (const offset of herdOffsets(herd)) {
        const sway = reducedMotion ? 0 : Math.sin(now / 900 + offset.phase) * 0.18;
        const x = cx + (offset.dx + sway) * TILE_PX;
        const y = cy + offset.dy * TILE_PX;
        graphics.ellipse(x, y, dot * 1.05, dot * 0.7).fill({ color: tint, alpha: 0.95 }).stroke({ width: dot * 0.25, color: BUILDING_OUTLINE, alpha: 0.6 });
      }
    }
    for (const glide of this.glides.values()) {
      const at = glidePosition(glide, t);
      const cx = center(at.x);
      const cy = center(at.y);
      const pilgrims = glide.caravan.kind === "Pilgrims";
      const color = pilgrims ? PILGRIM_COLOR : CARAVAN_COLOR;
      const heads = far ? 1 : caravanHeads(glide.caravan.people);
      for (let index = 0; index < heads; index += 1) {
        const x = cx + (index - (heads - 1) / 2) * dot * 1.9;
        graphics.circle(x, cy, dot).fill({ color, alpha: 1 }).stroke({ width: dot * 0.35, color: BUILDING_OUTLINE, alpha: 0.85 });
      }
      if (!pilgrims && !far) graphics.rect(cx - dot * 0.8, cy - dot * 2.1, dot * 1.6, dot * 0.9).fill({ color: 0x8b5e34, alpha: 0.95 });
      if (glide.caravan.sick) graphics.circle(cx + dot * 1.6, cy - dot * 1.6, dot * 0.7).fill({ color: SICK_COLOR, alpha: 1 });
      if (!pilgrims && !far && glide.caravan.from !== null && this.letters.has(glide.caravan.from)) {
        const left = cx - dot * 2.6;
        const top = cy - dot * 3.4;
        graphics.rect(left, top, dot * 1.8, dot * 1.2).fill({ color: LETTER_PAPER, alpha: 1 }).stroke({ width: dot * 0.2, color: BUILDING_OUTLINE, alpha: 0.9 });
        graphics.moveTo(left, top).lineTo(left + dot * 0.9, top + dot * 0.6).lineTo(left + dot * 1.8, top).stroke({ width: dot * 0.18, color: BUILDING_OUTLINE, alpha: 0.8 });
        graphics.circle(left + dot * 0.9, top + dot * 0.6, dot * 0.25).fill(LETTER_SEAL);
      }
    }
  }

  clear(): void {
    this.roads.clear();
    this.ground.clear();
    this.moving.clear();
    this.roadsKey = "";
    this.roadsRef = null;
    this.groundKey = "";
    this.glides = new Map();
    this.herds = [];
    this.letters = NO_LETTERS;
    this.writingsRef = null;
    this.arrivedAt = 0;
  }

  destroy(): void {
    this.under.destroy({ children: true });
    this.world.destroy({ children: true });
  }
}

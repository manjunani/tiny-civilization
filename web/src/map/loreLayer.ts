import { Container, Graphics } from "pixi.js";
import { coldListsOf } from "../lore/normalize";
import { selectRivalryLines, type Point } from "../lore/rivalryLines";
import { ringPoints, wonderShape } from "../lore/wonderShape";
import type { Building, Frame, GraveMarker, MemorialStone, Rivalry, Ruin, Wonder } from "../sim/types";
import { AGENT_HALO, BUILDING_OUTLINE, RELATION_HOSTILE, TILE_PX, mixColor } from "./palette";

const WALL = 0xe7dcc4;
const ROOF = 0xc08a2c;
const STONE = 0xa8a29e;
const STONE_DARK = 0x78716c;
const RUIN_GREY = 0x6b7280;
const SCAFFOLD = 0x8b5e34;
const LIGHT = 0xfde68a;
const GRAVE = 0xd6d3d1;
const UNDISCOVERED_ALPHA = 0.5;

function center(value: number): number {
  return value * TILE_PX + TILE_PX / 2;
}

function ground(value: number): number {
  return value * TILE_PX + TILE_PX - 0.5;
}

export function monumentsSignature(frame: Pick<Frame, "wonders" | "graves" | "stones" | "ruins" | "buildings">): string {
  const lists = coldListsOf(frame);
  let signature = `${lists.wonders.length}|${lists.graves.length}|${lists.stones.length}|${lists.ruins.length}`;
  for (const wonder of lists.wonders) signature += `|w${wonder.id}:${wonder.phase}:${Math.round(wonder.progress / 5)}:${wonder.x}:${wonder.y}`;
  for (const grave of lists.graves) signature += `|g${grave.citizen}:${grave.x}:${grave.y}`;
  for (const stone of lists.stones) signature += `|s${stone.citizen}:${stone.x}:${stone.y}`;
  for (const ruin of lists.ruins) signature += `|r${ruin.id}:${ruin.discovered ? 1 : 0}`;
  for (const building of frame.buildings) if (building.kind === "Wonder") signature += `|b${building.id}:${building.x}:${building.y}`;
  return signature;
}

function drawScaffold(graphics: Graphics, left: number, base: number, width: number, fullHeight: number): void {
  const top = base - fullHeight;
  graphics.rect(left, top, width, fullHeight).stroke({ width: 0.4, color: SCAFFOLD, alpha: 0.55 });
  for (const x of [left, left + width / 2, left + width]) graphics.moveTo(x, base).lineTo(x, top - 0.6);
  for (let y = base - fullHeight / 3; y > top; y -= fullHeight / 3) graphics.moveTo(left, y).lineTo(left + width, y);
  graphics.stroke({ width: 0.35, color: SCAFFOLD, alpha: 0.8 });
}

function jagged(left: number, base: number, width: number, height: number): number[] {
  const top = base - height;
  return [left, base, left, top + height * 0.15, left + width * 0.2, top, left + width * 0.35, top + height * 0.35, left + width * 0.55, top + height * 0.1, left + width * 0.75, top + height * 0.45, left + width, top + height * 0.2, left + width, base];
}

export function drawWonder(graphics: Graphics, wonder: Pick<Wonder, "kind" | "phase" | "progress" | "x" | "y">): void {
  const shape = wonderShape(wonder.kind, wonder.phase, wonder.progress, TILE_PX);
  const cx = center(wonder.x);
  const base = ground(wonder.y);
  const left = cx - shape.width / 2;
  const wall = shape.ruined ? mixColor(WALL, RUIN_GREY, 0.6) : WALL;
  const roof = shape.ruined ? mixColor(ROOF, RUIN_GREY, 0.7) : ROOF;
  graphics.ellipse(cx, base, shape.width * 0.62, Math.max(1, shape.width * 0.16)).fill({ color: 0x000000, alpha: 0.28 });
  if (shape.scaffold) drawScaffold(graphics, left, base, shape.width, shape.fullHeight);
  switch (wonder.kind) {
    case "StoneCircle": {
      const radius = shape.width / 2;
      const missing = shape.ruined ? 6 : 9 - shape.stones;
      for (const point of ringPoints(shape.stones, radius, cx, base - shape.fullHeight * 0.25, Math.max(0, missing))) {
        if (shape.ruined) graphics.rect(point.x - 1.1, point.y - 0.5, 2.2, 1).fill(STONE_DARK);
        else graphics.rect(point.x - 0.6, point.y - shape.fullHeight * 0.55, 1.2, shape.fullHeight * 0.55).fill(STONE).stroke({ width: 0.3, color: BUILDING_OUTLINE });
      }
      if (shape.complete) graphics.rect(cx - 1.2, base - shape.fullHeight * 0.55, 2.4, 0.7).fill(STONE_DARK);
      return;
    }
    case "Lighthouse": {
      const height = shape.height;
      const topWidth = shape.width * 0.55;
      const poly = shape.ruined
        ? jagged(left, base, shape.width, height)
        : [left, base, cx - topWidth / 2, base - height, cx + topWidth / 2, base - height, left + shape.width, base];
      graphics.poly(poly).fill(wall).stroke({ width: 0.4, color: BUILDING_OUTLINE });
      if (!shape.ruined) for (let y = base - height / 3; y > base - height; y -= height / 3) graphics.rect(cx - topWidth / 2, y - 0.3, topWidth, 0.6).fill(0xb4532a);
      if (shape.complete) {
        graphics.rect(cx - topWidth / 2, base - height - 1.6, topWidth, 1.6).fill(roof);
        if (shape.glow) graphics.circle(cx, base - height - 0.8, 2.6).fill({ color: LIGHT, alpha: 0.45 });
        graphics.circle(cx, base - height - 0.8, 0.8).fill(LIGHT);
      }
      return;
    }
    case "GreatGranary": {
      const height = shape.height;
      if (shape.ruined) {
        graphics.poly(jagged(left, base, shape.width, height)).fill(wall).stroke({ width: 0.4, color: BUILDING_OUTLINE });
        return;
      }
      graphics.rect(left, base - height, shape.width, height).fill(wall).stroke({ width: 0.4, color: BUILDING_OUTLINE });
      graphics.rect(cx - 0.6, base - Math.min(height, 2.2), 1.2, Math.min(height, 2.2)).fill(BUILDING_OUTLINE);
      if (shape.complete) graphics.ellipse(cx, base - height, shape.width / 2, shape.width * 0.28).fill(roof).stroke({ width: 0.4, color: BUILDING_OUTLINE });
      return;
    }
    case "Library": {
      const height = shape.height;
      if (shape.ruined) {
        graphics.poly(jagged(left, base, shape.width, height)).fill(wall).stroke({ width: 0.4, color: BUILDING_OUTLINE });
        for (const x of [left + shape.width * 0.25, left + shape.width * 0.6]) graphics.rect(x, base - height * 1.3, 0.7, height * 1.3).fill(wall);
        return;
      }
      graphics.rect(left, base - height, shape.width, height).fill(wall).stroke({ width: 0.4, color: BUILDING_OUTLINE });
      for (let index = 1; index < 4; index += 1) graphics.rect(left + (shape.width * index) / 4 - 0.3, base - height + 0.6, 0.6, height - 0.6).fill(STONE);
      if (shape.complete) graphics.poly([left - 0.5, base - height, cx, base - height - shape.width * 0.32, left + shape.width + 0.5, base - height]).fill(roof).stroke({ width: 0.4, color: BUILDING_OUTLINE });
      return;
    }
  }
}

export function drawGrave(graphics: Graphics, grave: Pick<GraveMarker, "x" | "y">): void {
  const cx = center(grave.x);
  const cy = center(grave.y);
  graphics.ellipse(cx, cy + 1.2, 1.6, 0.6).fill({ color: 0x3f3a33, alpha: 0.6 });
  graphics.rect(cx - 0.35, cy - 1.6, 0.7, 2.8).fill(GRAVE);
  graphics.rect(cx - 1.1, cy - 0.9, 2.2, 0.6).fill(GRAVE);
}

export function drawStone(graphics: Graphics, stone: Pick<MemorialStone, "x" | "y" | "agent">): void {
  const cx = center(stone.x);
  const base = center(stone.y) + 1.4;
  graphics.ellipse(cx, base, 2, 0.7).fill({ color: 0x000000, alpha: 0.3 });
  graphics.poly([cx - 1.3, base, cx - 1.1, base - 3.6, cx, base - 4.4, cx + 1.1, base - 3.6, cx + 1.3, base]).fill(stone.agent ? mixColor(STONE, AGENT_HALO, 0.45) : STONE).stroke({ width: 0.35, color: BUILDING_OUTLINE });
}

export function drawRuin(graphics: Graphics, ruin: Pick<Ruin, "x" | "y" | "discovered">): void {
  const cx = center(ruin.x);
  const base = ground(ruin.y);
  const alpha = ruin.discovered ? 1 : UNDISCOVERED_ALPHA;
  const pieces: [number, number, number][] = [
    [-4.2, 2.4, 3.2],
    [-0.8, 1.8, 4.6],
    [2.4, 2.2, 2.4],
  ];
  graphics.ellipse(cx, base, 6, 1.4).fill({ color: 0x000000, alpha: 0.22 * alpha });
  for (const [offset, width, height] of pieces) {
    graphics.poly(jagged(cx + offset, base, width, height)).fill({ color: RUIN_GREY, alpha }).stroke({ width: 0.3, color: BUILDING_OUTLINE, alpha });
  }
  graphics.circle(cx + 1.6, base - 0.6, 0.9).fill({ color: 0x4d7c0f, alpha: 0.8 * alpha });
}

function wonderAt(wonders: readonly Wonder[], building: Building): boolean {
  return wonders.some((wonder) => wonder.x === building.x && wonder.y === building.y);
}

export function drawMonuments(graphics: Graphics, frame: Pick<Frame, "wonders" | "graves" | "stones" | "ruins" | "buildings">): void {
  graphics.clear();
  const lists = coldListsOf(frame);
  for (const ruin of lists.ruins) drawRuin(graphics, ruin);
  for (const grave of lists.graves) drawGrave(graphics, grave);
  for (const stone of lists.stones) drawStone(graphics, stone);
  for (const building of frame.buildings) {
    if (building.kind === "Wonder" && !wonderAt(lists.wonders, building)) drawWonder(graphics, { kind: "StoneCircle", phase: "Complete", progress: 100, x: building.x, y: building.y });
  }
  const ordered = lists.wonders.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  for (const wonder of ordered) drawWonder(graphics, wonder);
}

export function drawRivalryLines(graphics: Graphics, rivalries: readonly Rivalry[], positionOf: (id: number) => Point | null, near: boolean, selectedId: number | null, wrapWidth: number): number {
  graphics.clear();
  const lines = selectRivalryLines(rivalries, positionOf, { near, selectedId, wrapWidth });
  for (const line of lines) {
    const length = Math.hypot(line.to.x - line.from.x, line.to.y - line.from.y);
    if (length < 1) continue;
    const ux = (line.to.x - line.from.x) / length;
    const uy = (line.to.y - line.from.y) / length;
    for (let along = 0; along < length; along += 5) {
      const end = Math.min(length, along + 3);
      graphics.moveTo(line.from.x + ux * along, line.from.y + uy * along).lineTo(line.from.x + ux * end, line.from.y + uy * end);
    }
    graphics.stroke({ width: line.focus ? 1.6 : 0.9, color: RELATION_HOSTILE, alpha: 0.35 + 0.55 * line.strength, cap: "round" });
    for (const point of [line.from, line.to]) graphics.circle(point.x, point.y - 6, line.focus ? 1.4 : 1).fill({ color: RELATION_HOSTILE, alpha: 0.9 });
  }
  return lines.length;
}

export class LoreLayer {
  readonly world = new Container();
  private readonly monuments = new Graphics();
  private readonly rivalries = new Graphics();
  private signature = "";
  private drawnLines = 0;

  constructor() {
    this.world.addChild(this.monuments, this.rivalries);
  }

  update(frame: Frame): boolean {
    const signature = monumentsSignature(frame);
    if (signature === this.signature) return false;
    this.signature = signature;
    drawMonuments(this.monuments, frame);
    return true;
  }

  layout(far: boolean): void {
    this.monuments.visible = !far;
  }

  drawRivalries(rivalries: readonly Rivalry[], positionOf: (id: number) => Point | null, near: boolean, selectedId: number | null, wrapWidth: number): number {
    if ((!near || rivalries.length === 0) && this.drawnLines === 0) return 0;
    this.drawnLines = drawRivalryLines(this.rivalries, rivalries, positionOf, near, selectedId, wrapWidth);
    return this.drawnLines;
  }

  clear(): void {
    this.signature = "";
    this.drawnLines = 0;
    this.monuments.clear();
    this.rivalries.clear();
  }

  destroy(): void {
    this.world.destroy({ children: true });
  }
}

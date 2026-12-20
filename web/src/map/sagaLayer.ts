import { Container, Graphics, Text, TextStyle } from "pixi.js";
import type { Frame, InstitutionKind } from "../sim/types";
import { onScreen, wrappedWorldToScreen, type CameraLike, type ScreenRect } from "./geo";
import { BUILDING_OUTLINE, TILE_PX } from "./palette";
import { sagaMarks, sagaSignature, type InstitutionMark, type SagaMarks } from "./sagaMarks";

const INSTITUTION_TINTS: Record<InstitutionKind, number> = {
  School: 0x2563eb,
  Guildhall: 0xb45309,
  Temple: 0x7c5cbf,
};
const COUNCIL_COLOR = 0x60a5fa;
const QUILL_COLOR = 0xf8fafc;
const INK = 0x1e293b;
const EARTH = 0x7c5a3a;
const GOLD = 0xf5b83d;
const PLATE_LIMIT = 12;

const PLATE_STYLE = new TextStyle({
  fontFamily: ["Geist Variable", "Geist", "system-ui", "sans-serif"],
  fontSize: 10,
  fontWeight: "600",
  fill: "#FFFFFF",
  align: "center",
  stroke: { color: "#0b0d12", width: 3, join: "round" },
});

function center(value: number): number {
  return value * TILE_PX + TILE_PX / 2;
}

function drawGlyph(graphics: Graphics, mark: InstitutionMark): void {
  const cx = center(mark.x);
  const top = mark.y * TILE_PX - 4.5;
  const tint = INSTITUTION_TINTS[mark.kind];
  graphics.circle(cx, top, 2.6).fill({ color: 0xffffff, alpha: 0.95 }).stroke({ width: 0.5, color: tint });
  switch (mark.kind) {
    case "School":
      graphics.rect(cx - 1.5, top - 1, 1.3, 2).fill(tint);
      graphics.rect(cx + 0.2, top - 1, 1.3, 2).fill(tint);
      return;
    case "Guildhall":
      graphics.rect(cx - 1.4, top - 1.2, 2.8, 0.9).fill(tint);
      graphics.rect(cx - 0.35, top - 0.3, 0.7, 1.6).fill(tint);
      return;
    case "Temple":
      graphics.poly([cx - 1.6, top + 1, cx, top - 1.5, cx + 1.6, top + 1]).fill(tint);
      return;
  }
}

function drawCouncil(graphics: Graphics, x: number, y: number): void {
  const cx = center(x) + TILE_PX * 1.6;
  const cy = center(y) - TILE_PX * 1.6;
  graphics.circle(cx, cy, 2.4).fill({ color: 0x0b0d12, alpha: 0.75 });
  for (const angle of [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6]) {
    graphics.circle(cx + Math.cos(angle) * 1.25, cy + Math.sin(angle) * 1.25, 0.6).fill(COUNCIL_COLOR);
  }
}

function drawQuill(graphics: Graphics, x: number, y: number): void {
  const cx = center(x) - TILE_PX * 1.6;
  const cy = center(y) - TILE_PX * 1.4;
  graphics.poly([cx - 1.6, cy + 2.2, cx + 1.8, cy - 2.4, cx + 0.6, cy + 0.4]).fill({ color: QUILL_COLOR, alpha: 0.95 }).stroke({ width: 0.3, color: INK });
  graphics.moveTo(cx - 1.6, cy + 2.2).lineTo(cx - 2.2, cy + 3).stroke({ width: 0.5, color: INK });
}

function drawDigSite(graphics: Graphics, x: number, y: number, found: boolean): void {
  const cx = center(x);
  const cy = center(y);
  if (found) {
    graphics.ellipse(cx, cy + 0.6, 3.2, 1.4).fill({ color: EARTH, alpha: 0.85 });
    graphics.rect(cx - 1, cy - 2.4, 2, 2.4).fill(GOLD).stroke({ width: 0.35, color: BUILDING_OUTLINE });
    graphics.rect(cx - 1.2, cy - 2.8, 2.4, 0.6).fill(EARTH);
    return;
  }
  graphics.moveTo(cx - 2, cy - 2).lineTo(cx + 2, cy + 2).moveTo(cx + 2, cy - 2).lineTo(cx - 2, cy + 2);
  graphics.stroke({ width: 0.9, color: EARTH, alpha: 0.9, cap: "round" });
  graphics.circle(cx, cy, 3.4).stroke({ width: 0.5, color: GOLD, alpha: 0.7 });
}

export function drawSagaMarks(graphics: Graphics, marks: SagaMarks): void {
  graphics.clear();
  if (marks.capsule) drawDigSite(graphics, marks.capsule.x, marks.capsule.y, marks.capsule.found);
  for (const mark of marks.institutions) drawGlyph(graphics, mark);
  for (const mark of marks.councils) drawCouncil(graphics, mark.x, mark.y);
  for (const mark of marks.quills) drawQuill(graphics, mark.x, mark.y);
}

export class SagaLayer {
  readonly world = new Container();
  readonly screen = new Container();
  private readonly marksGraphics = new Graphics();
  private readonly plates = new Map<number, Text>();
  private marks: SagaMarks = { institutions: [], councils: [], quills: [], capsule: null };
  private signature = "";

  constructor() {
    this.world.addChild(this.marksGraphics);
  }

  update(frame: Frame): void {
    const marks = sagaMarks(frame);
    const signature = sagaSignature(marks);
    if (signature === this.signature) return;
    this.signature = signature;
    this.marks = marks;
    drawSagaMarks(this.marksGraphics, marks);
    const keep = new Set(marks.institutions.map((mark) => mark.id));
    for (const [id, text] of this.plates) {
      if (keep.has(id)) continue;
      text.destroy();
      this.plates.delete(id);
    }
    for (const mark of marks.institutions.slice(0, PLATE_LIMIT)) {
      const existing = this.plates.get(mark.id);
      if (existing) {
        if (existing.text !== mark.name) existing.text = mark.name;
        continue;
      }
      const text = new Text({ text: mark.name, style: PLATE_STYLE, resolution: 2 });
      text.anchor.set(0.5, 1);
      text.visible = false;
      this.screen.addChild(text);
      this.plates.set(mark.id, text);
    }
  }

  layout(camera: CameraLike, view: ScreenRect, near: boolean, scaledWrapWidth: number): void {
    this.world.visible = true;
    for (const mark of this.marks.institutions) {
      const text = this.plates.get(mark.id);
      if (!text) continue;
      if (!near) {
        text.visible = false;
        continue;
      }
      const point = wrappedWorldToScreen(camera, center(mark.x), mark.y * TILE_PX - 8, scaledWrapWidth, view.right - view.left);
      text.visible = onScreen(point, view, 40);
      if (text.visible) text.position.set(Math.round(point.x), Math.round(point.y));
    }
  }

  clear(): void {
    this.signature = "";
    this.marks = { institutions: [], councils: [], quills: [], capsule: null };
    this.marksGraphics.clear();
    for (const text of this.plates.values()) text.destroy();
    this.plates.clear();
  }

  destroy(): void {
    this.plates.clear();
    this.world.destroy({ children: true });
    this.screen.destroy({ children: true });
  }
}

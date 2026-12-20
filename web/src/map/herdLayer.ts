import { CanvasSource, Container, Sprite, Text, TextStyle, Texture } from "pixi.js";
import { herdLabel } from "../realm/mapShapes";
import type { Herd, Settlement } from "../sim/types";
import { wrappedWorldToScreen, type CameraLike, type ZoomTier } from "./geo";
import { HERD_MUTED, TILE_PX } from "./palette";

const GLYPH_PX = 32;
const SCREEN_PX: Readonly<Record<ZoomTier, number>> = { near: 15, mid: 12, far: 9 };
const ALPHA: Readonly<Record<ZoomTier, number>> = { near: 0.9, mid: 0.75, far: 0.4 };
const FAR_SETTLEMENT_TILES = 12;
const PICK_SCREEN_PX = 10;


const HOVER_STYLE = new TextStyle({
  fontFamily: ["Geist Variable", "Geist", "system-ui", "sans-serif"],
  fontSize: 12,
  fontWeight: "600",
  fill: "#F5F0E6",
  stroke: { color: "#1c1917", width: 3, join: "round" },
});

function paintGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const outline = (draw: () => void, width: number) => {
    ctx.strokeStyle = "#1c1917";
    ctx.lineWidth = width + 3;
    draw();
    ctx.stroke();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = width;
    draw();
    ctx.stroke();
  };
  const antlers = () => {
    ctx.beginPath();
    ctx.moveTo(13, 15);
    ctx.lineTo(9, 9);
    ctx.lineTo(5, 7);
    ctx.moveTo(9, 9);
    ctx.lineTo(8, 4);
    ctx.moveTo(19, 15);
    ctx.lineTo(23, 9);
    ctx.lineTo(27, 7);
    ctx.moveTo(23, 9);
    ctx.lineTo(24, 4);
  };
  outline(antlers, 2);
  ctx.beginPath();
  ctx.ellipse(16, 20, 5.5, 8, 0, 0, Math.PI * 2);
  ctx.fillStyle = "#1c1917";
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(16, 20, 4, 6.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(10, 15.5, 2.6, 1.4, -0.5, 0, Math.PI * 2);
  ctx.ellipse(22, 15.5, 2.6, 1.4, 0.5, 0, Math.PI * 2);
  ctx.fill();
}

function createGlyph(): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = GLYPH_PX;
  canvas.height = GLYPH_PX;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is not available");
  paintGlyph(ctx);
  return new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: "linear" }) });
}

function nearSettlement(herd: Herd, settlements: readonly Settlement[], worldWidth: number | null): boolean {
  for (const settlement of settlements) {
    let dx = Math.abs(settlement.x - herd.x);
    if (worldWidth) dx = Math.min(dx, worldWidth - dx);
    if (dx <= FAR_SETTLEMENT_TILES && Math.abs(settlement.y - herd.y) <= FAR_SETTLEMENT_TILES) return true;
  }
  return false;
}

export class HerdLayer {
  readonly world = new Container();
  readonly screen = new Container();
  private readonly glyph = createGlyph();
  private readonly sprites = new Map<number, Sprite>();
  private readonly pool: Sprite[] = [];
  private readonly hoverText = new Text({ text: "", style: HOVER_STYLE, resolution: 2 });
  private herds: readonly Herd[] = [];
  private settlements: readonly Settlement[] = [];
  private nearIds = new Set<number>();
  private herdsRef: readonly Herd[] | null = null;
  private settlementsRef: readonly Settlement[] | null = null;
  private tier: ZoomTier | null = null;
  private zoom = 0;
  private hovered: number | null = null;

  constructor() {
    this.hoverText.anchor.set(0.5, 1);
    this.hoverText.visible = false;
    this.screen.addChild(this.hoverText);
  }

  update(herds: readonly Herd[] | undefined, settlements: readonly Settlement[], worldWidth: number | null): void {
    const list = herds ?? [];
    if (list === this.herdsRef && settlements === this.settlementsRef) return;
    this.herdsRef = list;
    this.settlementsRef = settlements;
    this.herds = list;
    this.settlements = settlements;
    this.nearIds = new Set(list.filter((herd) => nearSettlement(herd, settlements, worldWidth)).map((herd) => herd.id));
    const alive = new Set<number>();
    for (const herd of list) {
      alive.add(herd.id);
      let sprite = this.sprites.get(herd.id);
      if (!sprite) {
        sprite = this.pool.pop() ?? new Sprite(this.glyph);
        sprite.anchor.set(0.5, 0.55);
        this.sprites.set(herd.id, sprite);
        this.world.addChild(sprite);
      }
      sprite.tint = HERD_MUTED[herd.kind] ?? HERD_MUTED.Reindeer;
      sprite.position.set(herd.x * TILE_PX + TILE_PX / 2, herd.y * TILE_PX + TILE_PX / 2);
    }
    for (const [id, sprite] of this.sprites) {
      if (alive.has(id)) continue;
      this.world.removeChild(sprite);
      this.pool.push(sprite);
      this.sprites.delete(id);
    }
    if (this.hovered !== null && !alive.has(this.hovered)) this.hovered = null;
    this.tier = null;
  }

  layout(camera: CameraLike, tier: ZoomTier, scaledWrapWidth: number, viewWidth: number): void {
    if (tier !== this.tier || camera.zoom !== this.zoom) {
      this.tier = tier;
      this.zoom = camera.zoom;
      const scale = SCREEN_PX[tier] / Math.max(0.01, camera.zoom) / GLYPH_PX;
      for (const herd of this.herds) {
        const sprite = this.sprites.get(herd.id);
        if (!sprite) continue;
        sprite.scale.set(scale);
        sprite.visible = tier !== "far" || this.nearIds.has(herd.id) || herd.id === this.hovered;
        sprite.alpha = herd.id === this.hovered ? 1 : ALPHA[tier];
      }
    }
    const hovered = this.hovered === null ? undefined : this.herds.find((herd) => herd.id === this.hovered);
    this.hoverText.visible = hovered !== undefined;
    if (!hovered) return;
    const point = wrappedWorldToScreen(camera, hovered.x * TILE_PX + TILE_PX / 2, hovered.y * TILE_PX, scaledWrapWidth, viewWidth);
    this.hoverText.position.set(Math.round(point.x), Math.round(point.y - SCREEN_PX[tier] / 2));
  }

  pick(camera: CameraLike, screenX: number, screenY: number, scaledWrapWidth: number, viewWidth: number, tier: ZoomTier): Herd | null {
    let best: Herd | null = null;
    let bestDistance = PICK_SCREEN_PX * PICK_SCREEN_PX;
    for (const herd of this.herds) {
      if (tier === "far" && !this.nearIds.has(herd.id)) continue;
      const point = wrappedWorldToScreen(camera, herd.x * TILE_PX + TILE_PX / 2, herd.y * TILE_PX + TILE_PX / 2, scaledWrapWidth, viewWidth);
      const distance = (point.x - screenX) ** 2 + (point.y - screenY) ** 2;
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = herd;
      }
    }
    return best;
  }

  setHovered(herd: Herd | null): boolean {
    const id = herd?.id ?? null;
    if (id === this.hovered) return false;
    this.hovered = id;
    if (herd) this.hoverText.text = herdLabel(herd, this.settlements);
    this.tier = null;
    return true;
  }

  clear(): void {
    for (const sprite of this.sprites.values()) {
      this.world.removeChild(sprite);
      this.pool.push(sprite);
    }
    this.sprites.clear();
    this.herds = [];
    this.settlements = [];
    this.herdsRef = null;
    this.settlementsRef = null;
    this.nearIds = new Set();
    this.hovered = null;
    this.hoverText.visible = false;
    this.tier = null;
  }

  destroy(): void {
    this.clear();
    for (const sprite of this.pool) sprite.destroy();
    this.pool.length = 0;
    this.world.destroy({ children: true });
    this.screen.destroy({ children: true });
    this.glyph.destroy(true);
  }
}

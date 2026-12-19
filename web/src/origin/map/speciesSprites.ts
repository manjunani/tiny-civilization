import { CanvasSource, Texture } from "pixi.js";
import { bodySignature, cssColor, hslToRgb, hueDegrees, spriteShape, type SpriteShape } from "../body";

export const SPRITE_PX = 48;
export const MAX_CACHED_SPECIES = 256;

function tone(shape: SpriteShape, saturation: number, lightness: number): string {
  return cssColor(hslToRgb(hueDegrees(shape.hue), saturation, lightness));
}

function outlineRadius(shape: SpriteShape, angle: number, radius: number): number {
  return radius * (1 + shape.wobble * Math.cos(shape.lobes * angle));
}

export function drawOrganism(ctx: CanvasRenderingContext2D, body: Uint8Array, px: number): void {
  const shape = spriteShape(body);
  const center = px / 2;
  const radius = shape.radius * px * 0.62;
  ctx.clearRect(0, 0, px, px);
  ctx.save();
  ctx.translate(center, center);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (shape.signal) {
    const glow = ctx.createRadialGradient(0, 0, radius * 0.6, 0, 0, px * 0.5);
    glow.addColorStop(0, `${tone(shape, 0.9, 0.7)}66`);
    glow.addColorStop(1, `${tone(shape, 0.9, 0.7)}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(-center, -center, px, px);
  }

  ctx.strokeStyle = tone(shape, 0.45, 0.72);
  ctx.lineWidth = Math.max(1, px * 0.03);
  for (let index = 0; index < shape.flagella; index += 1) {
    const angle = Math.PI + (index - (shape.flagella - 1) / 2) * 0.55;
    const startX = Math.cos(angle) * radius * 0.92;
    const startY = Math.sin(angle) * radius * 0.92;
    const length = px * 0.3;
    const endX = Math.cos(angle) * (radius + length);
    const endY = Math.sin(angle) * (radius + length);
    const bend = (index % 2 === 0 ? 1 : -1) * px * 0.08;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.bezierCurveTo(
      startX + Math.cos(angle) * length * 0.35 - Math.sin(angle) * bend,
      startY + Math.sin(angle) * length * 0.35 + Math.cos(angle) * bend,
      startX + Math.cos(angle) * length * 0.7 + Math.sin(angle) * bend,
      startY + Math.sin(angle) * length * 0.7 - Math.cos(angle) * bend,
      endX,
      endY,
    );
    ctx.stroke();
  }

  if (shape.spikes > 0) {
    ctx.fillStyle = tone(shape, 0.35, 0.82);
    const length = shape.spikeLength * px;
    for (let index = 0; index < shape.spikes; index += 1) {
      const angle = (index / shape.spikes) * Math.PI * 2 + Math.PI / shape.spikes;
      const base = outlineRadius(shape, angle, radius) * 0.92;
      const half = Math.PI / Math.max(6, shape.spikes * 1.6);
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle - half) * base, Math.sin(angle - half) * base);
      ctx.lineTo(Math.cos(angle) * (base + length), Math.sin(angle) * (base + length));
      ctx.lineTo(Math.cos(angle + half) * base, Math.sin(angle + half) * base);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.beginPath();
  const steps = 48;
  for (let index = 0; index <= steps; index += 1) {
    const angle = (index / steps) * Math.PI * 2;
    const r = outlineRadius(shape, angle, radius);
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  const fill = ctx.createRadialGradient(-radius * 0.3, -radius * 0.3, radius * 0.1, 0, 0, radius * 1.1);
  fill.addColorStop(0, tone(shape, 0.75, 0.78));
  fill.addColorStop(1, tone(shape, 0.7, 0.46));
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1, shape.rimWidth * px);
  ctx.strokeStyle = shape.armour > 0.45 ? tone(shape, 0.25, 0.2) : tone(shape, 0.6, 0.3);
  ctx.stroke();

  ctx.fillStyle = tone(shape, 0.5, 0.32);
  ctx.beginPath();
  ctx.arc(radius * 0.05, radius * 0.08, radius * 0.24, 0, Math.PI * 2);
  ctx.fill();

  if (shape.mouth) {
    ctx.strokeStyle = "#1b1d24";
    ctx.lineWidth = Math.max(1, px * 0.035);
    ctx.beginPath();
    ctx.arc(radius * 0.78, 0, radius * 0.22, Math.PI * 0.6, Math.PI * 1.4);
    ctx.stroke();
  }

  if (shape.eyes > 0) {
    const offsets = shape.eyes === 1 ? [0] : [-1, 1];
    for (const offset of offsets) {
      const x = radius * 0.5;
      const y = offset * radius * 0.32;
      ctx.fillStyle = "#f8fafc";
      ctx.beginPath();
      ctx.arc(x, y, radius * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0b0d12";
      ctx.beginPath();
      ctx.arc(x + radius * 0.05, y, radius * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function organismCanvas(body: Uint8Array, px: number = SPRITE_PX): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  drawOrganism(ctx, body, px);
  return canvas;
}

interface CachedSprite {
  signature: string;
  texture: Texture;
}

export class SpeciesSpriteCache {
  private readonly entries = new Map<number, CachedSprite>();
  private readonly pinned = new Set<number>();

  beginLayout(): void {
    this.pinned.clear();
  }

  get(species: number, body: Uint8Array): Texture | null {
    const signature = bodySignature(body);
    const cached = this.entries.get(species);
    if (cached && cached.signature === signature) {
      this.entries.delete(species);
      this.entries.set(species, cached);
      this.pinned.add(species);
      return cached.texture;
    }
    if (cached && this.pinned.has(species)) return cached.texture;
    if (!this.makeRoom()) return null;
    if (cached) {
      cached.texture.destroy(true);
      this.entries.delete(species);
    }
    const canvas = organismCanvas(body);
    if (!canvas) return null;
    const texture = new Texture({ source: new CanvasSource({ resource: canvas, scaleMode: "linear", autoGenerateMipmaps: true }) });
    this.entries.set(species, { signature, texture });
    this.pinned.add(species);
    return texture;
  }

  private makeRoom(): boolean {
    if (this.entries.size < MAX_CACHED_SPECIES) return true;
    for (const [species, entry] of this.entries) {
      if (this.pinned.has(species)) continue;
      entry.texture.destroy(true);
      this.entries.delete(species);
      return true;
    }
    return false;
  }

  clear(): void {
    for (const entry of this.entries.values()) entry.texture.destroy(true);
    this.entries.clear();
    this.pinned.clear();
  }
}

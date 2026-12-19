import { CanvasSource, Container, Graphics, Sprite, Texture } from "pixi.js";
import { visibleTileSpan } from "../../map/camera";
import type { CameraLike, ViewSize, ZoomTier } from "../../map/geo";
import { TILE_PX } from "../../map/palette";
import { hueColor } from "../body";
import { ORGANISM_FLAGS, ORIGIN_SUB, type FieldGrid, type FieldKind, type OriginFrameView, type OriginTree } from "../types";
import { SpeciesSpriteCache } from "./speciesSprites";

export const CELL_PX = TILE_PX / ORIGIN_SUB;
const MID_MIN_SCREEN_PX = 2.6;
const NEAR_MIN_SCREEN_PX = 7;
const CULL_MARGIN_TILES = 2;
const DIM_ALPHA = 0.14;
const BLOOM_MID_ALPHA = 0.32;
const SIGNAL_RING = 0xfde68a;
const MATING_RING = 0xf9a8d4;
const BOND_COLOR = 0xe0f2fe;
const SELECT_COLOR = 0xffffff;
const FOCUS_COLOR = 0xf5b83d;

const FIELD_RAMPS: Record<FieldKind, [number, number, number]> = {
  light: [253, 224, 71],
  chemistry: [45, 212, 191],
  detritus: [194, 133, 74],
};

export function latticeCenter(value: number): number {
  return (value + 0.5) * CELL_PX;
}

interface CanvasLayer {
  canvas: HTMLCanvasElement;
  image: ImageData;
  texture: Texture;
  sprite: Sprite;
}

function canvasLayer(width: number, height: number): CanvasLayer | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const image = ctx.createImageData(width, height);
  const texture = new Texture({ source: new CanvasSource({ resource: canvas, scaleMode: "linear" }) });
  const sprite = new Sprite(texture);
  sprite.scale.set(TILE_PX);
  return { canvas, image, texture, sprite };
}

function commit(layer: CanvasLayer): void {
  layer.canvas.getContext("2d")?.putImageData(layer.image, 0, 0);
  layer.texture.source.update();
}

function dotTexture(): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(16, 16, 4, 16, 16, 15);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.7, "rgba(255,255,255,0.95)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(16, 16, 15, 0, Math.PI * 2);
    ctx.fill();
  }
  return new Texture({ source: new CanvasSource({ resource: canvas, scaleMode: "linear" }) });
}

export interface OriginMarks {
  selection: { x: number; y: number } | null;
  focusSpecies: number | null;
}

export class OriginLayer {
  readonly world = new Container();
  private readonly bonds = new Graphics();
  private readonly rings = new Graphics();
  private readonly marks = new Graphics();
  private readonly organisms = new Container();
  private readonly pool: Sprite[] = [];
  private readonly dot: Texture;
  private readonly sprites = new SpeciesSpriteCache();
  private readonly bloom: CanvasLayer | null;
  private readonly field: CanvasLayer | null;
  private frame: OriginFrameView | null = null;
  private bodies = new Map<number, Uint8Array>();
  private marksState: OriginMarks = { selection: null, focusSpecies: null };
  private bloomKey = "";
  private layoutKey = "";
  private frameVersion = 0;
  private treeVersion = 0;
  private used = 0;

  constructor(
    private readonly tilesX: number,
    tilesY: number,
  ) {
    this.dot = dotTexture();
    this.field = canvasLayer(tilesX, tilesY);
    this.bloom = canvasLayer(tilesX, tilesY);
    if (this.field) {
      this.field.sprite.alpha = 0.7;
      this.field.sprite.visible = false;
      this.world.addChild(this.field.sprite);
    }
    if (this.bloom) {
      this.bloom.sprite.visible = false;
      this.world.addChild(this.bloom.sprite);
    }
    this.world.addChild(this.organisms, this.bonds, this.rings, this.marks);
    this.world.visible = false;
  }

  setActive(active: boolean): void {
    this.world.visible = active;
    if (!active) this.clear();
  }

  clear(): void {
    this.frame = null;
    this.bodies = new Map();
    this.bloomKey = "";
    this.layoutKey = "";
    this.hideFrom(0);
    this.bonds.clear();
    this.rings.clear();
    this.marks.clear();
    if (this.bloom) this.bloom.sprite.visible = false;
    if (this.field) this.field.sprite.visible = false;
    this.sprites.clear();
  }

  destroy(): void {
    this.sprites.clear();
    this.dot.destroy(true);
    this.bloom?.texture.destroy(true);
    this.field?.texture.destroy(true);
    this.world.destroy({ children: true });
  }

  setFrame(frame: OriginFrameView | null): void {
    this.frame = frame;
    this.frameVersion += 1;
  }

  setTree(tree: OriginTree | null): void {
    const bodies = new Map<number, Uint8Array>();
    for (const node of tree?.nodes ?? []) if (node.body) bodies.set(node.id, node.body);
    this.bodies = bodies;
    this.treeVersion += 1;
  }

  setMarks(marks: OriginMarks): void {
    this.marksState = marks;
  }

  setField(field: FieldGrid | null): void {
    const layer = this.field;
    if (!layer) return;
    if (!field) {
      layer.sprite.visible = false;
      return;
    }
    const [r, g, b] = FIELD_RAMPS[field.kind];
    const data = layer.image.data;
    const tiles = Math.min(field.data.length, layer.canvas.width * layer.canvas.height);
    for (let tile = 0; tile < tiles; tile += 1) {
      const value = field.data[tile] ?? 0;
      data[tile * 4] = r;
      data[tile * 4 + 1] = g;
      data[tile * 4 + 2] = b;
      data[tile * 4 + 3] = Math.round(value * 0.78);
    }
    commit(layer);
    layer.sprite.visible = true;
  }

  private hideFrom(start: number): void {
    for (let index = start; index < this.used; index += 1) {
      const sprite = this.pool[index] as Sprite;
      sprite.visible = false;
      sprite.texture = this.dot;
    }
    this.used = Math.min(this.used, start);
  }

  private acquire(index: number): Sprite {
    let sprite = this.pool[index];
    if (!sprite) {
      sprite = new Sprite(this.dot);
      sprite.anchor.set(0.5);
      this.pool.push(sprite);
      this.organisms.addChild(sprite);
    }
    sprite.visible = true;
    return sprite;
  }

  private drawBloom(): void {
    const layer = this.bloom;
    const frame = this.frame;
    if (!layer || !frame) return;
    const focus = this.marksState.focusSpecies;
    const key = `${this.frameVersion}:${focus ?? "-"}`;
    if (key === this.bloomKey) return;
    this.bloomKey = key;
    const data = layer.image.data;
    data.fill(0);
    const { density, dominantHue, width, height } = frame.tiles;
    if (focus === null) {
      for (let tile = 0; tile < width * height; tile += 1) {
        const count = density[tile] ?? 0;
        if (count === 0) continue;
        const rgb = hueColor(dominantHue[tile] ?? 0, 0.8, 0.6);
        data[tile * 4] = (rgb >> 16) & 0xff;
        data[tile * 4 + 1] = (rgb >> 8) & 0xff;
        data[tile * 4 + 2] = rgb & 0xff;
        data[tile * 4 + 3] = Math.min(255, 70 + count * 24);
      }
    } else {
      const focusCounts = new Uint8Array(width * height);
      let focusHue = 0;
      for (let index = 0; index < frame.count; index += 1) {
        if (frame.species[index] !== focus) continue;
        const tile = Math.floor((frame.y[index] ?? 0) / ORIGIN_SUB) * width + Math.floor((frame.x[index] ?? 0) / ORIGIN_SUB);
        if (tile >= 0 && tile < focusCounts.length) focusCounts[tile] = Math.min(255, (focusCounts[tile] ?? 0) + 1);
        focusHue = frame.hue[index] ?? focusHue;
      }
      const rgb = hueColor(focusHue, 0.85, 0.62);
      for (let tile = 0; tile < width * height; tile += 1) {
        const mine = focusCounts[tile] ?? 0;
        const all = density[tile] ?? 0;
        if (mine > 0) {
          data[tile * 4] = (rgb >> 16) & 0xff;
          data[tile * 4 + 1] = (rgb >> 8) & 0xff;
          data[tile * 4 + 2] = rgb & 0xff;
          data[tile * 4 + 3] = Math.min(255, 110 + mine * 30);
        } else if (all > 0) {
          data[tile * 4] = 120;
          data[tile * 4 + 1] = 128;
          data[tile * 4 + 2] = 140;
          data[tile * 4 + 3] = Math.min(90, 20 + all * 6);
        }
      }
    }
    commit(layer);
  }

  layout(camera: CameraLike, tier: ZoomTier, view: ViewSize, wraps = false): void {
    if (!this.world.visible) return;
    const frame = this.frame;
    const { left, top, right, bottom } = visibleTileSpan(camera, view, TILE_PX, this.tilesX, wraps, CULL_MARGIN_TILES);
    const { selection, focusSpecies } = this.marksState;
    const key = [
      tier,
      left,
      top,
      right,
      bottom,
      camera.zoom.toFixed(3),
      this.frameVersion,
      this.treeVersion,
      focusSpecies ?? "-",
      selection ? `${selection.x},${selection.y}` : "-",
    ].join("|");
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    this.drawMarks(camera.zoom);
    if (!frame) {
      this.hideFrom(0);
      this.bonds.clear();
      this.rings.clear();
      return;
    }
    this.drawBloom();
    if (this.bloom) {
      this.bloom.sprite.visible = tier !== "near";
      this.bloom.sprite.alpha = tier === "far" ? 1 : BLOOM_MID_ALPHA;
    }
    if (tier === "far") {
      this.hideFrom(0);
      this.bonds.clear();
      this.rings.clear();
      return;
    }
    this.placeOrganisms(frame, tier, camera.zoom, { left: left * ORIGIN_SUB, top: top * ORIGIN_SUB, right: right * ORIGIN_SUB, bottom: bottom * ORIGIN_SUB });
  }

  private placeOrganisms(frame: OriginFrameView, tier: ZoomTier, zoom: number, rect: { left: number; top: number; right: number; bottom: number }): void {
    const near = tier === "near";
    const focus = this.marksState.focusSpecies;
    const minWorld = (near ? NEAR_MIN_SCREEN_PX : MID_MIN_SCREEN_PX) / zoom;
    const visible: number[] = [];
    this.sprites.beginLayout();
    let slot = 0;
    for (let index = 0; index < frame.count; index += 1) {
      const x = frame.x[index] ?? 0;
      const y = frame.y[index] ?? 0;
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
      visible.push(index);
      const species = frame.species[index] ?? 0;
      const size = frame.size[index] ?? 0;
      const sprite = this.acquire(slot);
      slot += 1;
      const body = near ? this.bodies.get(species) : undefined;
      const texture = body ? this.sprites.get(species, body) : null;
      if (texture) {
        sprite.texture = texture;
        sprite.tint = 0xffffff;
        const worldSize = Math.max(CELL_PX * (1.2 + (size / 255) * 1.4), minWorld);
        sprite.scale.set(worldSize / (texture.width * 0.62));
      } else {
        sprite.texture = this.dot;
        sprite.tint = hueColor(frame.hue[index] ?? 0, 0.78, 0.6);
        const worldSize = Math.max(CELL_PX * (near ? 0.9 + (size / 255) * 1.1 : 0.55 + (size / 255) * 0.8), minWorld);
        sprite.scale.set(worldSize / this.dot.width);
      }
      sprite.alpha = focus !== null && species !== focus ? DIM_ALPHA : 1;
      sprite.position.set(latticeCenter(x), latticeCenter(y));
    }
    this.hideFrom(slot);
    this.used = slot;
    this.drawBonds(frame, visible, zoom, focus);
    this.drawRings(frame, visible, zoom, near, focus);
  }

  private drawBonds(frame: OriginFrameView, visible: readonly number[], zoom: number, focus: number | null): void {
    const graphics = this.bonds;
    graphics.clear();
    const groups = new Map<number, number[]>();
    for (const index of visible) {
      const colony = frame.colony[index] ?? 0;
      if (colony === 0) continue;
      if (focus !== null && frame.species[index] !== focus) continue;
      const list = groups.get(colony);
      if (list) list.push(index);
      else groups.set(colony, [index]);
    }
    let drawn = false;
    for (const members of groups.values()) {
      for (let a = 0; a < members.length; a += 1) {
        const first = members[a] as number;
        for (let b = a + 1; b < members.length; b += 1) {
          const second = members[b] as number;
          const dx = Math.abs((frame.x[first] ?? 0) - (frame.x[second] ?? 0));
          const dy = Math.abs((frame.y[first] ?? 0) - (frame.y[second] ?? 0));
          if (dx > 1 || dy > 1) continue;
          graphics.moveTo(latticeCenter(frame.x[first] ?? 0), latticeCenter(frame.y[first] ?? 0));
          graphics.lineTo(latticeCenter(frame.x[second] ?? 0), latticeCenter(frame.y[second] ?? 0));
          drawn = true;
        }
      }
    }
    if (drawn) graphics.stroke({ width: Math.max(0.25, 1.6 / zoom), color: BOND_COLOR, alpha: 0.6 });
  }

  private drawRings(frame: OriginFrameView, visible: readonly number[], zoom: number, near: boolean, focus: number | null): void {
    const graphics = this.rings;
    graphics.clear();
    if (!near) return;
    let signals = false;
    for (const index of visible) {
      if (!((frame.flags[index] ?? 0) & ORGANISM_FLAGS.signalling)) continue;
      if (focus !== null && frame.species[index] !== focus) continue;
      graphics.circle(latticeCenter(frame.x[index] ?? 0), latticeCenter(frame.y[index] ?? 0), CELL_PX * 1.15);
      signals = true;
    }
    if (signals) graphics.stroke({ width: Math.max(0.3, 1.2 / zoom), color: SIGNAL_RING, alpha: 0.8 });
    let mating = false;
    for (const index of visible) {
      if (!((frame.flags[index] ?? 0) & ORGANISM_FLAGS.mating)) continue;
      if (focus !== null && frame.species[index] !== focus) continue;
      graphics.circle(latticeCenter(frame.x[index] ?? 0), latticeCenter(frame.y[index] ?? 0), CELL_PX * 0.85);
      mating = true;
    }
    if (mating) graphics.stroke({ width: Math.max(0.3, 1 / zoom), color: MATING_RING, alpha: 0.85 });
  }

  private drawMarks(zoom: number): void {
    const graphics = this.marks;
    graphics.clear();
    const selection = this.marksState.selection;
    if (!selection) return;
    const radius = Math.max(CELL_PX * 2.2, 9 / zoom);
    const color = this.marksState.focusSpecies !== null ? FOCUS_COLOR : SELECT_COLOR;
    graphics.circle(latticeCenter(selection.x), latticeCenter(selection.y), radius).stroke({ width: Math.max(0.4, 2 / zoom), color, alpha: 0.95 });
  }

  pick(worldX: number, worldY: number, radiusWorld: number): { x: number; y: number } | null {
    const frame = this.frame;
    if (!frame || !this.world.visible) return null;
    let best = -1;
    let bestDistance = radiusWorld * radiusWorld;
    for (let index = 0; index < frame.count; index += 1) {
      const dx = latticeCenter(frame.x[index] ?? 0) - worldX;
      const dy = latticeCenter(frame.y[index] ?? 0) - worldY;
      const distance = dx * dx + dy * dy;
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    return best < 0 ? null : { x: frame.x[best] ?? 0, y: frame.y[best] ?? 0 };
  }
}

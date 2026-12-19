import { Container, Sprite, Text, TextStyle } from "pixi.js";
import type { CitizenSummary } from "../sim/types";
import { HUMAN_ASPECT, type SpriteAtlas } from "./atlas";
import { wrappedWorldToScreen, type CameraLike, type ZoomTier } from "./geo";
import { AGENT_HALO, FALLBACK_CITIZEN_COLOR, OCCUPATION_COLORS, SELECTION_RING, TILE_PX } from "./palette";

const BODY_WORLD_PX = 7;
const MIN_BODY_SCREEN_PX = 9;
const HALO_FACTOR = 2.3;
const SELECT_FACTOR = 2.6;
const MIN_INTERPOLATION_MS = 30;
const MAX_INTERPOLATION_MS = 1000;
const TELEPORT_TILES = 6;
const BOB_PX = 1.1;

export interface Mover {
  citizen: CitizenSummary;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  phase: number;
}

interface CitizenSprite {
  body: Sprite;
  halo: Sprite | null;
}

export function tileCenter(value: number): number {
  return value * TILE_PX + TILE_PX / 2;
}

export const FAR_BODY_SCREEN_PX = 4;

export function bodyWorldSize(zoom: number, minScreenPx: number = MIN_BODY_SCREEN_PX): number {
  return Math.max(BODY_WORLD_PX, minScreenPx / Math.max(zoom, 0.0001));
}

export interface CitizenLayoutOptions {
  settledHidden: ReadonlySet<number> | null;
  scaledWrapWidth: number;
}

export function citizenHiddenAtFar(citizen: CitizenSummary, selectedId: number | null, settlementIds: ReadonlySet<number> | null): boolean {
  if (!settlementIds || citizen.agent || citizen.id === selectedId) return false;
  return citizen.settlement !== null && settlementIds.has(citizen.settlement);
}

const TAG_STYLE = new TextStyle({
  fontFamily: ["Geist Variable", "Geist", "system-ui", "sans-serif"],
  fontSize: 11,
  fontWeight: "600",
  fill: "#F4F4F5",
  stroke: { color: "#0b0d12", width: 3, join: "round" },
});

const AGENT_TAG_STYLE = new TextStyle({
  fontFamily: ["Geist Variable", "Geist", "system-ui", "sans-serif"],
  fontSize: 11,
  fontWeight: "700",
  fill: "#BFDBFE",
  stroke: { color: "#0b0d12", width: 3, join: "round" },
});

export class CitizenLayer {
  readonly world = new Container();
  readonly screen = new Container();
  private readonly halos = new Container();
  private readonly bodies = new Container();
  private readonly selection: Sprite;
  private readonly sprites = new Map<number, CitizenSprite>();
  private readonly bodyPool: Sprite[] = [];
  private readonly haloPool: Sprite[] = [];
  private readonly tags = new Map<number, Text>();
  private hoverTag: Text;
  movers = new Map<number, Mover>();
  private frameArrivedAt = 0;
  private interpolationMs = 250;
  private tintOverride: ReadonlyMap<number, number> | null = null;

  constructor(private readonly atlas: SpriteAtlas) {
    this.selection = new Sprite(atlas.ring);
    this.selection.anchor.set(0.5);
    this.selection.tint = SELECTION_RING;
    this.selection.visible = false;
    this.world.addChild(this.halos, this.selection, this.bodies);
    this.hoverTag = new Text({ text: "", style: TAG_STYLE, resolution: 2 });
    this.hoverTag.anchor.set(0.5, 1);
    this.hoverTag.visible = false;
    this.screen.addChild(this.hoverTag);
  }

  clear(): void {
    for (const id of Array.from(this.sprites.keys())) this.release(id);
    for (const tag of this.tags.values()) tag.destroy();
    this.tags.clear();
    this.movers.clear();
    this.frameArrivedAt = 0;
    this.selection.visible = false;
    this.hoverTag.visible = false;
  }

  private acquire(citizen: CitizenSummary): CitizenSprite {
    const body = this.bodyPool.pop() ?? new Sprite(this.atlas.human);
    body.anchor.set(0.5, 0.6);
    body.visible = true;
    this.bodies.addChild(body);
    let halo: Sprite | null = null;
    if (citizen.agent) halo = this.acquireHalo();
    return { body, halo };
  }

  private acquireHalo(): Sprite {
    const halo = this.haloPool.pop() ?? new Sprite(this.atlas.ring);
    halo.anchor.set(0.5);
    halo.tint = AGENT_HALO;
    halo.alpha = 0.95;
    halo.visible = true;
    this.halos.addChild(halo);
    return halo;
  }

  private release(id: number): void {
    const sprite = this.sprites.get(id);
    if (!sprite) return;
    sprite.body.removeFromParent();
    this.bodyPool.push(sprite.body);
    if (sprite.halo) {
      sprite.halo.removeFromParent();
      this.haloPool.push(sprite.halo);
    }
    this.sprites.delete(id);
    const tag = this.tags.get(id);
    if (tag) {
      tag.destroy();
      this.tags.delete(id);
    }
  }

  update(citizens: readonly CitizenSummary[], now: number): void {
    if (this.frameArrivedAt > 0) {
      const gap = now - this.frameArrivedAt;
      this.interpolationMs = Math.min(MAX_INTERPOLATION_MS, Math.max(MIN_INTERPOLATION_MS, gap * 0.9));
    }
    const progress = this.progress(now);
    const next = new Map<number, Mover>();
    for (const citizen of citizens) {
      const previous = this.movers.get(citizen.id);
      const toX = tileCenter(citizen.x);
      const toY = tileCenter(citizen.y);
      const phase = previous?.phase ?? (citizen.id * 1.7) % (Math.PI * 2);
      if (previous) {
        const fromX = previous.fromX + (previous.toX - previous.fromX) * progress;
        const fromY = previous.fromY + (previous.toY - previous.fromY) * progress;
        const teleported = Math.abs(toX - fromX) > TILE_PX * TELEPORT_TILES || Math.abs(toY - fromY) > TILE_PX * TELEPORT_TILES;
        next.set(citizen.id, teleported ? { citizen, fromX: toX, fromY: toY, toX, toY, phase } : { citizen, fromX, fromY, toX, toY, phase });
      } else {
        next.set(citizen.id, { citizen, fromX: toX, fromY: toY, toX, toY, phase });
      }
      let sprite = this.sprites.get(citizen.id);
      if (sprite && Boolean(sprite.halo) !== citizen.agent) {
        this.release(citizen.id);
        sprite = undefined;
      }
      if (!sprite) {
        sprite = this.acquire(citizen);
        this.sprites.set(citizen.id, sprite);
      }
      sprite.body.tint = this.tintFor(citizen);
    }
    for (const id of Array.from(this.sprites.keys())) {
      if (!next.has(id)) this.release(id);
    }
    this.movers = next;
    this.frameArrivedAt = now;
  }

  private tintFor(citizen: CitizenSummary): number {
    return this.tintOverride?.get(citizen.id) ?? OCCUPATION_COLORS[citizen.occupation] ?? FALLBACK_CITIZEN_COLOR;
  }

  setTintOverride(override: ReadonlyMap<number, number> | null): void {
    this.tintOverride = override;
    for (const [id, sprite] of this.sprites) {
      const mover = this.movers.get(id);
      if (mover) sprite.body.tint = this.tintFor(mover.citizen);
    }
  }

  progress(now: number): number {
    if (this.frameArrivedAt === 0) return 1;
    return Math.min(1, (now - this.frameArrivedAt) / this.interpolationMs);
  }

  interpolating(now: number): boolean {
    return this.progress(now) < 1;
  }

  positionOf(id: number, now: number): { x: number; y: number } | null {
    const mover = this.movers.get(id);
    if (!mover) return null;
    return this.moverPosition(mover, this.progress(now), now, false);
  }

  private moverPosition(mover: Mover, progress: number, now: number, bob: boolean): { x: number; y: number } {
    const x = mover.fromX + (mover.toX - mover.fromX) * progress;
    let y = mover.fromY + (mover.toY - mover.fromY) * progress;
    if (bob && progress < 1 && (mover.fromX !== mover.toX || mover.fromY !== mover.toY)) {
      y -= Math.abs(Math.sin(now / 110 + mover.phase)) * BOB_PX;
    }
    return { x, y };
  }

  layout(
    now: number,
    camera: CameraLike,
    tier: ZoomTier,
    selectedId: number | null,
    names: Record<number, string>,
    reducedMotion: boolean,
    view: { width: number; height: number },
    options: CitizenLayoutOptions,
  ): void {
    const progress = this.progress(now);
    const size = bodyWorldSize(camera.zoom, tier === "far" ? FAR_BODY_SCREEN_PX : MIN_BODY_SCREEN_PX);
    const showAllNames = tier === "near";
    const showAgentNames = tier !== "far";
    const wanted = new Set<number>();
    for (const mover of this.movers.values()) {
      const sprite = this.sprites.get(mover.citizen.id);
      if (!sprite) continue;
      const { x, y } = this.moverPosition(mover, progress, now, !reducedMotion);
      const hidden = citizenHiddenAtFar(mover.citizen, selectedId, options.settledHidden);
      sprite.body.visible = !hidden;
      if (sprite.halo) sprite.halo.visible = !hidden;
      if (hidden) continue;
      sprite.body.position.set(x, y);
      const walking = !reducedMotion && (mover.fromX !== mover.toX || mover.fromY !== mover.toY) && progress < 1;
      sprite.body.texture = walking && Math.floor(now / 160 + mover.phase * 4) % 2 === 1 ? this.atlas.humanStep : this.atlas.human;
      sprite.body.height = size * 1.35;
      sprite.body.width = size * 1.35 * HUMAN_ASPECT;
      if (sprite.halo) {
        sprite.halo.position.set(x, y);
        sprite.halo.width = size * HALO_FACTOR;
        sprite.halo.height = size * HALO_FACTOR;
      }
      if (mover.citizen.id === selectedId) {
        this.selection.visible = true;
        this.selection.position.set(x, y);
        this.selection.width = size * SELECT_FACTOR;
        this.selection.height = size * SELECT_FACTOR;
      }
      const isAgent = mover.citizen.agent;
      if (showAllNames || (isAgent && showAgentNames)) {
        const screenPoint = wrappedWorldToScreen(camera, x, y, options.scaledWrapWidth, view.width);
        const sx = screenPoint.x;
        const sy = screenPoint.y;
        if (sx < -60 || sy < -30 || sx > view.width + 60 || sy > view.height + 30) continue;
        const name = mover.citizen.name ?? names[mover.citizen.id];
        if (!name) continue;
        wanted.add(mover.citizen.id);
        let tag = this.tags.get(mover.citizen.id);
        if (!tag) {
          tag = new Text({ text: name, style: isAgent ? AGENT_TAG_STYLE : TAG_STYLE, resolution: 2 });
          tag.anchor.set(0.5, 1);
          this.tags.set(mover.citizen.id, tag);
          this.screen.addChild(tag);
        } else if (tag.text !== name) {
          tag.text = name;
        }
        tag.position.set(Math.round(sx), Math.round(sy - (size * camera.zoom) / 2 - (isAgent ? 6 : 3)));
      }
    }
    if (selectedId === null || !this.movers.has(selectedId)) this.selection.visible = false;
    for (const [id, tag] of this.tags) {
      if (wanted.has(id)) continue;
      tag.destroy();
      this.tags.delete(id);
    }
  }

  setHover(id: number | null, name: string | null, now: number, camera: CameraLike, scaledWrapWidth: number, viewWidth: number): void {
    if (id === null || !name || this.tags.has(id)) {
      this.hoverTag.visible = false;
      return;
    }
    const position = this.positionOf(id, now);
    if (!position) {
      this.hoverTag.visible = false;
      return;
    }
    this.hoverTag.text = name;
    this.hoverTag.visible = true;
    const size = bodyWorldSize(camera.zoom) * camera.zoom;
    const point = wrappedWorldToScreen(camera, position.x, position.y, scaledWrapWidth, viewWidth);
    this.hoverTag.position.set(Math.round(point.x), Math.round(point.y - size / 2 - 4));
  }

  pick(worldX: number, worldY: number, zoom: number, now: number, radiusScreenPx: number, wrapWorldWidth = 0): number | null {
    const progress = this.progress(now);
    const maxDistance = Math.max(radiusScreenPx / zoom, TILE_PX * 0.6, bodyWorldSize(zoom) * 0.8);
    let best: number | null = null;
    let bestDistance = maxDistance * maxDistance;
    for (const mover of this.movers.values()) {
      if (this.sprites.get(mover.citizen.id)?.body.visible === false) continue;
      const position = this.moverPosition(mover, progress, now, false);
      let dx = position.x - worldX;
      if (wrapWorldWidth > 0) dx -= Math.round(dx / wrapWorldWidth) * wrapWorldWidth;
      const dy = position.y - worldY;
      const distance = dx * dx + dy * dy;
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = mover.citizen.id;
      }
    }
    return best;
  }

  destroy(): void {
    this.clear();
    for (const sprite of this.bodyPool) sprite.destroy();
    for (const sprite of this.haloPool) sprite.destroy();
    this.hoverTag.destroy();
  }
}

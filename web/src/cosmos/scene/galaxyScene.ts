import { Container, Graphics, Particle, ParticleContainer, type Renderer, type Texture } from "pixi.js";
import { GALAXY_UNIT_LY, STAR_STATE_FLAGS, type CosmosFrameView, type GalaxyOwner, type StarTable } from "../contract";
import { useCosmosStore } from "../store";
import { hueToRgb, zoomedAt, type CosmosScene, type SceneInput, type ViewTransform } from "./types";

const BACKGROUND = 0x03040a;
const CLASS_COLORS = [0x9bb0ff, 0xaabfff, 0xcad7ff, 0xf8f7ff, 0xfff4ea, 0xffd2a1, 0xffb46b, 0x8c8ca0];
const SIGNAL_COLOR = 0x7dd3fc;
const PULSE_COLOR = 0xf4f4f5;
const FRONT_COLOR = 0xf87171;
const HOVER_RADIUS_PX = 10;
const MAX_SIGNAL_LY = 60_000;
const GALAXY_RADIUS_UNITS = 12_500;

export function galaxyFitScale(width: number, height: number, margin = 36): number {
  return Math.max(0.005, (Math.min(width, height) / 2 - margin) / GALAXY_RADIUS_UNITS);
}

export function signalRadiusLy(turn: number, bornTurn: number, turnYears: number, speedMilliC: number): number {
  return Math.max(0, (turn - bornTurn) * turnYears * (speedMilliC / 1000));
}

export function nearestStar(stars: StarTable, worldX: number, worldY: number, maxDistance: number, scale: number): number | null {
  let best: number | null = null;
  let bestDistance = maxDistance;
  for (let index = 0; index < stars.count; index += 1) {
    const distance = Math.hypot((stars.x[index] ?? 0) * scale - worldX, (stars.y[index] ?? 0) * scale - worldY);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  return best;
}

export class GalaxyScene implements CosmosScene {
  readonly root = new Container();
  readonly interactive = true;
  private readonly background = new Graphics();
  private readonly world = new Container();
  private readonly starsLayer: ParticleContainer;
  private readonly overlay = new Graphics();
  private readonly dotTexture: Texture;
  private view: ViewTransform = { x: 0, y: 0, zoom: 1 };
  private width = 1;
  private height = 1;
  private scale = 0.02;
  private starsKey: StarTable | null = null;
  private frameKey: CosmosFrameView | null = null;
  private ownersKey: readonly GalaxyOwner[] | null = null;
  private lastTurn = 0;
  private lastTurnAt = 0;
  private input: SceneInput | null = null;

  constructor(renderer: Renderer) {
    const dot = new Graphics().circle(8, 8, 8).fill(0xffffff);
    this.dotTexture = renderer.generateTexture(dot);
    dot.destroy();
    this.starsLayer = new ParticleContainer({ dynamicProperties: { position: false, color: true, vertex: true, rotation: false, uvs: false } });
    this.world.addChild(this.starsLayer, this.overlay);
    this.root.addChild(this.background, this.world);
  }

  resize(width: number, height: number): void {
    const first = this.width === 1 && this.height === 1;
    this.width = width;
    this.height = height;
    this.scale = galaxyFitScale(width, height);
    this.background.clear().rect(0, 0, width, height).fill(BACKGROUND);
    this.starsKey = null;
    if (first) this.resetView();
  }

  resetView(): void {
    this.view = { x: this.width / 2, y: this.height / 2, zoom: 1 };
  }

  pan(dx: number, dy: number): void {
    this.view = { ...this.view, x: this.view.x + dx, y: this.view.y + dy };
  }

  zoomAt(x: number, y: number, factor: number): void {
    this.view = zoomedAt(this.view, x, y, factor);
  }

  pointerMove(x: number, y: number): void {
    const stars = this.input?.cosmos.stars;
    if (!stars) return;
    const worldX = (x - this.view.x) / this.view.zoom;
    const worldY = (y - this.view.y) / this.view.zoom;
    const star = nearestStar(stars, worldX, worldY, HOVER_RADIUS_PX / this.view.zoom, this.scale);
    useCosmosStore.getState().setHoverStar(star === null ? null : { star, x, y });
  }

  pointerLeave(): void {
    useCosmosStore.getState().setHoverStar(null);
  }

  private placeStars(stars: StarTable): void {
    this.starsKey = stars;
    this.frameKey = null;
    this.starsLayer.removeParticles(0, this.starsLayer.particleChildren.length);
    for (let index = 0; index < stars.count; index += 1) {
      this.starsLayer.addParticle(
        new Particle({
          texture: this.dotTexture,
          x: (stars.x[index] ?? 0) * this.scale,
          y: (stars.y[index] ?? 0) * this.scale,
          anchorX: 0.5,
          anchorY: 0.5,
          scaleX: 0.14,
          scaleY: 0.14,
          tint: CLASS_COLORS[stars.starClass[index] ?? 0] ?? 0xffffff,
          alpha: 0.35,
        }),
      );
    }
  }

  private colorStars(stars: StarTable, frame: CosmosFrameView | null, owners: readonly GalaxyOwner[]): void {
    this.frameKey = frame;
    this.ownersKey = owners;
    const ownerColors = new Map(owners.map((owner) => [owner.owner, hueToRgb(owner.hue)]));
    const particles = this.starsLayer.particleChildren;
    for (let index = 0; index < stars.count; index += 1) {
      const particle = particles[index] as Particle | undefined;
      if (!particle) continue;
      const owner = frame?.owner[index] ?? 0;
      const development = frame?.development[index] ?? 0;
      const capital = ((frame?.flags[index] ?? 0) & STAR_STATE_FLAGS.capital) !== 0;
      if (owner > 0) {
        particle.tint = ownerColors.get(owner) ?? 0xffffff;
        particle.alpha = 0.55 + (development / 255) * 0.45;
        const size = capital ? 0.42 : 0.18 + (development / 255) * 0.14;
        particle.scaleX = size;
        particle.scaleY = size;
      } else {
        particle.tint = CLASS_COLORS[stars.starClass[index] ?? 0] ?? 0xffffff;
        particle.alpha = 0.3;
        particle.scaleX = 0.13;
        particle.scaleY = 0.13;
      }
    }
    this.starsLayer.update();
  }

  private smoothTurn(frame: CosmosFrameView, input: SceneInput, now: number): number {
    if (frame.turn !== this.lastTurn) {
      this.lastTurn = frame.turn;
      this.lastTurnAt = now;
    }
    if (!input.playing || input.cosmos.view?.phase !== "Eons" || input.reducedMotion) return frame.turn;
    const elapsed = Math.min(0.25, (now - this.lastTurnAt) / 1000);
    return frame.turn + elapsed * input.cosmos.eonsSpeed;
  }

  update(input: SceneInput, now: number): boolean {
    this.input = input;
    this.world.position.set(this.view.x, this.view.y);
    this.world.scale.set(this.view.zoom);
    const stars = input.cosmos.stars;
    if (!stars) return false;
    if (this.starsKey !== stars) this.placeStars(stars);
    const frame = input.cosmos.frame;
    const owners = input.cosmos.view?.galaxy?.owners ?? [];
    if (this.frameKey !== frame || this.ownersKey !== owners) this.colorStars(stars, frame, owners);
    this.overlay.clear();
    if (!frame) return false;
    const turn = this.smoothTurn(frame, input, now);
    const turnYears = input.cosmos.view && input.cosmos.view.turn_years > 0 ? input.cosmos.view.turn_years : 1000;
    const unitPx = this.scale / GALAXY_UNIT_LY;
    const home = input.cosmos.view?.galaxy?.home_star ?? null;
    if (home !== null && home < stars.count) {
      this.overlay.circle((stars.x[home] ?? 0) * this.scale, (stars.y[home] ?? 0) * this.scale, 7 / this.view.zoom).stroke({ width: 1.2 / this.view.zoom, color: 0xf5b83d, alpha: 0.9 });
    }
    for (let index = 0; index < stars.count; index += 1) {
      if (((frame.flags[index] ?? 0) & STAR_STATE_FLAGS.front) === 0) continue;
      this.overlay.circle((stars.x[index] ?? 0) * this.scale, (stars.y[index] ?? 0) * this.scale, 3.5 / this.view.zoom).stroke({ width: 1 / this.view.zoom, color: FRONT_COLOR, alpha: 0.7 });
    }
    for (const signal of frame.tail.signals) {
      if (signal.star >= stars.count) continue;
      const radiusLy = signalRadiusLy(turn, signal.born_turn, turnYears, signal.speed_milli_c);
      if (radiusLy <= 0 || radiusLy > MAX_SIGNAL_LY) continue;
      const alpha = 0.55 * (1 - radiusLy / MAX_SIGNAL_LY);
      this.overlay.circle((stars.x[signal.star] ?? 0) * this.scale, (stars.y[signal.star] ?? 0) * this.scale, radiusLy * unitPx).stroke({ width: 1.2 / this.view.zoom, color: SIGNAL_COLOR, alpha });
    }
    for (const pulse of frame.tail.pulses) {
      if (pulse.from >= stars.count || pulse.to >= stars.count) continue;
      const span = pulse.arrive_turn - pulse.sent_turn;
      const progress = span > 0 ? (turn - pulse.sent_turn) / span : 1;
      if (progress < 0 || progress > 1) continue;
      const fx = (stars.x[pulse.from] ?? 0) * this.scale;
      const fy = (stars.y[pulse.from] ?? 0) * this.scale;
      const tx = (stars.x[pulse.to] ?? 0) * this.scale;
      const ty = (stars.y[pulse.to] ?? 0) * this.scale;
      this.overlay.moveTo(fx, fy).lineTo(tx, ty).stroke({ width: 0.6 / this.view.zoom, color: PULSE_COLOR, alpha: 0.12 });
      this.overlay.circle(fx + (tx - fx) * progress, fy + (ty - fy) * progress, 1.8 / this.view.zoom).fill({ color: PULSE_COLOR, alpha: 0.9 });
    }
    return input.playing && input.cosmos.view?.phase === "Eons" && !input.reducedMotion;
  }

  destroy(): void {
    useCosmosStore.getState().setHoverStar(null);
    this.root.destroy({ children: true });
    this.dotTexture.destroy(true);
  }
}

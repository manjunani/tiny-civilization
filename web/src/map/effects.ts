import { Container, Graphics, Sprite, Text, TextStyle } from "pixi.js";
import type { EventTier } from "../sim/eventTiers";
import type { SpriteAtlas } from "./atlas";
import { wrappedWorldToScreen, type CameraLike } from "./geo";
import { GOLD, TILE_PX } from "./palette";

const PING_MS: Record<EventTier, number> = { 1: 2200, 2: 1600, 3: 1100 };
const PING_TILES: Record<EventTier, number> = { 1: 9, 2: 5, 3: 3 };
const PING_COLORS: Record<EventTier, number> = { 1: GOLD, 2: 0x93c5fd, 3: 0xe4e4e7 };
const BUBBLE_MS = 7000;
const MAX_BUBBLES = 4;
const MAX_PINGS = 24;

export type WeatherFx = "none" | "rain" | "storm" | "snow";

interface Ping {
  sprite: Sprite;
  startedAt: number;
  duration: number;
  maxSize: number;
}

interface Particle {
  sprite: Sprite;
  x: number;
  y: number;
  speed: number;
  drift: number;
}

interface Bubble {
  citizenId: number;
  container: Container;
  startedAt: number;
}

const BUBBLE_STYLE = new TextStyle({
  fontFamily: ["Geist Variable", "Geist", "system-ui", "sans-serif"],
  fontSize: 12,
  fill: "#18181B",
  wordWrap: true,
  wordWrapWidth: 220,
  lineHeight: 16,
});

export class EffectsLayer {
  readonly world = new Container();
  readonly screen = new Container();
  private readonly particlesLayer = new Container();
  private readonly bubbleLayer = new Container();
  private readonly pings: Ping[] = [];
  private readonly pingPool: Sprite[] = [];
  private particles: Particle[] = [];
  private weather: WeatherFx = "none";
  private readonly bubbles: Bubble[] = [];
  private readonly guide: Sprite;
  private guideTarget: number | null = null;
  private lastUpdate = 0;

  constructor(private readonly atlas: SpriteAtlas) {
    this.guide = new Sprite(atlas.ring);
    this.guide.anchor.set(0.5);
    this.guide.tint = GOLD;
    this.guide.visible = false;
    this.world.addChild(this.guide);
    this.screen.addChild(this.particlesLayer, this.bubbleLayer);
  }

  addPing(tileX: number, tileY: number, tier: EventTier, now: number, reducedMotion: boolean): void {
    if (this.pings.length >= MAX_PINGS) {
      const oldest = this.pings.shift();
      if (oldest) this.recyclePing(oldest);
    }
    const sprite = this.pingPool.pop() ?? new Sprite(this.atlas.ring);
    sprite.anchor.set(0.5);
    sprite.tint = PING_COLORS[tier];
    sprite.position.set((tileX + 0.5) * TILE_PX, (tileY + 0.5) * TILE_PX);
    sprite.visible = true;
    this.world.addChild(sprite);
    const maxSize = PING_TILES[tier] * TILE_PX * 2;
    const duration = reducedMotion ? PING_MS[tier] * 0.6 : PING_MS[tier];
    if (reducedMotion) {
      sprite.width = maxSize * 0.6;
      sprite.height = maxSize * 0.6;
    }
    this.pings.push({ sprite, startedAt: now, duration, maxSize: reducedMotion ? 0 : maxSize });
  }

  private recyclePing(ping: Ping): void {
    ping.sprite.removeFromParent();
    ping.sprite.visible = false;
    this.pingPool.push(ping.sprite);
  }

  setWeather(weather: WeatherFx, view: { width: number; height: number }): void {
    if (weather === this.weather) return;
    this.weather = weather;
    for (const particle of this.particles) particle.sprite.destroy();
    this.particles = [];
    if (weather === "none") return;
    const count = weather === "storm" ? 220 : weather === "rain" ? 140 : 90;
    for (let index = 0; index < count; index += 1) {
      const sprite = new Sprite(weather === "snow" ? this.atlas.flake : this.atlas.streak);
      sprite.anchor.set(0.5);
      if (weather === "snow") {
        const size = 2 + Math.random() * 2.5;
        sprite.width = size;
        sprite.height = size;
        sprite.alpha = 0.75;
      } else {
        sprite.width = 1.2;
        sprite.height = weather === "storm" ? 18 : 12;
        sprite.alpha = weather === "storm" ? 0.45 : 0.32;
        sprite.rotation = weather === "storm" ? 0.32 : 0.18;
        sprite.tint = 0xcfe3f5;
      }
      this.particlesLayer.addChild(sprite);
      this.particles.push({
        sprite,
        x: Math.random() * view.width,
        y: Math.random() * view.height,
        speed: weather === "snow" ? 22 + Math.random() * 20 : weather === "storm" ? 900 + Math.random() * 300 : 520 + Math.random() * 200,
        drift: weather === "snow" ? (Math.random() - 0.5) * 20 : weather === "storm" ? 300 : 90,
      });
    }
  }

  get weatherActive(): boolean {
    return this.weather !== "none";
  }

  addBubble(citizenId: number, text: string, now: number): void {
    const existing = this.bubbles.findIndex((bubble) => bubble.citizenId === citizenId);
    if (existing >= 0) this.removeBubbleAt(existing);
    while (this.bubbles.length >= MAX_BUBBLES) this.removeBubbleAt(0);
    const container = new Container();
    const label = new Text({ text: text.length > 140 ? `${text.slice(0, 139)}…` : text, style: BUBBLE_STYLE, resolution: 2 });
    const padX = 9;
    const padY = 6;
    const width = label.width + padX * 2;
    const height = label.height + padY * 2;
    const background = new Graphics()
      .roundRect(-width / 2, -height - 8, width, height, 8)
      .fill({ color: 0xffffff, alpha: 0.96 })
      .stroke({ width: 1.5, color: 0x2563eb })
      .poly([-6, -8.5, 6, -8.5, 0, -1])
      .fill({ color: 0xffffff, alpha: 0.96 });
    label.position.set(-width / 2 + padX, -height - 8 + padY);
    container.addChild(background, label);
    this.bubbleLayer.addChild(container);
    this.bubbles.push({ citizenId, container, startedAt: now });
  }

  dropBubblesFor(citizenId: number): void {
    for (let index = this.bubbles.length - 1; index >= 0; index -= 1) {
      if (this.bubbles[index]?.citizenId === citizenId) this.removeBubbleAt(index);
    }
  }

  private removeBubbleAt(index: number): void {
    const [bubble] = this.bubbles.splice(index, 1);
    bubble?.container.destroy({ children: true });
  }

  setGuideTarget(citizenId: number | null): void {
    this.guideTarget = citizenId;
    if (citizenId === null) this.guide.visible = false;
  }

  get guideCitizen(): number | null {
    return this.guideTarget;
  }

  update(
    now: number,
    camera: CameraLike,
    view: { width: number; height: number },
    positionOf: (id: number) => { x: number; y: number } | null,
    bodySize: number,
    reducedMotion: boolean,
    scaledWrapWidth = 0,
  ): boolean {
    const dt = this.lastUpdate === 0 ? 0 : Math.min(0.1, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;
    for (let index = this.pings.length - 1; index >= 0; index -= 1) {
      const ping = this.pings[index] as Ping;
      const t = (now - ping.startedAt) / ping.duration;
      if (t >= 1) {
        this.pings.splice(index, 1);
        this.recyclePing(ping);
        continue;
      }
      if (ping.maxSize > 0) {
        const size = Math.max(6 / camera.zoom, ping.maxSize * (0.15 + 0.85 * (1 - (1 - t) ** 3)));
        ping.sprite.width = size;
        ping.sprite.height = size;
      }
      ping.sprite.alpha = 0.9 * (1 - t);
    }
    if (!reducedMotion) {
      for (const particle of this.particles) {
        particle.y += particle.speed * dt;
        particle.x += particle.drift * dt;
        if (particle.y > view.height + 20) {
          particle.y = -20;
          particle.x = Math.random() * (view.width + 200) - 100;
        }
        if (particle.x > view.width + 40) particle.x -= view.width + 80;
        if (particle.x < -40) particle.x += view.width + 80;
        particle.sprite.position.set(particle.x, particle.y);
      }
    }
    this.particlesLayer.visible = !reducedMotion;
    for (let index = this.bubbles.length - 1; index >= 0; index -= 1) {
      const bubble = this.bubbles[index] as Bubble;
      const age = now - bubble.startedAt;
      const position = positionOf(bubble.citizenId);
      if (age > BUBBLE_MS || !position) {
        this.removeBubbleAt(index);
        continue;
      }
      bubble.container.alpha = age > BUBBLE_MS - 600 ? (BUBBLE_MS - age) / 600 : 1;
      const point = wrappedWorldToScreen(camera, position.x, position.y, scaledWrapWidth, view.width);
      bubble.container.position.set(Math.round(point.x), Math.round(point.y - (bodySize * camera.zoom) / 2 - 14));
    }
    if (this.guideTarget !== null) {
      const position = positionOf(this.guideTarget);
      if (position) {
        const pulse = reducedMotion ? 0.5 : (Math.sin(now / 260) + 1) / 2;
        const size = bodySize * (2.6 + pulse * 1.6);
        this.guide.visible = true;
        this.guide.position.set(position.x, position.y);
        this.guide.width = size;
        this.guide.height = size;
        this.guide.alpha = 0.55 + pulse * 0.45;
      } else {
        this.guide.visible = false;
      }
    }
    return this.pings.length > 0 || this.bubbles.length > 0 || (this.particles.length > 0 && !reducedMotion) || this.guide.visible;
  }

  clear(): void {
    for (const ping of this.pings) this.recyclePing(ping);
    this.pings.length = 0;
    while (this.bubbles.length > 0) this.removeBubbleAt(0);
    this.guideTarget = null;
    this.guide.visible = false;
  }

  destroy(): void {
    this.clear();
    for (const particle of this.particles) particle.sprite.destroy();
    this.particles = [];
    for (const sprite of this.pingPool) sprite.destroy();
  }
}

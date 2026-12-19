import { Container, Graphics, Particle, ParticleContainer, Text, TextStyle, type Renderer, type Texture } from "pixi.js";
import type { Body, SystemSite, SystemView } from "../contract";
import {
  OrbitClock,
  arcPoint,
  bodyPositions,
  fitScalePx,
  launchProgress,
  orbitRadiusPx,
  swarmCount,
  swarmPoint,
  type Vec,
} from "../orrery";
import { formatPopulation } from "../format";
import { zoomedAt, type CosmosScene, type SceneInput, type ViewTransform } from "./types";

const BACKGROUND = 0x05070d;
const ORBIT_COLOR = 0xa1a1aa;
const SUN_COLOR = 0xffc94d;
const SWARM_COLOR = 0xffe7a3;
const LAUNCH_COLOR = 0x7dd3fc;
const FAILED_COLOR = 0xf87171;
const COLONY_RING = 0xf4f4f5;
const DUST_COUNT = 260;

const BODY_COLORS: Readonly<Record<string, number>> = {
  Earth: 0x4f8cff,
  Moon: 0xc8c8cc,
  Mars: 0xe0714a,
  Jupiter: 0xd8b48a,
  Europa: 0xe9dcc4,
  Ganymede: 0xa69b8c,
  Callisto: 0x7c7266,
};

const LABEL_STYLE = new TextStyle({ fontFamily: "Geist Variable, system-ui, sans-serif", fontSize: 11, fill: 0xd4d4d8 });

function bodyRadius(body: Body): number {
  if (body.kind === "Star") return 11;
  if (body.kind === "Moon") return 2.6;
  return body.radius_km > 30000 ? 7 : 4.2;
}

function dustPoint(index: number): Vec {
  const a = Math.sin(index * 12.9898) * 43758.5453;
  const b = Math.sin(index * 78.233) * 12543.123;
  return { x: a - Math.floor(a), y: b - Math.floor(b) };
}

export class OrreryScene implements CosmosScene {
  readonly root = new Container();
  readonly interactive = true;
  private readonly background = new Graphics();
  private readonly world = new Container();
  private readonly orbits = new Graphics();
  private readonly launches = new Graphics();
  private readonly bodiesLayer = new Graphics();
  private readonly badges = new Graphics();
  private readonly labels = new Container();
  private readonly swarm: ParticleContainer;
  private readonly dotTexture: Texture;
  private readonly clock = new OrbitClock();
  private readonly labelByBody = new Map<number, Text>();
  private view: ViewTransform = { x: 0, y: 0, zoom: 1 };
  private width = 1;
  private height = 1;
  private bodiesKey: Body[] | null = null;
  private scalePx = 100;

  constructor(renderer: Renderer) {
    const dot = new Graphics().circle(4, 4, 4).fill(0xffffff);
    this.dotTexture = renderer.generateTexture(dot);
    dot.destroy();
    this.swarm = new ParticleContainer({ dynamicProperties: { position: true, color: false, vertex: false, rotation: false, uvs: false } });
    this.world.addChild(this.orbits, this.swarm, this.launches, this.bodiesLayer, this.badges, this.labels);
    this.root.addChild(this.background, this.world);
  }

  resize(width: number, height: number): void {
    const first = this.width === 1 && this.height === 1;
    this.width = width;
    this.height = height;
    if (first) this.resetView();
    this.drawBackground();
    this.bodiesKey = null;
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

  private drawBackground(): void {
    this.background.clear().rect(0, 0, this.width, this.height).fill(BACKGROUND);
    for (let index = 0; index < DUST_COUNT; index += 1) {
      const point = dustPoint(index);
      this.background.circle(point.x * this.width, point.y * this.height, index % 7 === 0 ? 1.1 : 0.6).fill({ color: 0xffffff, alpha: 0.18 + (index % 5) * 0.05 });
    }
  }

  private layout(bodies: Body[]): void {
    this.bodiesKey = bodies;
    this.scalePx = fitScalePx(bodies, this.width, this.height);
    this.orbits.clear();
    const sunIds = new Set(bodies.filter((body) => body.kind === "Star").map((body) => body.id));
    for (const body of bodies) {
      if (body.parent === null || !sunIds.has(body.parent) || body.kind === "Swarm") continue;
      const radius = orbitRadiusPx(body.orbit_micro_au, this.scalePx);
      if (body.kind === "Belt") {
        for (let index = 0; index < 360; index += 1) {
          const angle = (index / 360) * Math.PI * 2;
          const wobble = Math.sin(index * 7.3) * 5;
          this.orbits.circle(Math.cos(angle) * (radius + wobble), Math.sin(angle) * (radius + wobble), 0.9).fill({ color: ORBIT_COLOR, alpha: 0.45 });
        }
      } else {
        this.orbits.circle(0, 0, radius).stroke({ width: 1, color: ORBIT_COLOR, alpha: 0.22 });
      }
    }
    for (const label of this.labelByBody.values()) label.destroy();
    this.labelByBody.clear();
    for (const body of bodies) {
      if (body.kind === "Swarm" || body.kind === "Belt") continue;
      const label = new Text({ text: body.name, style: LABEL_STYLE, resolution: 2 });
      label.anchor.set(0, 0.5);
      this.labels.addChild(label);
      this.labelByBody.set(body.id, label);
    }
  }

  update(input: SceneInput, _now: number, dtMs: number): boolean {
    const bodies = input.cosmos.bodies?.bodies ?? null;
    const view = input.cosmos.view;
    const system = view?.system ?? null;
    this.world.position.set(this.view.x, this.view.y);
    this.world.scale.set(this.view.zoom);
    if (!bodies || bodies.length === 0) return false;
    if (this.bodiesKey !== bodies) this.layout(bodies);
    const eons = view?.phase === "Eons";
    const simTurn = view?.turn ?? 0;
    const turnYears = view && view.turn_years > 0 ? view.turn_years : 1;
    const turn = this.clock.advance(simTurn, input.cosmos.eonsSpeed, eons && input.playing && !input.reducedMotion, dtMs);
    const positions = bodyPositions(bodies, turn, Math.min(turnYears, 1), this.scalePx);
    this.drawBodies(bodies, positions, system);
    this.drawLaunches(system, positions, simTurn);
    this.drawSwarm(bodies, system, turn);
    return eons && input.playing && !input.reducedMotion;
  }

  private drawBodies(bodies: readonly Body[], positions: Map<number, Vec>, system: SystemView | null): void {
    this.bodiesLayer.clear();
    this.badges.clear();
    const sites = new Map<number, SystemSite>((system?.sites ?? []).map((site) => [site.body, site]));
    for (const body of bodies) {
      if (body.kind === "Belt" || body.kind === "Swarm") continue;
      const point = positions.get(body.id);
      if (!point) continue;
      const radius = bodyRadius(body);
      if (body.kind === "Star") {
        this.bodiesLayer.circle(point.x, point.y, radius * 2.4).fill({ color: SUN_COLOR, alpha: 0.12 });
        this.bodiesLayer.circle(point.x, point.y, radius * 1.5).fill({ color: SUN_COLOR, alpha: 0.22 });
      }
      this.bodiesLayer.circle(point.x, point.y, radius).fill(body.kind === "Star" ? SUN_COLOR : (BODY_COLORS[body.name] ?? 0xb4b4bb));
      const site = sites.get(body.id);
      const label = this.labelByBody.get(body.id);
      if (site && site.status !== "Empty") {
        const ring = radius + 3.5;
        if (site.status === "Lost") {
          this.badges.moveTo(point.x - ring, point.y - ring).lineTo(point.x + ring, point.y + ring).moveTo(point.x + ring, point.y - ring).lineTo(point.x - ring, point.y + ring).stroke({ width: 1.4, color: FAILED_COLOR, alpha: 0.9 });
        } else {
          this.badges.circle(point.x, point.y, ring).stroke({ width: site.status === "Colony" ? 1.6 : 1, color: COLONY_RING, alpha: site.status === "Colony" ? 0.9 : 0.5 });
        }
      }
      if (label) {
        label.position.set(point.x + radius + 6, point.y);
        label.scale.set(1 / this.view.zoom);
        label.text = site && site.population > 0 ? `${body.name} · ${formatPopulation(site.population)}` : site?.status === "Lost" ? `${body.name} · lost` : body.name;
        label.visible = body.kind !== "Moon" || this.view.zoom >= 1.6 || (site !== undefined && site.status !== "Empty");
      }
    }
  }

  private drawLaunches(system: SystemView | null, positions: Map<number, Vec>, simTurn: number): void {
    this.launches.clear();
    if (!system) return;
    for (const launch of system.launches) {
      const from = positions.get(launch.from);
      const to = positions.get(launch.to);
      if (!from || !to) continue;
      const progress = launchProgress(launch, simTurn);
      const failed = launch.status === "Failed";
      if (launch.status === "Landed" || (!failed && progress >= 1)) continue;
      const color = failed ? FAILED_COLOR : LAUNCH_COLOR;
      const steps = 24;
      const shown = failed ? Math.max(0.15, progress) : 1;
      this.launches.moveTo(from.x, from.y);
      for (let step = 1; step <= steps; step += 1) {
        const point = arcPoint(from, to, (step / steps) * shown);
        this.launches.lineTo(point.x, point.y);
      }
      this.launches.stroke({ width: 1 / this.view.zoom + 0.4, color, alpha: failed ? 0.6 : 0.35 });
      const head = arcPoint(from, to, failed ? shown : progress);
      this.launches.circle(head.x, head.y, failed ? 2.4 : 2.8).fill({ color, alpha: 0.95 });
    }
  }

  private drawSwarm(bodies: readonly Body[], system: SystemView | null, turn: number): void {
    const swarmBody = bodies.find((body) => body.kind === "Swarm");
    const count = swarmBody ? swarmCount(system?.swarm_share_milli ?? 0) : 0;
    const particles = this.swarm.particleChildren;
    while (particles.length < count) this.swarm.addParticle(new Particle({ texture: this.dotTexture, tint: SWARM_COLOR, alpha: 0.7, scaleX: 0.3, scaleY: 0.3, anchorX: 0.5, anchorY: 0.5 }));
    if (particles.length > count) this.swarm.removeParticles(count, particles.length);
    if (!swarmBody || count === 0) return;
    const radius = orbitRadiusPx(swarmBody.orbit_micro_au, this.scalePx);
    const spin = turn * 0.35;
    for (let index = 0; index < count; index += 1) {
      const particle = particles[index] as Particle;
      const point = swarmPoint(index, count, radius, radius * 0.18, spin * (0.6 + (index % 5) * 0.1));
      particle.x = point.x;
      particle.y = point.y;
    }
    this.swarm.update();
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.dotTexture.destroy(true);
  }
}

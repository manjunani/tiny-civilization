import { Container, Graphics } from "pixi.js";
import { TILE_PX } from "../../map/palette";
import type { Settlement, TerrainView } from "../../sim/types";
import type { Camera } from "../../store";
import type { PlanetLink, PlanetView } from "../contract";
import type { CosmosScene, SceneInput } from "./types";

const GRID_STEP_DEG = 30;
const GRID_COLOR = 0xe4e4e7;
const ARC_COLOR = 0x7dd3fc;
const RELAY_COLOR = 0xf5b83d;
const LIGHT_COLOR = 0xffd27a;
const WARM_COLOR = 0xff6a3d;
const MAX_WARM_ALPHA = 0.22;

export function warmingAlpha(warmingMilliC: number): number {
  return Math.max(0, Math.min(MAX_WARM_ALPHA, (warmingMilliC / 1000) * 0.06));
}

export function lightLevel(useMillidex: number): number {
  return Math.max(0, Math.min(1, (useMillidex - 9000) / 4000));
}

function screenX(worldX: number, camera: Camera): number {
  return worldX * camera.zoom + camera.x;
}

function screenY(worldY: number, camera: Camera): number {
  return worldY * camera.zoom + camera.y;
}

function nearCopy(x: number, reference: number, period: number): number {
  if (!(period > 0)) return x;
  return x - Math.round((x - reference) / period) * period;
}

export function copiesAcross(x: number, period: number, width: number): number[] {
  if (!(period > 0)) return x >= 0 && x <= width ? [x] : [];
  const result: number[] = [];
  for (let at = ((x % period) + period) % period; at <= width; at += period) result.push(at);
  return result;
}

export class PlanetLayer implements CosmosScene {
  readonly root = new Container();
  readonly interactive = false;
  private readonly tint = new Graphics();
  private readonly grid = new Graphics();
  private readonly arcs = new Graphics();
  private readonly lights = new Graphics();
  private width = 1;
  private height = 1;
  private signature = "";

  constructor() {
    this.root.addChild(this.tint, this.grid, this.arcs, this.lights);
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.signature = "";
  }

  update(input: SceneInput): boolean {
    const planet = input.cosmos.view?.planet ?? null;
    const settlements = input.frame?.settlements ?? [];
    const camera = input.camera;
    const signature = `${camera.x.toFixed(1)}|${camera.y.toFixed(1)}|${camera.zoom.toFixed(4)}|${this.width}x${this.height}|${input.frame?.tick ?? -1}|${planet ? planet.warming_milli_c : -1}|${planet?.links.length ?? 0}`;
    if (signature === this.signature) return false;
    this.signature = signature;
    this.drawTint(planet);
    this.drawGrid(input.terrain, camera);
    this.drawArcs(planet?.links ?? [], settlements, input.terrain, camera);
    this.drawLights(settlements, input.terrain, camera);
    return false;
  }

  private period(terrain: TerrainView | null, camera: Camera): number {
    return terrain && terrain.map === "Earth" ? terrain.width * TILE_PX * camera.zoom : 0;
  }

  private drawTint(planet: PlanetView | null): void {
    this.tint.clear();
    const alpha = planet ? warmingAlpha(planet.warming_milli_c) : 0;
    if (alpha > 0) this.tint.rect(0, 0, this.width, this.height).fill({ color: WARM_COLOR, alpha });
  }

  private drawGrid(terrain: TerrainView | null, camera: Camera): void {
    this.grid.clear();
    if (!terrain || terrain.map !== "Earth" || !(terrain.deg_per_tile > 0)) return;
    const deg = terrain.deg_per_tile;
    for (let lat = -90 + GRID_STEP_DEG; lat < 90; lat += GRID_STEP_DEG) {
      const y = screenY(((terrain.lat_top - lat) / deg) * TILE_PX, camera);
      if (y < 0 || y > this.height) continue;
      this.grid.moveTo(0, y).lineTo(this.width, y).stroke({ width: lat === 0 ? 1.4 : 1, color: GRID_COLOR, alpha: lat === 0 ? 0.28 : 0.14 });
    }
    const period = this.period(terrain, camera);
    const top = Math.max(0, screenY(0, camera));
    const bottom = Math.min(this.height, screenY(terrain.height * TILE_PX, camera));
    for (let lon = -180; lon < 180; lon += GRID_STEP_DEG) {
      const base = screenX(((lon - terrain.lon0) / deg) * TILE_PX, camera);
      for (const x of copiesAcross(base, period, this.width)) {
        this.grid.moveTo(x, top).lineTo(x, bottom).stroke({ width: lon === 0 ? 1.4 : 1, color: GRID_COLOR, alpha: lon === 0 ? 0.24 : 0.12 });
      }
    }
  }

  private pointOf(settlement: Pick<Settlement, "x" | "y">, camera: Camera, period: number): { x: number; y: number } {
    const x = screenX((settlement.x + 0.5) * TILE_PX, camera);
    return { x: nearCopy(x, this.width / 2, period), y: screenY((settlement.y + 0.5) * TILE_PX, camera) };
  }

  private drawArcs(links: readonly PlanetLink[], settlements: readonly Settlement[], terrain: TerrainView | null, camera: Camera): void {
    this.arcs.clear();
    if (links.length === 0) return;
    const byId = new Map(settlements.map((settlement) => [settlement.id, settlement]));
    const period = this.period(terrain, camera);
    for (const link of links) {
      const a = byId.get(link.a);
      const b = byId.get(link.b);
      if (!a || !b) continue;
      const from = this.pointOf(a, camera, period);
      const rawTo = this.pointOf(b, camera, period);
      const to = { x: nearCopy(rawTo.x, from.x, period), y: rawTo.y };
      const lift = Math.min(160, Math.hypot(to.x - from.x, to.y - from.y) * 0.3);
      const color = link.kind === "Relay" ? RELAY_COLOR : ARC_COLOR;
      this.arcs
        .moveTo(from.x, from.y)
        .quadraticCurveTo((from.x + to.x) / 2, (from.y + to.y) / 2 - lift, to.x, to.y)
        .stroke({ width: link.kind === "Grid" ? 1.2 : 1.8, color, alpha: 0.75, cap: "round" });
    }
  }

  private drawLights(settlements: readonly Settlement[], terrain: TerrainView | null, camera: Camera): void {
    this.lights.clear();
    const period = this.period(terrain, camera);
    const scale = Math.max(0.6, Math.min(2.2, camera.zoom));
    for (const settlement of settlements) {
      const level = lightLevel(settlement.energy?.use ?? 0);
      if (level <= 0) continue;
      const point = this.pointOf(settlement, camera, period);
      if (point.x < -40 || point.x > this.width + 40 || point.y < -40 || point.y > this.height + 40) continue;
      const radius = (5 + 12 * level) * scale;
      this.lights.circle(point.x, point.y, radius * 1.8).fill({ color: LIGHT_COLOR, alpha: 0.08 + 0.1 * level });
      this.lights.circle(point.x, point.y, radius).fill({ color: LIGHT_COLOR, alpha: 0.18 + 0.32 * level });
      this.lights.circle(point.x, point.y, Math.max(1.5, radius * 0.25)).fill({ color: 0xffffff, alpha: 0.8 });
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}

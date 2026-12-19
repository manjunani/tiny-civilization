import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DynamicDrawUsage,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshLambertMaterial,
  Points,
  PointsMaterial,
  RGBAFormat,
  SRGBColorSpace,
  SphereGeometry,
  type Material,
} from "three";
import type { PlanetLink, PlanetView } from "../../cosmos/contract";
import { DEEP_OCEAN, SNOW_COLOR } from "../../map/palette";
import type { Settlement, TerrainView } from "../../sim/types";
import {
  arcPoints,
  GLOBE_DIAMETER_M,
  GLOBE_LIFT_M,
  globeTexelTile,
  latLonToGlobe,
  lightLevel,
  sphereTexelLatLon,
  texelSourceOf,
  tileLatLon,
  type TexelSource,
} from "../tierGeometry";
import type { TerrainField } from "./terrainField";

const TEXTURE_W = 512;
const TEXTURE_H = 256;
const ARC_SEGMENTS = 16;
const MAX_LINKS = 96;
const MAX_LIGHTS = 256;
const SPIN_RAD_PER_S = 0.06;
const TEXTURE_REFRESH_MS = 2000;
const POLAR_LATITUDE = 66;
const RELAY_COLOR = [0.96, 0.72, 0.24] as const;
const LINK_COLOR = [0.49, 0.83, 0.99] as const;
const LIGHT_COLOR = [1, 0.82, 0.48] as const;

function rgba(color: number, out: Uint8Array, at: number): void {
  out[at] = (color >> 16) & 0xff;
  out[at + 1] = (color >> 8) & 0xff;
  out[at + 2] = color & 0xff;
  out[at + 3] = 255;
}

export class GlobeView {
  readonly group = new Group();
  private readonly spin = new Group();
  private readonly radius = GLOBE_DIAMETER_M / 2;
  private readonly pixels = new Uint8Array(TEXTURE_W * TEXTURE_H * 4);
  private readonly texture: DataTexture;
  private readonly sphere: Mesh<SphereGeometry, MeshLambertMaterial>;
  private readonly arcs: LineSegments<BufferGeometry, LineBasicMaterial>;
  private readonly arcPositions = new Float32Array(MAX_LINKS * ARC_SEGMENTS * 2 * 3);
  private readonly arcColors = new Float32Array(MAX_LINKS * ARC_SEGMENTS * 2 * 3);
  private readonly lights: Points<BufferGeometry, PointsMaterial>;
  private readonly lightPositions = new Float32Array(MAX_LIGHTS * 3);
  private readonly lightColors = new Float32Array(MAX_LIGHTS * 3);
  private readonly texels: TexelSource;
  private textureStale = true;
  private lastTextureAt = Number.NEGATIVE_INFINITY;
  private settlementsKey: readonly Settlement[] | null = null;
  private linksKey: readonly PlanetLink[] | null = null;

  constructor(
    private readonly field: TerrainField,
    private readonly terrain: TerrainView,
  ) {
    this.texels = texelSourceOf(terrain);
    this.texture = new DataTexture(this.pixels, TEXTURE_W, TEXTURE_H, RGBAFormat);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.flipY = false;
    this.sphere = new Mesh(new SphereGeometry(this.radius, 48, 32), new MeshLambertMaterial({ map: this.texture }));
    this.sphere.name = "globe";
    const arcGeometry = new BufferGeometry();
    arcGeometry.setAttribute("position", new BufferAttribute(this.arcPositions, 3).setUsage(DynamicDrawUsage));
    arcGeometry.setAttribute("color", new BufferAttribute(this.arcColors, 3).setUsage(DynamicDrawUsage));
    arcGeometry.setDrawRange(0, 0);
    this.arcs = new LineSegments(arcGeometry, new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 }));
    this.arcs.frustumCulled = false;
    const lightGeometry = new BufferGeometry();
    lightGeometry.setAttribute("position", new BufferAttribute(this.lightPositions, 3).setUsage(DynamicDrawUsage));
    lightGeometry.setAttribute("color", new BufferAttribute(this.lightColors, 3).setUsage(DynamicDrawUsage));
    lightGeometry.setDrawRange(0, 0);
    this.lights = new Points(
      lightGeometry,
      new PointsMaterial({ size: 0.006, sizeAttenuation: true, vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false }),
    );
    this.lights.frustumCulled = false;
    this.spin.add(this.sphere, this.arcs, this.lights);
    this.spin.rotation.x = 0.41;
    this.group.add(this.spin);
    this.group.position.y = GLOBE_LIFT_M + this.radius;
    this.group.name = "tier-globe";
    this.group.visible = false;
  }

  markTerrainStale(): void {
    this.textureStale = true;
  }

  private paintTexture(): void {
    for (let v = 0; v < TEXTURE_H; v += 1) {
      for (let u = 0; u < TEXTURE_W; u += 1) {
        const at = (v * TEXTURE_W + u) * 4;
        const { lat, lon } = sphereTexelLatLon((u + 0.5) / TEXTURE_W, (v + 0.5) / TEXTURE_H);
        const tile = globeTexelTile(this.texels, lat, lon);
        if (tile) rgba(this.field.colorAt(tile.y * this.field.width + tile.x), this.pixels, at);
        else rgba(Math.abs(lat) > POLAR_LATITUDE ? SNOW_COLOR : DEEP_OCEAN, this.pixels, at);
      }
    }
    this.texture.needsUpdate = true;
  }

  private point(x: number, y: number, lift = 1): { x: number; y: number; z: number } {
    const { lat, lon } = tileLatLon(this.terrain, x, y);
    return latLonToGlobe(lat, lon, this.radius * lift);
  }

  private layoutArcs(links: readonly PlanetLink[], settlements: readonly Settlement[]): void {
    const byId = new Map(settlements.map((settlement) => [settlement.id, settlement]));
    let vertex = 0;
    for (const link of links.slice(0, MAX_LINKS)) {
      const a = byId.get(link.a);
      const b = byId.get(link.b);
      if (!a || !b) continue;
      const points = arcPoints(this.point(a.x, a.y, 1.004), this.point(b.x, b.y, 1.004), this.radius * 1.004, ARC_SEGMENTS);
      const color = link.kind === "Relay" ? RELAY_COLOR : LINK_COLOR;
      for (let step = 0; step < ARC_SEGMENTS; step += 1) {
        const from = points[step];
        const to = points[step + 1];
        if (!from || !to) continue;
        this.arcPositions.set([from.x, from.y, from.z, to.x, to.y, to.z], vertex * 3);
        this.arcColors.set([...color, ...color], vertex * 3);
        vertex += 2;
      }
    }
    this.arcs.geometry.setDrawRange(0, vertex);
    (this.arcs.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
    (this.arcs.geometry.getAttribute("color") as BufferAttribute).needsUpdate = true;
  }

  private layoutLights(settlements: readonly Settlement[]): void {
    let count = 0;
    for (const settlement of settlements) {
      if (count >= MAX_LIGHTS) break;
      const level = lightLevel(settlement.energy?.use ?? 0);
      const glow = Math.max(0.25, level);
      const point = this.point(settlement.x, settlement.y, 1.006);
      this.lightPositions.set([point.x, point.y, point.z], count * 3);
      this.lightColors.set([LIGHT_COLOR[0] * glow, LIGHT_COLOR[1] * glow, LIGHT_COLOR[2] * glow], count * 3);
      count += 1;
    }
    this.lights.geometry.setDrawRange(0, count);
    (this.lights.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
    (this.lights.geometry.getAttribute("color") as BufferAttribute).needsUpdate = true;
  }

  update(settlements: readonly Settlement[], planet: PlanetView | null, dtMs: number, now: number, reducedMotion = false): void {
    if (!this.group.visible) return;
    if (this.textureStale && now - this.lastTextureAt >= TEXTURE_REFRESH_MS) {
      this.textureStale = false;
      this.lastTextureAt = now;
      this.paintTexture();
    }
    const links = planet?.links ?? [];
    if (settlements !== this.settlementsKey || links !== this.linksKey) {
      this.settlementsKey = settlements;
      this.linksKey = links;
      this.layoutArcs(links, settlements);
      this.layoutLights(settlements);
    }
    if (!reducedMotion) this.spin.rotation.y += (SPIN_RAD_PER_S * Math.max(0, Math.min(dtMs, 100))) / 1000;
  }

  get linkCount(): number {
    return this.arcs.geometry.drawRange.count / (ARC_SEGMENTS * 2);
  }

  get lightCount(): number {
    return this.lights.geometry.drawRange.count;
  }

  materials(): Material[] {
    return [this.sphere.material, this.arcs.material, this.lights.material];
  }

  dispose(): void {
    this.sphere.geometry.dispose();
    this.sphere.material.dispose();
    this.texture.dispose();
    this.arcs.geometry.dispose();
    this.arcs.material.dispose();
    this.lights.geometry.dispose();
    this.lights.material.dispose();
  }
}

import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
  type Material,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { tileToLocal } from "../layout";
import type { PanelTone } from "../panels/models";
import type { TerrainField } from "./terrainField";

export const FLAG_CAPACITY = 12;
export const FLAG_LIFETIME_MS = 60_000;
export const FLAG_RISE_MS = 150;
const FLAG_HEIGHT_M = 0.022;
const TONE_COLORS: Readonly<Record<PanelTone, number>> = { gold: 0xf5b83d, bad: 0xef4444, neutral: 0xe4e4e7 };

interface Flag {
  id: number;
  x: number;
  y: number;
  tone: PanelTone;
  bornAt: number;
}

function flagGeometry(): BufferGeometry {
  const pole = new CylinderGeometry(0.03, 0.03, 1, 6).translate(0, 0.5, 0).toNonIndexed();
  const cloth = new BufferGeometry();
  cloth.setAttribute("position", new BufferAttribute(new Float32Array([0.03, 1, 0, 0.03, 0.62, 0, 0.5, 0.81, 0, 0.03, 0.62, 0, 0.03, 1, 0, 0.5, 0.81, 0]), 3));
  cloth.computeVertexNormals();
  const poleShade = new Float32Array(pole.getAttribute("position").count * 3).fill(0.55);
  const clothShade = new Float32Array(cloth.getAttribute("position").count * 3).fill(1);
  pole.setAttribute("color", new BufferAttribute(poleShade, 3));
  cloth.setAttribute("color", new BufferAttribute(clothShade, 3));
  pole.deleteAttribute("uv");
  const merged = mergeGeometries([pole, cloth]);
  pole.dispose();
  cloth.dispose();
  if (!merged) throw new Error("Could not build the flag model");
  return merged;
}

export function flagRise(ageMs: number, lifetimeMs: number = FLAG_LIFETIME_MS): number {
  if (!(ageMs >= 0) || ageMs >= lifetimeMs) return 0;
  const rise = Math.min(1, ageMs / FLAG_RISE_MS);
  const fall = Math.min(1, (lifetimeMs - ageMs) / FLAG_RISE_MS);
  return Math.min(rise, fall);
}

export class FlagLayer {
  readonly mesh: InstancedMesh<BufferGeometry, MeshLambertMaterial>;
  private flags: Flag[] = [];
  private readonly seen = new Set<number>();
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3();
  private readonly color = new Color();

  constructor(private readonly field: TerrainField) {
    this.mesh = new InstancedMesh(flagGeometry(), new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), FLAG_CAPACITY);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.name = "event-flags";
  }

  raise(id: number, x: number, y: number, tone: PanelTone, now: number): boolean {
    if (this.seen.has(id)) return false;
    this.seen.add(id);
    if (this.seen.size > 512) {
      const oldest = this.seen.values().next().value;
      if (oldest !== undefined) this.seen.delete(oldest);
    }
    this.flags.push({ id, x, y, tone, bornAt: now });
    if (this.flags.length > FLAG_CAPACITY) this.flags = this.flags.slice(-FLAG_CAPACITY);
    return true;
  }

  get count(): number {
    return this.flags.length;
  }

  update(now: number, visible: boolean): void {
    this.flags = this.flags.filter((flag) => now - flag.bornAt < FLAG_LIFETIME_MS);
    this.mesh.visible = visible && this.flags.length > 0;
    if (!this.mesh.visible) return;
    const layout = this.field.layout;
    const height = Math.max(FLAG_HEIGHT_M, layout.tile * 5);
    let count = 0;
    for (const flag of this.flags) {
      const rise = flagRise(now - flag.bornAt);
      if (rise <= 0) continue;
      const local = tileToLocal(layout, flag.x, flag.y);
      this.position.set(local.x, this.field.surfaceAt(flag.x + 0.5, flag.y + 0.5), local.z);
      this.scale.set(height, height * rise, height);
      this.matrix.compose(this.position, this.rotation, this.scale);
      this.mesh.setMatrixAt(count, this.matrix);
      this.color.setHex(TONE_COLORS[flag.tone]);
      this.mesh.setColorAt(count, this.color);
      count += 1;
    }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  materials(): Material[] {
    return [this.mesh.material];
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}

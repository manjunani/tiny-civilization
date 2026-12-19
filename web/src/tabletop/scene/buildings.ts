import {
  BoxGeometry,
  BufferAttribute,
  ConeGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BUILDING_STYLES, GOLD, TILE_PX } from "../../map/palette";
import { BUILDING_KINDS, type Building, type BuildingKind, type Settlement } from "../../sim/types";
import { growCapacity } from "../organismPacker";
import { tileToLocal } from "../layout";
import { LOD_STYLES, type Lod } from "../lod";
import { srgbToLinear } from "./terrainMesh";
import type { TerrainField } from "./terrainField";

const MIN_FOOTPRINT_M = 0.003;
const MARKER_BASE_M = 0.004;
const MARKER_PER_PERSON_M = 0.0004;
const MARKER_MAX_M = 0.024;

function paint(geometry: BufferGeometry, color: number): BufferGeometry {
  const count = geometry.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  const r = srgbToLinear(((color >> 16) & 0xff) / 255);
  const g = srgbToLinear(((color >> 8) & 0xff) / 255);
  const b = srgbToLinear((color & 0xff) / 255);
  for (let index = 0; index < count; index += 1) colors.set([r, g, b], index * 3);
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  return geometry;
}

function houseGeometry(kind: BuildingKind): BufferGeometry {
  const style = BUILDING_STYLES[kind];
  const body = paint(new BoxGeometry(1, 0.6, 1).translate(0, 0.3, 0), style.fill);
  const roof = paint(new ConeGeometry(0.78, 0.45, 4).rotateY(Math.PI / 4).translate(0, 0.825, 0), style.roof);
  const merged = mergeGeometries([body.toNonIndexed(), roof.toNonIndexed()]);
  body.dispose();
  roof.dispose();
  if (!merged) throw new Error(`Could not build the ${kind} model`);
  return merged;
}

function hash(id: number): number {
  let h = Math.imul(id + 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class BuildingLayer {
  readonly meshes = new Map<BuildingKind, InstancedMesh<BufferGeometry, MeshLambertMaterial>>();
  markers: InstancedMesh<CylinderGeometry, MeshLambertMaterial>;
  private readonly markerGeometry = new CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0);
  private readonly material = new MeshLambertMaterial({ vertexColors: true });
  private readonly markerMaterial = new MeshLambertMaterial({ color: GOLD });
  private readonly geometries = new Map<BuildingKind, BufferGeometry>();
  private buildings: readonly Building[] = [];
  private settlements: readonly Settlement[] = [];
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3();
  private readonly up = new Vector3(0, 1, 0);
  private dirty = true;
  private lastLod: Lod | null = null;

  constructor(private readonly field: TerrainField) {
    for (const kind of BUILDING_KINDS) {
      const geometry = houseGeometry(kind);
      this.geometries.set(kind, geometry);
      this.meshes.set(kind, this.createMesh(geometry, 64, kind));
    }
    this.markers = this.createMarkers(64);
  }

  private createMarkers(capacity: number): InstancedMesh<CylinderGeometry, MeshLambertMaterial> {
    const markers = new InstancedMesh(this.markerGeometry, this.markerMaterial, capacity);
    markers.instanceMatrix.setUsage(DynamicDrawUsage);
    markers.count = 0;
    markers.frustumCulled = false;
    markers.name = "settlement-markers";
    return markers;
  }

  private createMesh(geometry: BufferGeometry, capacity: number, kind: BuildingKind): InstancedMesh<BufferGeometry, MeshLambertMaterial> {
    const mesh = new InstancedMesh(geometry, this.material, capacity);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.name = `buildings-${kind}`;
    return mesh;
  }

  setData(buildings: readonly Building[], settlements: readonly Settlement[]): InstancedMesh[] {
    this.buildings = buildings;
    this.settlements = settlements;
    this.dirty = true;
    const replaced: InstancedMesh[] = [];
    const counts = new Map<BuildingKind, number>();
    for (const building of buildings) counts.set(building.kind, (counts.get(building.kind) ?? 0) + 1);
    for (const [kind, needed] of counts) {
      const mesh = this.meshes.get(kind);
      const geometry = this.geometries.get(kind);
      if (!mesh || !geometry || needed <= mesh.instanceMatrix.count) continue;
      this.meshes.set(kind, this.createMesh(geometry, growCapacity(mesh.instanceMatrix.count, needed), kind));
      mesh.dispose();
      replaced.push(mesh);
    }
    if (settlements.length > this.markers.instanceMatrix.count) {
      const old = this.markers;
      this.markers = this.createMarkers(growCapacity(old.instanceMatrix.count, settlements.length));
      old.dispose();
      replaced.push(old);
    }
    return replaced;
  }

  update(lod: Lod, figures: boolean): void {
    const style = LOD_STYLES[lod];
    const showBuildings = style.buildings && figures;
    const showMarkers = !figures || !style.buildings;
    for (const mesh of this.meshes.values()) mesh.visible = showBuildings;
    this.markers.visible = showMarkers;
    if (!this.dirty && this.lastLod === lod) return;
    this.dirty = false;
    this.lastLod = lod;
    this.layoutBuildings(style.buildingScale);
    this.layoutMarkers();
  }

  private layoutBuildings(lodScale: number): void {
    const layout = this.field.layout;
    const cursor = new Map<BuildingKind, number>();
    for (const building of this.buildings) {
      const mesh = this.meshes.get(building.kind);
      if (!mesh) continue;
      const index = cursor.get(building.kind) ?? 0;
      if (index >= mesh.instanceMatrix.count) continue;
      const footprint = Math.max(MIN_FOOTPRINT_M, (layout.tile * BUILDING_STYLES[building.kind].size) / TILE_PX) * lodScale;
      const jitter = hash(building.id);
      const local = tileToLocal(layout, building.x + (jitter - 0.5) * 0.4, building.y + (hash(building.id + 7) - 0.5) * 0.4);
      this.position.set(local.x, this.field.surfaceAt(building.x + 0.5, building.y + 0.5), local.z);
      this.rotation.setFromAxisAngle(this.up, (Math.floor(jitter * 4) * Math.PI) / 2);
      this.scale.set(footprint, footprint, footprint);
      this.matrix.compose(this.position, this.rotation, this.scale);
      mesh.setMatrixAt(index, this.matrix);
      cursor.set(building.kind, index + 1);
    }
    for (const [kind, mesh] of this.meshes) {
      mesh.count = cursor.get(kind) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private layoutMarkers(): void {
    const layout = this.field.layout;
    let count = 0;
    for (const settlement of this.settlements) {
      if (count >= this.markers.instanceMatrix.count) break;
      const local = tileToLocal(layout, settlement.x, settlement.y);
      const height = Math.min(MARKER_MAX_M, MARKER_BASE_M + settlement.population * MARKER_PER_PERSON_M);
      const radius = Math.max(0.004, layout.tile * 1.4);
      this.position.set(local.x, this.field.surfaceAt(settlement.x + 0.5, settlement.y + 0.5), local.z);
      this.rotation.identity();
      this.scale.set(radius, height, radius);
      this.matrix.compose(this.position, this.rotation, this.scale);
      this.markers.setMatrixAt(count, this.matrix);
      count += 1;
    }
    this.markers.count = count;
    this.markers.instanceMatrix.needsUpdate = true;
  }

  objects(): InstancedMesh[] {
    return [...this.meshes.values(), this.markers];
  }

  materials(): Material[] {
    return [this.material, this.markerMaterial];
  }

  dispose(): void {
    for (const mesh of this.meshes.values()) mesh.dispose();
    for (const geometry of this.geometries.values()) geometry.dispose();
    this.markers.dispose();
    this.markerGeometry.dispose();
    this.material.dispose();
    this.markerMaterial.dispose();
  }
}

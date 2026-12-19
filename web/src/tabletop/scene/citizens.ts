import {
  CanvasTexture,
  CapsuleGeometry,
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  RingGeometry,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Material,
} from "three";
import { AGENT_RING, FALLBACK_CITIZEN_COLOR, OCCUPATION_COLORS, SELECTION_RING } from "../../map/palette";
import type { CitizenSummary } from "../../sim/types";
import { growCapacity } from "../organismPacker";
import { FrameClock } from "../frameClock";
import { continuousToLocal } from "../layout";
import { LOD_STYLES, type Lod } from "../lod";
import type { TerrainField } from "./terrainField";

export const CITIZEN_CAPACITY = 256;
const SNAP_TILES = 3;
const WALK_FRAME_MS = 160;
const WALK_TILT = 0.2;
const MOVING_EPSILON = 0.02;
const TAG_WIDTH_M = 0.03;

interface Track {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

function bodyGeometry(): CapsuleGeometry {
  const geometry = new CapsuleGeometry(0.2, 0.6, 2, 6);
  geometry.translate(0, 0.5, 0);
  return geometry;
}

export class CitizenLayer {
  mesh: InstancedMesh<CapsuleGeometry, MeshLambertMaterial>;
  readonly ring: Mesh<RingGeometry, MeshBasicMaterial>;
  readonly tag: Sprite;
  private readonly tagCanvas: HTMLCanvasElement | null;
  private readonly tagTexture: CanvasTexture | null;
  private tagText = "";
  private readonly tracks = new Map<number, Track>();
  private citizens: readonly CitizenSummary[] = [];
  private readonly clock = new FrameClock();
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3();
  private readonly tilt = new Vector3(0, 0, 1);
  private readonly color = new Color();
  private readonly geometry = bodyGeometry();
  private readonly material = new MeshLambertMaterial();

  constructor(private readonly field: TerrainField) {
    this.mesh = this.createMesh(CITIZEN_CAPACITY);
    const ringGeometry = new RingGeometry(0.75, 1, 20);
    ringGeometry.rotateX(-Math.PI / 2);
    this.ring = new Mesh(ringGeometry, new MeshBasicMaterial({ color: SELECTION_RING, transparent: true, opacity: 0.9, depthWrite: false }));
    this.ring.visible = false;
    this.ring.renderOrder = 2;
    this.tagCanvas = typeof document === "undefined" ? null : document.createElement("canvas");
    if (this.tagCanvas) {
      this.tagCanvas.width = 256;
      this.tagCanvas.height = 64;
    }
    this.tagTexture = this.tagCanvas ? new CanvasTexture(this.tagCanvas) : null;
    if (this.tagTexture) this.tagTexture.colorSpace = SRGBColorSpace;
    this.tag = new Sprite(new SpriteMaterial({ map: this.tagTexture, transparent: true, depthWrite: false }));
    this.tag.scale.set(TAG_WIDTH_M, TAG_WIDTH_M / 4, 1);
    this.tag.visible = false;
    this.tag.renderOrder = 3;
  }

  private createMesh(capacity: number): InstancedMesh<CapsuleGeometry, MeshLambertMaterial> {
    const mesh = new InstancedMesh(this.geometry, this.material, capacity);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.name = "citizens";
    return mesh;
  }

  ensureCapacity(needed: number): InstancedMesh | null {
    if (needed <= this.mesh.instanceMatrix.count) return null;
    const old = this.mesh;
    this.mesh = this.createMesh(growCapacity(old.instanceMatrix.count, needed));
    old.dispose();
    return old;
  }

  setCitizens(citizens: readonly CitizenSummary[], now: number): InstancedMesh | null {
    const blend = this.clock.blend(now);
    this.clock.arrived(now);
    const seen = new Set<number>();
    for (const citizen of citizens) {
      seen.add(citizen.id);
      const track = this.tracks.get(citizen.id);
      if (!track) {
        this.tracks.set(citizen.id, { fromX: citizen.x, fromY: citizen.y, toX: citizen.x, toY: citizen.y });
        continue;
      }
      const currentX = track.fromX + (track.toX - track.fromX) * blend;
      const currentY = track.fromY + (track.toY - track.fromY) * blend;
      const jump = Math.abs(citizen.x - currentX) > SNAP_TILES || Math.abs(citizen.y - currentY) > SNAP_TILES;
      track.fromX = jump ? citizen.x : currentX;
      track.fromY = jump ? citizen.y : currentY;
      track.toX = citizen.x;
      track.toY = citizen.y;
    }
    for (const id of this.tracks.keys()) if (!seen.has(id)) this.tracks.delete(id);
    this.citizens = citizens;
    const replaced = this.ensureCapacity(citizens.length);
    this.citizens.forEach((citizen, index) => {
      const base = OCCUPATION_COLORS[citizen.occupation] ?? FALLBACK_CITIZEN_COLOR;
      this.color.setHex(citizen.agent ? AGENT_RING : base);
      this.mesh.setColorAt(index, this.color);
    });
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    return replaced;
  }

  positionOf(id: number, now: number): { x: number; y: number } | null {
    const track = this.tracks.get(id);
    if (!track) return null;
    const blend = this.clock.blend(now);
    return { x: track.fromX + (track.toX - track.fromX) * blend, y: track.fromY + (track.toY - track.fromY) * blend };
  }

  update(now: number, lod: Lod, visible: boolean, selectedId: number | null, selectedName: string | null): void {
    const style = LOD_STYLES[lod];
    const layout = this.field.layout;
    this.mesh.visible = visible;
    if (!visible) {
      this.ring.visible = false;
      this.tag.visible = false;
      return;
    }
    const blend = this.clock.blend(now);
    const walkPhase = Math.floor(now / WALK_FRAME_MS) % 2 === 0 ? 1 : -1;
    let count = 0;
    for (const citizen of this.citizens) {
      const track = this.tracks.get(citizen.id);
      if (!track) continue;
      const x = track.fromX + (track.toX - track.fromX) * blend;
      const y = track.fromY + (track.toY - track.fromY) * blend;
      const moving = blend < 1 && Math.hypot(track.toX - track.fromX, track.toY - track.fromY) > MOVING_EPSILON;
      const local = continuousToLocal(layout, x + 0.5, y + 0.5);
      const height = this.field.surfaceAt(x + 0.5, y + 0.5);
      const figure = style.figureHeight * (citizen.occupation === "Child" ? 0.7 : 1);
      this.position.set(local.x, height, local.z);
      if (style.walk && moving) this.rotation.setFromAxisAngle(this.tilt, WALK_TILT * walkPhase);
      else this.rotation.identity();
      this.scale.setScalar(figure);
      this.matrix.compose(this.position, this.rotation, this.scale);
      this.mesh.setMatrixAt(count, this.matrix);
      count += 1;
    }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.updateSelection(now, style.figureHeight, style.nameTags, selectedId, selectedName);
  }

  private updateSelection(now: number, figureHeight: number, nameTags: boolean, selectedId: number | null, selectedName: string | null): void {
    const position = selectedId === null ? null : this.positionOf(selectedId, now);
    if (!position) {
      this.ring.visible = false;
      this.tag.visible = false;
      return;
    }
    const local = continuousToLocal(this.field.layout, position.x + 0.5, position.y + 0.5);
    const height = this.field.surfaceAt(position.x + 0.5, position.y + 0.5);
    this.ring.visible = true;
    this.ring.position.set(local.x, height + 0.0003, local.z);
    this.ring.scale.setScalar(figureHeight * 0.7);
    const showTag = nameTags && selectedName !== null && this.tagTexture !== null;
    this.tag.visible = showTag;
    if (!showTag) return;
    this.drawTag(selectedName);
    this.tag.position.set(local.x, height + figureHeight * 1.6, local.z);
  }

  private drawTag(text: string): void {
    if (text === this.tagText || !this.tagCanvas || !this.tagTexture) return;
    this.tagText = text;
    const ctx = this.tagCanvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, this.tagCanvas.width, this.tagCanvas.height);
    ctx.fillStyle = "rgba(17, 19, 24, 0.82)";
    ctx.beginPath();
    ctx.roundRect(8, 8, this.tagCanvas.width - 16, this.tagCanvas.height - 16, 14);
    ctx.fill();
    ctx.fillStyle = "#f4f4f5";
    ctx.font = '600 30px "Geist Variable", "Geist", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, this.tagCanvas.width / 2, this.tagCanvas.height / 2 + 1, this.tagCanvas.width - 32);
    this.tagTexture.needsUpdate = true;
  }

  materials(): Material[] {
    return [this.material, this.ring.material];
  }

  dispose(): void {
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.ring.geometry.dispose();
    this.ring.material.dispose();
    this.tagTexture?.dispose();
    this.tag.material.dispose();
  }
}

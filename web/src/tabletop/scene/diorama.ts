import {
  AmbientLight,
  BoxGeometry,
  DirectionalLight,
  Group,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Plane,
  Vector3,
  type InstancedMesh,
  type Material,
  type Object3D,
} from "three";
import { originYearPhase, yearPhase } from "../../map/seasons";
import { ORIGIN_SEASON_TICKS, ORIGIN_SUB } from "../../origin/types";
import { TICKS_PER_YEAR } from "../../sim/controller";
import { eventTier, hasLocation } from "../../sim/eventTiers";
import type { CivEvent, Frame, TerrainView } from "../../sim/types";
import { easeComfort, FlashLimiter, NEUTRAL_COMFORT, clampLift, clampTilt, type ComfortPose } from "../comfort";
import { continuousToLocal, localToTile, layoutFor, rayPlaneHit, SLAB_HEIGHT_M, type TableLayout, type TilePoint, type Vec3Like } from "../layout";
import { chooseLod, figuresVisible, type Lod } from "../lod";
import { bannerFor } from "../panels/models";
import type { TabletopSource } from "../source";
import { TIER_EASE_MS, type DioramaTier } from "../tierGeometry";
import {
  IDENTITY_TRANSFORM,
  clampTransform,
  easeFactor,
  easeTransform,
  fromWorld,
  sameTransform,
  toWorld,
  type TableRect,
  type WorldTransform,
} from "../worldTransform";
import { BuildingLayer } from "./buildings";
import { CitizenLayer } from "./citizens";
import { FlagLayer } from "./flags";
import { GalaxyView } from "./galaxy";
import { GlobeView } from "./globe";
import { OrganismLayer } from "./organisms";
import { OrreryView } from "./orrery";
import { TerrainField } from "./terrainField";
import { TerrainMesh } from "./terrainMesh";
import { TrailsLayer } from "./trailsLayer";

export type { DioramaTier } from "../tierGeometry";
export { MAX_WORLD_SCALE, MIN_WORLD_SCALE } from "../worldTransform";

export interface Diorama {
  root: Object3D;
  update(dtMs: number): void;
  pickTile(origin: Vector3, dir: Vector3): { x: number; y: number } | null;
  setLod(t: Lod): void;
  setScale(s: number): void;
  setTier(t: DioramaTier): void;
  dispose(): void;
}

const SLAB_COLOR = 0x1b1f27;
const SEASON_STEPS_PER_YEAR = 48;
const AMBIENT_INTENSITY = 1.4;
const TIER_START_SCALE = 0.9;
const FINGERTIP_RAY_LIFT_M = 0.05;

export interface PickResult {
  tile: TilePoint;
  x: number;
  y: number;
}

function isMeteorStrike(event: CivEvent): boolean {
  return event.kind === "Influence" && /meteor/i.test(event.text) && hasLocation(event);
}

export class TabletopDiorama implements Diorama {
  readonly root = new Group();
  readonly stage = new Group();
  readonly content = new Group();
  readonly tierRoot = new Group();
  readonly fixtures = new Group();
  private readonly slab: Mesh<BoxGeometry, MeshLambertMaterial>;
  private readonly ambient = new AmbientLight(0xffffff, AMBIENT_INTENSITY);
  private readonly sun = new DirectionalLight(0xfff4e0, 1.8);
  private readonly field: TerrainField;
  private readonly terrainMesh: TerrainMesh;
  private readonly citizens: CitizenLayer;
  private readonly buildings: BuildingLayer;
  private readonly organisms: OrganismLayer;
  private readonly trails: TrailsLayer;
  private readonly flags: FlagLayer;
  private readonly globe: GlobeView;
  private readonly orrery: OrreryView;
  private readonly galaxy: GalaxyView;
  private readonly flash = new FlashLimiter();
  private readonly unsubscribe: () => void;
  private readonly clipPlanes = [new Plane(), new Plane(), new Plane(), new Plane()];
  private readonly clipNormal = new Vector3();
  private readonly inverse = new Matrix4();
  private readonly localOrigin = new Vector3();
  private readonly localDirection = new Vector3();
  private readonly scratch = new Vector3();
  private readonly up = new Vector3();
  private lod: Lod = "mid";
  private nearAllowed = true;
  private current: WorldTransform = { ...IDENTITY_TRANSFORM };
  private target: WorldTransform = { ...IDENTITY_TRANSFORM };
  private comfort: ComfortPose = { ...NEUTRAL_COMFORT };
  private comfortTarget: ComfortPose = { ...NEUTRAL_COMFORT };
  private clipping = false;
  private tier: DioramaTier = "map";
  private storeTier: DioramaTier | null = null;
  private tierScale = 1;
  private lastFrame: Frame | null = null;
  private lastOriginTick = -1;
  private seasonStep = -1;
  private elapsed = 0;
  private dirtyData = true;
  private disposed = false;
  reducedMotion = false;

  static fromSource(source: TabletopSource): TabletopDiorama | null {
    const terrain = source.terrain();
    return terrain ? new TabletopDiorama(source, terrain) : null;
  }

  constructor(private readonly source: TabletopSource, terrain: TerrainView, layout: TableLayout = layoutFor(terrain.width, terrain.height, terrain.map === "Earth")) {
    this.root.name = "tabletop-root";
    this.stage.name = "tabletop-stage";
    this.field = new TerrainField(terrain, layout);
    this.slab = new Mesh(new BoxGeometry(layout.width + 0.012, SLAB_HEIGHT_M, layout.depth + 0.012), new MeshLambertMaterial({ color: SLAB_COLOR }));
    this.slab.position.y = SLAB_HEIGHT_M / 2;
    this.slab.name = "slab";
    this.content.position.y = SLAB_HEIGHT_M;
    this.content.name = "tabletop-content";
    this.tierRoot.position.y = SLAB_HEIGHT_M;
    this.tierRoot.name = "tabletop-tiers";
    this.fixtures.name = "tabletop-fixtures";
    this.terrainMesh = new TerrainMesh(this.field);
    this.citizens = new CitizenLayer(this.field);
    this.buildings = new BuildingLayer(this.field);
    this.organisms = new OrganismLayer(this.field);
    this.trails = new TrailsLayer(this.field);
    this.flags = new FlagLayer(this.field);
    this.globe = new GlobeView(this.field, terrain);
    this.orrery = new OrreryView();
    this.galaxy = new GalaxyView();
    this.content.add(this.terrainMesh.mesh, this.terrainMesh.water, this.citizens.mesh, this.citizens.ring, this.citizens.tag);
    this.content.add(...this.buildings.objects());
    this.content.add(this.organisms.density, this.organisms.dots, this.organisms.bonds, this.trails.lines, this.flags.mesh);
    this.tierRoot.add(this.globe.group, this.orrery.group, this.galaxy.group);
    this.sun.position.set(-0.4, 1.2, 0.6);
    this.sun.target = this.root;
    this.stage.add(this.slab, this.content, this.tierRoot, this.fixtures);
    this.root.add(this.ambient, this.sun, this.stage);
    this.unsubscribe = source.onFrame(() => {
      this.dirtyData = true;
    });
  }

  get layout(): TableLayout {
    return this.field.layout;
  }

  get rect(): TableRect {
    return { halfWidth: this.layout.width / 2, halfDepth: this.layout.depth / 2 };
  }

  get currentLod(): Lod {
    return this.lod;
  }

  get worldScale(): number {
    return this.target.scale;
  }

  get transform(): WorldTransform {
    return { ...this.target };
  }

  get shownTransform(): WorldTransform {
    return { ...this.current };
  }

  get comfortPose(): ComfortPose {
    return { ...this.comfortTarget };
  }

  get organismCount(): number {
    return this.organisms.count;
  }

  get flagCount(): number {
    return this.flags.count;
  }

  get trailSegments(): number {
    return this.trails.segmentCount;
  }

  get trailsVisible(): boolean {
    return this.trails.lines.visible;
  }

  get tierViews(): { globe: GlobeView; orrery: OrreryView; galaxy: GalaxyView } {
    return { globe: this.globe, orrery: this.orrery, galaxy: this.galaxy };
  }

  setLod(t: Lod): void {
    this.lod = !this.nearAllowed && t === "near" ? "mid" : t;
  }

  updateLodFromDistance(distance: number): Lod {
    this.lod = chooseLod(distance, this.lod, this.nearAllowed);
    return this.lod;
  }

  allowNear(allowed: boolean): void {
    this.nearAllowed = allowed;
    if (!allowed && this.lod === "near") this.lod = "mid";
  }

  setScale(s: number): void {
    this.setTransform({ ...this.target, scale: s });
  }

  setTransform(transform: WorldTransform): void {
    this.target = clampTransform(transform, this.rect);
  }

  jumpTransform(transform: WorldTransform): void {
    this.target = clampTransform(transform, this.rect);
    this.current = { ...this.target };
    this.applyTransform();
  }

  resetTransform(): void {
    this.target = { ...IDENTITY_TRANSFORM };
  }

  setComfort(pose: ComfortPose): void {
    this.comfortTarget = { lift: clampLift(pose.lift), tiltDeg: clampTilt(pose.tiltDeg) };
  }

  setTier(t: DioramaTier): void {
    if (t === this.tier) return;
    this.tier = t;
    this.tierScale = TIER_START_SCALE;
    this.applyTierVisibility();
  }

  get currentTier(): DioramaTier {
    return this.tier;
  }

  private applyTierVisibility(): void {
    this.content.visible = this.tier === "map";
    this.globe.group.visible = this.tier === "globe";
    this.orrery.group.visible = this.tier === "orrery";
    this.galaxy.group.visible = this.tier === "galaxy";
    if (this.tier === "globe") this.globe.markTerrainStale();
  }

  stagePoint(worldPoint: Vec3Like, out: Vector3 = new Vector3()): Vector3 {
    this.root.updateMatrixWorld();
    this.inverse.copy(this.stage.matrixWorld).invert();
    return out.set(worldPoint.x, worldPoint.y, worldPoint.z).applyMatrix4(this.inverse);
  }

  stageToWorld(local: Vec3Like, out: Vector3 = new Vector3()): Vector3 {
    this.root.updateMatrixWorld();
    return out.set(local.x, local.y, local.z).applyMatrix4(this.stage.matrixWorld);
  }

  headDistance(worldPoint: Vector3): number {
    this.root.updateMatrixWorld();
    this.inverse.copy(this.content.matrixWorld).invert();
    const local = worldPoint.clone().applyMatrix4(this.inverse);
    const scale = this.content.getWorldScale(this.scratch).x;
    const halfWidth = this.layout.width / 2;
    const halfDepth = this.layout.depth / 2;
    const dx = Math.max(0, Math.abs(local.x) - halfWidth);
    const dz = Math.max(0, Math.abs(local.z) - halfDepth);
    return Math.hypot(dx, local.y, dz) * scale;
  }

  pickPoint(origin: Vec3Like, dir: Vec3Like): PickResult | null {
    if (this.tier !== "map") return null;
    this.root.updateMatrixWorld();
    this.inverse.copy(this.content.matrixWorld).invert();
    this.localOrigin.set(origin.x, origin.y, origin.z).applyMatrix4(this.inverse);
    this.localDirection.set(dir.x, dir.y, dir.z).transformDirection(this.inverse);
    const hit = rayPlaneHit(this.localOrigin, this.localDirection, this.field.waterLevel);
    if (!hit) return null;
    const onTable = fromWorld(this.current, hit);
    if (Math.abs(onTable.x) > this.layout.width / 2 || Math.abs(onTable.z) > this.layout.depth / 2) return null;
    const tile = localToTile(this.layout, hit.x, hit.z);
    if (!tile) return null;
    return {
      tile,
      x: (hit.x + this.layout.width / 2) / this.layout.tile,
      y: (hit.z + this.layout.depth / 2) / this.layout.tile,
    };
  }

  pickTile(origin: Vector3, dir: Vector3): { x: number; y: number } | null {
    return this.pickPoint(origin, dir)?.tile ?? null;
  }

  fingertipDistance(worldPoint: Vec3Like): number {
    if (this.tier !== "map") return Number.POSITIVE_INFINITY;
    const local = this.stagePoint(worldPoint, this.scratch);
    if (Math.abs(local.x) > this.layout.width / 2 || Math.abs(local.z) > this.layout.depth / 2) return Number.POSITIVE_INFINITY;
    const world = toWorld(this.current, { x: local.x, z: local.z });
    const tileX = (world.x + this.layout.width / 2) / this.layout.tile;
    const tileY = (world.z + this.layout.depth / 2) / this.layout.tile;
    const surface = SLAB_HEIGHT_M + this.field.surfaceAt(tileX, tileY) * this.current.scale;
    return local.y - surface;
  }

  pickBelow(worldPoint: Vec3Like): PickResult | null {
    this.root.updateMatrixWorld();
    this.up.set(0, 1, 0).transformDirection(this.stage.matrixWorld);
    const origin = { x: worldPoint.x + this.up.x * FINGERTIP_RAY_LIFT_M, y: worldPoint.y + this.up.y * FINGERTIP_RAY_LIFT_M, z: worldPoint.z + this.up.z * FINGERTIP_RAY_LIFT_M };
    return this.pickPoint(origin, { x: -this.up.x, y: -this.up.y, z: -this.up.z });
  }

  citizenWorldPosition(id: number, out: Vector3): Vector3 | null {
    const position = this.citizens.positionOf(id, performance.now());
    if (!position) return null;
    const local = continuousToLocal(this.layout, position.x + 0.5, position.y + 0.5);
    out.set(local.x, this.field.surfaceAt(position.x + 0.5, position.y + 0.5), local.z);
    this.root.updateMatrixWorld();
    return out.applyMatrix4(this.content.matrixWorld);
  }

  pickOrganismCell(point: PickResult): { x: number; y: number } {
    return { x: point.x * ORIGIN_SUB, y: point.y * ORIGIN_SUB };
  }

  flashIntensity(now: number): number {
    return this.flash.intensity(now);
  }

  update(dtMs: number): void {
    if (this.disposed) return;
    this.elapsed += dtMs;
    const now = performance.now();
    const view = this.source.view();
    const detail = view.origin ? null : this.source.cosmosDetail();
    const storeTier: DioramaTier = view.origin ? "map" : (detail?.tier ?? "map");
    if (storeTier !== this.storeTier) {
      this.storeTier = storeTier;
      this.setTier(storeTier);
    }
    if (this.dirtyData) this.syncData(view.origin, now);
    this.easeAll(dtMs);
    this.refreshClipPlanes();
    this.ambient.intensity = AMBIENT_INTENSITY * (1 + this.flash.intensity(now));
    if (this.root.scale.x > 0) this.fixtures.scale.setScalar(1 / this.root.scale.x);
    if (this.tier === "map") {
      const figures = figuresVisible(view.speed, view.playing, view.origin);
      const selectedName = view.selectedId === null ? null : (view.names[view.selectedId] ?? this.nameFromFrame(view.selectedId));
      this.citizens.update(now, this.lod, figures && !view.origin, view.selectedId, selectedName);
      this.buildings.update(this.lod, figures);
      for (const mesh of this.buildings.objects()) mesh.visible = mesh.visible && !view.origin;
      this.organisms.update(now, this.lod, view.origin);
      this.trails.update(!figures && !view.origin);
      this.flags.update(now, !view.origin);
      return;
    }
    const settlements = this.lastFrame?.settlements ?? [];
    this.globe.update(settlements, detail?.view.planet ?? null, dtMs, now, this.reducedMotion);
    this.orrery.update(detail, dtMs, this.reducedMotion);
    this.galaxy.update(detail, now, this.reducedMotion);
  }

  private nameFromFrame(id: number): string | null {
    return this.lastFrame?.citizens.find((citizen) => citizen.id === id)?.name ?? null;
  }

  private swapObjects(old: readonly InstancedMesh[], fresh: readonly Object3D[]): void {
    for (const mesh of old) this.content.remove(mesh);
    for (const object of fresh) if (object.parent !== this.content) this.content.add(object);
  }

  private syncData(origin: boolean, now: number): void {
    this.dirtyData = false;
    if (origin) {
      const frame = this.source.originFrame();
      if (frame && frame.tick !== this.lastOriginTick) {
        this.lastOriginTick = frame.tick;
        this.organisms.setFrame(frame, now);
        this.updateSeason(originYearPhase(frame.tick, ORIGIN_SEASON_TICKS));
      } else if (!frame) {
        this.organisms.setFrame(null, now);
      }
      return;
    }
    const frame = this.source.frame();
    if (!frame || frame === this.lastFrame) return;
    this.lastFrame = frame;
    if (frame.tile_changes.length > 0 && this.field.applyChanges(frame.tile_changes)) {
      this.terrainMesh.refreshHeights();
      this.terrainMesh.refreshColors();
      this.globe.markTerrainStale();
    }
    const replacedCitizens = this.citizens.setCitizens(frame.citizens, now);
    if (replacedCitizens) this.swapObjects([replacedCitizens], [this.citizens.mesh]);
    const replacedBuildings = this.buildings.setData(frame.buildings, frame.settlements);
    if (replacedBuildings.length > 0) this.swapObjects(replacedBuildings, this.buildings.objects());
    this.trails.record(frame.citizens, frame.settlements);
    this.noteEvents(frame.events, now);
    this.updateSeason(yearPhase(frame.season, frame.tick, TICKS_PER_YEAR));
  }

  noteEvents(events: readonly CivEvent[], now: number): void {
    for (const event of events) {
      if (isMeteorStrike(event)) {
        this.flash.trigger(now, 1);
        continue;
      }
      if (eventTier(event.kind) !== 1) continue;
      this.flash.trigger(now, 0.5);
      if (!hasLocation(event)) continue;
      this.flags.raise(event.id, event.x, event.y, bannerFor(event, null).tone, now);
    }
  }

  private updateSeason(phase: number): void {
    const step = Math.floor((((phase % 1) + 1) % 1) * SEASON_STEPS_PER_YEAR);
    if (step === this.seasonStep) return;
    this.seasonStep = step;
    if (this.field.setSeasonPhase((step + 0.5) / SEASON_STEPS_PER_YEAR)) {
      this.terrainMesh.refreshColors();
      this.globe.markTerrainStale();
    }
  }

  private easeAll(dtMs: number): void {
    if (!sameTransform(this.current, this.target)) {
      this.current = easeTransform(this.current, this.target, dtMs);
      this.applyTransform();
    }
    if (this.comfort.lift !== this.comfortTarget.lift || this.comfort.tiltDeg !== this.comfortTarget.tiltDeg) {
      this.comfort = easeComfort(this.comfort, this.comfortTarget, dtMs);
      this.stage.position.y = this.comfort.lift;
      this.stage.rotation.x = (this.comfort.tiltDeg * Math.PI) / 180;
    }
    if (this.tierScale !== 1) {
      this.tierScale += (1 - this.tierScale) * easeFactor(dtMs, TIER_EASE_MS);
      if (Math.abs(1 - this.tierScale) < 1e-3) this.tierScale = 1;
    }
    this.tierRoot.scale.setScalar(this.tierScale * this.current.scale);
    this.tierRoot.rotation.y = this.current.yaw;
  }

  private applyTransform(): void {
    this.content.position.set(this.current.x, SLAB_HEIGHT_M, this.current.z);
    this.content.rotation.y = this.current.yaw;
    this.content.scale.setScalar(this.current.scale);
    this.updateClipping();
  }

  private updateClipping(): void {
    const t = this.current;
    const needed = t.scale > 1.0001 || Math.abs(t.x) > 1e-5 || Math.abs(t.z) > 1e-5 || Math.abs(t.yaw) > 1e-4;
    if (needed === this.clipping) return;
    this.clipping = needed;
    for (const material of this.mapMaterials()) {
      material.clippingPlanes = needed ? this.clipPlanes : null;
      material.needsUpdate = true;
    }
  }

  refreshClipPlanes(): void {
    if (!this.clipping) return;
    this.root.updateMatrixWorld();
    const halfWidth = this.layout.width / 2;
    const halfDepth = this.layout.depth / 2;
    const normals: [number, number, number, number][] = [
      [1, 0, 0, halfWidth],
      [-1, 0, 0, halfWidth],
      [0, 0, 1, halfDepth],
      [0, 0, -1, halfDepth],
    ];
    normals.forEach(([nx, ny, nz, constant], index) => {
      const plane = this.clipPlanes[index] as Plane;
      plane.set(this.clipNormal.set(nx, ny, nz), constant);
      plane.applyMatrix4(this.stage.matrixWorld);
    });
  }

  get clippingActive(): boolean {
    return this.clipping;
  }

  private mapMaterials(): Material[] {
    return [
      ...this.terrainMesh.materials(),
      ...this.citizens.materials(),
      ...this.buildings.materials(),
      ...this.organisms.materials(),
      ...this.trails.materials(),
      ...this.flags.materials(),
    ];
  }

  materials(): Material[] {
    return [...this.mapMaterials(), ...this.globe.materials(), ...this.orrery.materials(), ...this.galaxy.materials()];
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribe();
    this.root.removeFromParent();
    this.terrainMesh.dispose();
    this.citizens.dispose();
    this.buildings.dispose();
    this.organisms.dispose();
    this.trails.dispose();
    this.flags.dispose();
    this.globe.dispose();
    this.orrery.dispose();
    this.galaxy.dispose();
    this.slab.geometry.dispose();
    this.slab.material.dispose();
    this.sun.dispose();
    this.ambient.dispose();
  }
}

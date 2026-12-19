import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  Quaternion,
  RingGeometry,
  Vector3,
  type Material,
} from "three";
import { GALAXY_UNIT_LY, STAR_STATE_FLAGS, type CosmosFrameView, type GalaxyOwner, type StarTable } from "../../cosmos/contract";
import { hueToRgb } from "../../cosmos/scene/types";
import type { TabletopCosmos } from "../source";
import { GALAXY_DIAMETER_M, GALAXY_LIFT_M, GALAXY_RADIUS_UNITS, MAX_SIGNAL_LY, galaxyMetersPerLy, galaxyPoint, galaxyRadiusUnits, signalRadiusLy } from "../tierGeometry";

export const GALAXY_STAR_CAPACITY = 2048;
const MAX_RINGS = 32;
const RING_SEGMENTS = 48;
const CLASS_COLORS = [0x9bb0ff, 0xaabfff, 0xcad7ff, 0xf8f7ff, 0xfff4ea, 0xffd2a1, 0xffb46b, 0x8c8ca0];
const SIGNAL_COLOR = [0.49, 0.83, 0.99] as const;
const HOME_COLOR = 0xf5b83d;
const DISC_COLOR = 0x0a0d18;

function jitter(index: number): number {
  const value = Math.sin(index * 91.345 + 7.13) * 43758.5453;
  return value - Math.floor(value) - 0.5;
}

export class GalaxyView {
  readonly group = new Group();
  private readonly disc: Mesh<CircleGeometry, MeshBasicMaterial>;
  private readonly stars: InstancedMesh<OctahedronGeometry, MeshBasicMaterial>;
  private readonly home: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly rings: LineSegments<BufferGeometry, LineBasicMaterial>;
  private readonly ringPositions = new Float32Array(MAX_RINGS * RING_SEGMENTS * 2 * 3);
  private readonly ringColors = new Float32Array(MAX_RINGS * RING_SEGMENTS * 2 * 3);
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3();
  private readonly color = new Color();
  private starsKey: StarTable | null = null;
  private frameKey: CosmosFrameView | null = null;
  private ownersKey: readonly GalaxyOwner[] | null = null;
  private radiusUnits = GALAXY_RADIUS_UNITS;
  private lastTurn = 0;
  private lastTurnAt = 0;

  constructor() {
    const radius = GALAXY_DIAMETER_M / 2;
    const discGeometry = new CircleGeometry(radius * 1.02, 72);
    discGeometry.rotateX(-Math.PI / 2);
    this.disc = new Mesh(discGeometry, new MeshBasicMaterial({ color: DISC_COLOR, transparent: true, opacity: 0.55, depthWrite: false }));
    this.disc.position.y = -0.004;
    this.stars = new InstancedMesh(new OctahedronGeometry(1, 0), new MeshBasicMaterial(), GALAXY_STAR_CAPACITY);
    this.stars.instanceMatrix.setUsage(DynamicDrawUsage);
    this.stars.count = 0;
    this.stars.frustumCulled = false;
    const homeGeometry = new RingGeometry(0.006, 0.0075, 32);
    homeGeometry.rotateX(-Math.PI / 2);
    this.home = new Mesh(homeGeometry, new MeshBasicMaterial({ color: HOME_COLOR, transparent: true, opacity: 0.9, depthWrite: false }));
    this.home.visible = false;
    const ringGeometry = new BufferGeometry();
    ringGeometry.setAttribute("position", new BufferAttribute(this.ringPositions, 3).setUsage(DynamicDrawUsage));
    ringGeometry.setAttribute("color", new BufferAttribute(this.ringColors, 3).setUsage(DynamicDrawUsage));
    ringGeometry.setDrawRange(0, 0);
    this.rings = new LineSegments(ringGeometry, new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.7, depthWrite: false }));
    this.rings.frustumCulled = false;
    this.group.add(this.disc, this.stars, this.home, this.rings);
    this.group.position.y = GALAXY_LIFT_M;
    this.group.name = "tier-galaxy";
    this.group.visible = false;
  }

  private starPosition(stars: StarTable, index: number, out: Vector3): Vector3 {
    const point = galaxyPoint(stars.x[index] ?? 0, stars.y[index] ?? 0, this.radiusUnits);
    return out.set(point.x, jitter(index) * 0.01, point.z);
  }

  private placeStars(stars: StarTable, frame: CosmosFrameView | null, owners: readonly GalaxyOwner[]): void {
    if (stars !== this.starsKey) this.radiusUnits = galaxyRadiusUnits(stars);
    this.starsKey = stars;
    this.frameKey = frame;
    this.ownersKey = owners;
    const ownerColors = new Map(owners.map((owner) => [owner.owner, hueToRgb(owner.hue)]));
    const count = Math.min(GALAXY_STAR_CAPACITY, stars.count);
    for (let index = 0; index < count; index += 1) {
      const owner = frame?.owner[index] ?? 0;
      const development = frame?.development[index] ?? 0;
      const capital = ((frame?.flags[index] ?? 0) & STAR_STATE_FLAGS.capital) !== 0;
      const size = owner > 0 ? (capital ? 0.0045 : 0.0018 + (development / 255) * 0.0016) : 0.0012;
      this.starPosition(stars, index, this.position);
      this.scale.setScalar(size);
      this.matrix.compose(this.position, this.rotation, this.scale);
      this.stars.setMatrixAt(index, this.matrix);
      const tint = owner > 0 ? (ownerColors.get(owner) ?? 0xffffff) : (CLASS_COLORS[stars.starClass[index] ?? 0] ?? 0xffffff);
      this.color.setHex(tint);
      if (owner === 0) this.color.multiplyScalar(0.55);
      this.stars.setColorAt(index, this.color);
    }
    this.stars.count = count;
    this.stars.instanceMatrix.needsUpdate = true;
    if (this.stars.instanceColor) this.stars.instanceColor.needsUpdate = true;
  }

  private smoothTurn(frame: CosmosFrameView, detail: TabletopCosmos, now: number, reducedMotion: boolean): number {
    if (frame.turn !== this.lastTurn) {
      this.lastTurn = frame.turn;
      this.lastTurnAt = now;
    }
    if (!detail.playing || detail.view.phase !== "Eons" || reducedMotion) return frame.turn;
    return frame.turn + Math.min(0.25, (now - this.lastTurnAt) / 1000) * detail.eonsSpeed;
  }

  private placeRings(stars: StarTable, frame: CosmosFrameView, detail: TabletopCosmos, now: number, reducedMotion: boolean): void {
    const turn = this.smoothTurn(frame, detail, now, reducedMotion);
    const turnYears = detail.view.turn_years > 0 ? detail.view.turn_years : 1000;
    const metersPerLy = galaxyMetersPerLy(this.radiusUnits, GALAXY_UNIT_LY, GALAXY_DIAMETER_M);
    let vertex = 0;
    let rings = 0;
    for (const signal of frame.tail.signals) {
      if (rings >= MAX_RINGS) break;
      if (signal.star >= stars.count) continue;
      const radiusLy = signalRadiusLy(turn, signal.born_turn, turnYears, signal.speed_milli_c);
      if (radiusLy <= 0 || radiusLy > MAX_SIGNAL_LY) continue;
      const fade = 1 - radiusLy / MAX_SIGNAL_LY;
      const radius = radiusLy * metersPerLy;
      this.starPosition(stars, signal.star, this.position);
      for (let step = 0; step < RING_SEGMENTS; step += 1) {
        const a0 = (step / RING_SEGMENTS) * Math.PI * 2;
        const a1 = ((step + 1) / RING_SEGMENTS) * Math.PI * 2;
        this.ringPositions.set(
          [
            this.position.x + Math.cos(a0) * radius,
            0.001,
            this.position.z + Math.sin(a0) * radius,
            this.position.x + Math.cos(a1) * radius,
            0.001,
            this.position.z + Math.sin(a1) * radius,
          ],
          vertex * 3,
        );
        const c = [SIGNAL_COLOR[0] * fade, SIGNAL_COLOR[1] * fade, SIGNAL_COLOR[2] * fade];
        this.ringColors.set([...c, ...c], vertex * 3);
        vertex += 2;
      }
      rings += 1;
    }
    this.rings.geometry.setDrawRange(0, vertex);
    (this.rings.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
    (this.rings.geometry.getAttribute("color") as BufferAttribute).needsUpdate = true;
  }

  update(detail: TabletopCosmos | null, now: number, reducedMotion = false): void {
    if (!this.group.visible) return;
    const stars = detail?.stars ?? null;
    if (!detail || !stars) {
      this.stars.count = 0;
      this.home.visible = false;
      this.rings.geometry.setDrawRange(0, 0);
      return;
    }
    const frame = detail.frame;
    const owners = detail.view.galaxy?.owners ?? [];
    if (stars !== this.starsKey || frame !== this.frameKey || owners !== this.ownersKey) this.placeStars(stars, frame, owners);
    const homeStar = detail.view.galaxy?.home_star ?? null;
    this.home.visible = homeStar !== null && homeStar < stars.count;
    if (homeStar !== null && homeStar < stars.count) this.starPosition(stars, homeStar, this.home.position);
    if (frame) this.placeRings(stars, frame, detail, now, reducedMotion);
    else this.rings.geometry.setDrawRange(0, 0);
  }

  get starCount(): number {
    return this.stars.count;
  }

  get ringCount(): number {
    return this.rings.geometry.drawRange.count / (RING_SEGMENTS * 2);
  }

  materials(): Material[] {
    return [this.disc.material, this.stars.material, this.home.material, this.rings.material];
  }

  dispose(): void {
    this.disc.geometry.dispose();
    this.disc.material.dispose();
    this.stars.geometry.dispose();
    this.stars.material.dispose();
    this.stars.dispose();
    this.home.geometry.dispose();
    this.home.material.dispose();
    this.rings.geometry.dispose();
    this.rings.material.dispose();
  }
}

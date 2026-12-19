import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Points,
  PointsMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Material,
} from "three";
import type { Body, SystemView } from "../../cosmos/contract";
import { OrbitClock, arcPoint, launchProgress, orbitRadiusPx, swarmCount, swarmPoint, SWARM_PARTICLE_CAP, type Vec } from "../../cosmos/orrery";
import type { TabletopCosmos } from "../source";
import { ORRERY_LIFT_M, orreryMetersPerPx, orreryPositions } from "../tierGeometry";

const MAX_BODIES = 32;
const ORBIT_SEGMENTS = 96;
const MAX_ORBITS = 16;
const MAX_LAUNCHES = 16;
const LAUNCH_SEGMENTS = 16;
const SUN_RADIUS_M = 0.018;
const SUN_COLOR = 0xffc94d;
const SWARM_COLOR = 0xffe7a3;
const ORBIT_COLOR = [0.63, 0.63, 0.67] as const;
const LAUNCH_COLOR = [0.49, 0.83, 0.99] as const;
const FAILED_COLOR = [0.97, 0.44, 0.44] as const;

const BODY_COLORS: Readonly<Record<string, number>> = {
  Earth: 0x4f8cff,
  Moon: 0xc8c8cc,
  Mars: 0xe0714a,
  Jupiter: 0xd8b48a,
  Europa: 0xe9dcc4,
  Ganymede: 0xa69b8c,
  Callisto: 0x7c7266,
};

export function orreryBodyRadius(body: Pick<Body, "kind" | "radius_km">): number {
  if (body.kind === "Star") return SUN_RADIUS_M;
  if (body.kind === "Moon") return 0.0028;
  return body.radius_km > 30000 ? 0.008 : 0.0055;
}

export class OrreryView {
  readonly group = new Group();
  private readonly sun: Mesh<SphereGeometry, MeshBasicMaterial>;
  private readonly bodies: InstancedMesh<SphereGeometry, MeshLambertMaterial>;
  private readonly orbits: LineSegments<BufferGeometry, LineBasicMaterial>;
  private readonly orbitPositions = new Float32Array(MAX_ORBITS * ORBIT_SEGMENTS * 2 * 3);
  private readonly launches: LineSegments<BufferGeometry, LineBasicMaterial>;
  private readonly launchPositions = new Float32Array(MAX_LAUNCHES * LAUNCH_SEGMENTS * 2 * 3);
  private readonly launchColors = new Float32Array(MAX_LAUNCHES * LAUNCH_SEGMENTS * 2 * 3);
  private readonly swarm: Points<BufferGeometry, PointsMaterial>;
  private readonly swarmPositions = new Float32Array(SWARM_PARTICLE_CAP * 3);
  private readonly clock = new OrbitClock();
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3();
  private readonly color = new Color();
  private bodiesKey: readonly Body[] | null = null;
  private drawn: Body[] = [];
  private metersPerPx = 0;
  private scalePx = 1;

  constructor() {
    this.sun = new Mesh(new SphereGeometry(SUN_RADIUS_M, 24, 16), new MeshBasicMaterial({ color: SUN_COLOR }));
    this.bodies = new InstancedMesh(new SphereGeometry(1, 16, 12), new MeshLambertMaterial(), MAX_BODIES);
    this.bodies.instanceMatrix.setUsage(DynamicDrawUsage);
    this.bodies.count = 0;
    this.bodies.frustumCulled = false;
    const orbitGeometry = new BufferGeometry();
    orbitGeometry.setAttribute("position", new BufferAttribute(this.orbitPositions, 3));
    orbitGeometry.setDrawRange(0, 0);
    this.orbits = new LineSegments(orbitGeometry, new LineBasicMaterial({ color: new Color(...ORBIT_COLOR), transparent: true, opacity: 0.45 }));
    this.orbits.frustumCulled = false;
    const launchGeometry = new BufferGeometry();
    launchGeometry.setAttribute("position", new BufferAttribute(this.launchPositions, 3).setUsage(DynamicDrawUsage));
    launchGeometry.setAttribute("color", new BufferAttribute(this.launchColors, 3).setUsage(DynamicDrawUsage));
    launchGeometry.setDrawRange(0, 0);
    this.launches = new LineSegments(launchGeometry, new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8 }));
    this.launches.frustumCulled = false;
    const swarmGeometry = new BufferGeometry();
    swarmGeometry.setAttribute("position", new BufferAttribute(this.swarmPositions, 3).setUsage(DynamicDrawUsage));
    swarmGeometry.setDrawRange(0, 0);
    this.swarm = new Points(swarmGeometry, new PointsMaterial({ color: SWARM_COLOR, size: 0.0022, sizeAttenuation: true, transparent: true, opacity: 0.8, depthWrite: false }));
    this.swarm.frustumCulled = false;
    this.group.add(this.orbits, this.swarm, this.launches, this.bodies, this.sun);
    this.group.position.y = ORRERY_LIFT_M;
    this.group.name = "tier-orrery";
    this.group.visible = false;
  }

  private layout(bodies: readonly Body[]): void {
    this.bodiesKey = bodies;
    const fit = orreryMetersPerPx(bodies);
    this.metersPerPx = fit.metersPerPx;
    this.scalePx = fit.scalePx;
    const stars = new Set(bodies.filter((body) => body.kind === "Star").map((body) => body.id));
    let vertex = 0;
    let orbits = 0;
    for (const body of bodies) {
      if (orbits >= MAX_ORBITS) break;
      if (body.parent === null || !stars.has(body.parent) || body.kind === "Swarm") continue;
      const radius = orbitRadiusPx(body.orbit_micro_au, this.scalePx) * this.metersPerPx;
      for (let step = 0; step < ORBIT_SEGMENTS; step += 1) {
        const a0 = (step / ORBIT_SEGMENTS) * Math.PI * 2;
        const a1 = ((step + 1) / ORBIT_SEGMENTS) * Math.PI * 2;
        this.orbitPositions.set([Math.cos(a0) * radius, 0, Math.sin(a0) * radius, Math.cos(a1) * radius, 0, Math.sin(a1) * radius], vertex * 3);
        vertex += 2;
      }
      orbits += 1;
    }
    this.orbits.geometry.setDrawRange(0, vertex);
    (this.orbits.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
    this.drawn = bodies.filter((body) => body.kind !== "Star" && body.kind !== "Belt" && body.kind !== "Swarm").slice(0, MAX_BODIES);
    this.drawn.forEach((body, index) => {
      this.color.setHex(BODY_COLORS[body.name] ?? 0xb4b4bb);
      this.bodies.setColorAt(index, this.color);
    });
    if (this.bodies.instanceColor) this.bodies.instanceColor.needsUpdate = true;
    this.clock.reset();
  }

  update(detail: TabletopCosmos | null, dtMs: number, reducedMotion = false): void {
    if (!this.group.visible) return;
    const bodies = detail?.bodies?.bodies ?? null;
    if (!detail || !bodies || bodies.length === 0) {
      this.bodies.count = 0;
      this.swarm.geometry.setDrawRange(0, 0);
      this.launches.geometry.setDrawRange(0, 0);
      return;
    }
    if (bodies !== this.bodiesKey) this.layout(bodies);
    const view = detail.view;
    const eons = view.phase === "Eons";
    const turnYears = view.turn_years > 0 ? view.turn_years : 1;
    const turn = this.clock.advance(view.turn, detail.eonsSpeed, eons && detail.playing && !reducedMotion, dtMs);
    const positions = orreryPositions(bodies, turn, Math.min(turnYears, 1));
    this.placeBodies(positions);
    this.placeLaunches(view.system ?? null, positions, view.turn);
    this.placeSwarm(bodies, view.system ?? null, turn);
  }

  private placeBodies(positions: Map<number, Vec>): void {
    let count = 0;
    for (const body of this.drawn) {
      const point = positions.get(body.id);
      if (!point) continue;
      this.position.set(point.x, 0, point.y);
      this.scale.setScalar(orreryBodyRadius(body));
      this.matrix.compose(this.position, this.rotation, this.scale);
      this.bodies.setMatrixAt(count, this.matrix);
      count += 1;
    }
    this.bodies.count = count;
    this.bodies.instanceMatrix.needsUpdate = true;
  }

  private placeLaunches(system: SystemView | null, positions: Map<number, Vec>, simTurn: number): void {
    let vertex = 0;
    for (const launch of (system?.launches ?? []).slice(0, MAX_LAUNCHES)) {
      const from = positions.get(launch.from);
      const to = positions.get(launch.to);
      if (!from || !to) continue;
      const failed = launch.status === "Failed";
      const progress = launchProgress(launch, simTurn);
      if (launch.status === "Landed" || (!failed && progress >= 1)) continue;
      const shown = failed ? Math.max(0.15, progress) : Math.max(0.02, progress);
      const color = failed ? FAILED_COLOR : LAUNCH_COLOR;
      for (let step = 0; step < LAUNCH_SEGMENTS; step += 1) {
        const a = arcPoint(from, to, (step / LAUNCH_SEGMENTS) * shown);
        const b = arcPoint(from, to, ((step + 1) / LAUNCH_SEGMENTS) * shown);
        this.launchPositions.set([a.x, 0.002, a.y, b.x, 0.002, b.y], vertex * 3);
        this.launchColors.set([...color, ...color], vertex * 3);
        vertex += 2;
      }
    }
    this.launches.geometry.setDrawRange(0, vertex);
    (this.launches.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
    (this.launches.geometry.getAttribute("color") as BufferAttribute).needsUpdate = true;
  }

  private placeSwarm(bodies: readonly Body[], system: SystemView | null, turn: number): void {
    const swarmBody = bodies.find((body) => body.kind === "Swarm");
    const count = swarmBody ? swarmCount(system?.swarm_share_milli ?? 0) : 0;
    this.swarm.geometry.setDrawRange(0, count);
    if (!swarmBody || count === 0) return;
    const radius = orbitRadiusPx(swarmBody.orbit_micro_au, this.scalePx) * this.metersPerPx;
    const spin = turn * 0.35;
    for (let index = 0; index < count; index += 1) {
      const point = swarmPoint(index, count, radius, radius * 0.18, spin * (0.6 + (index % 5) * 0.1));
      this.swarmPositions[index * 3] = point.x;
      this.swarmPositions[index * 3 + 1] = ((index % 7) - 3) * 0.0006;
      this.swarmPositions[index * 3 + 2] = point.y;
    }
    (this.swarm.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
  }

  get bodyCount(): number {
    return this.bodies.count;
  }

  get swarmCount(): number {
    return this.swarm.geometry.drawRange.count;
  }

  materials(): Material[] {
    return [this.sun.material, this.bodies.material, this.orbits.material, this.launches.material, this.swarm.material];
  }

  dispose(): void {
    this.sun.geometry.dispose();
    this.sun.material.dispose();
    this.bodies.geometry.dispose();
    this.bodies.material.dispose();
    this.bodies.dispose();
    this.orbits.geometry.dispose();
    this.orbits.material.dispose();
    this.launches.geometry.dispose();
    this.launches.material.dispose();
    this.swarm.geometry.dispose();
    this.swarm.material.dispose();
  }
}

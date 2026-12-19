import { HOURS_PER_YEAR, type Body, type Launch } from "./contract";

export interface Vec {
  x: number;
  y: number;
}

export const MOON_MIN_PERIOD_TURNS = 2;
export const MOON_SPACING_PX = 9;
export const MOON_BASE_PX = 10;
export const MAX_ORBIT_TURNS_PER_SECOND = 1;
export const SWARM_PARTICLE_CAP = 2000;
const TAU = Math.PI * 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function fraction(value: number): number {
  return value - Math.floor(value);
}

export function auOf(body: Pick<Body, "orbit_micro_au">): number {
  return body.orbit_micro_au / 1_000_000;
}

export function revolutions(body: Pick<Body, "period_hours" | "phase_milli" | "kind">, turn: number, turnYears: number): number {
  const phase = body.phase_milli / 1000;
  if (!(body.period_hours > 0) || !(turnYears > 0)) return phase;
  const minimum = body.kind === "Moon" ? MOON_MIN_PERIOD_TURNS * turnYears * HOURS_PER_YEAR : 0;
  const period = Math.max(body.period_hours, minimum);
  return phase + (turn * turnYears * HOURS_PER_YEAR) / period;
}

export function bodyAngle(body: Pick<Body, "period_hours" | "phase_milli" | "kind">, turn: number, turnYears: number): number {
  return fraction(revolutions(body, turn, turnYears)) * TAU;
}

export function orbitRadiusPx(orbitMicroAu: number, scalePx: number): number {
  return Math.sqrt(Math.max(0, orbitMicroAu) / 1_000_000) * scalePx;
}

export function fitScalePx(bodies: readonly Body[], viewWidth: number, viewHeight: number, marginPx = 48): number {
  let widest = 0;
  for (const body of bodies) {
    if (body.parent === null || isSunChild(bodies, body)) widest = Math.max(widest, Math.sqrt(auOf(body)));
  }
  const room = Math.max(40, Math.min(viewWidth, viewHeight) / 2 - marginPx);
  return widest > 0 ? room / widest : room;
}

function isSunChild(bodies: readonly Body[], body: Body): boolean {
  const parent = bodies.find((entry) => entry.id === body.parent);
  return parent !== undefined && parent.kind === "Star";
}

export function moonRank(bodies: readonly Body[], body: Body): number {
  let rank = 0;
  for (const other of bodies) {
    if (other.parent === body.parent && other.kind === "Moon" && other.orbit_micro_au < body.orbit_micro_au) rank += 1;
  }
  return rank;
}

export function moonRadiusPx(bodies: readonly Body[], body: Body): number {
  return MOON_BASE_PX + moonRank(bodies, body) * MOON_SPACING_PX;
}

export function bodyPositions(bodies: readonly Body[], turn: number, turnYears: number, scalePx: number): Map<number, Vec> {
  const byId = new Map(bodies.map((body) => [body.id, body]));
  const positions = new Map<number, Vec>();
  const resolve = (body: Body, depth: number): Vec => {
    const known = positions.get(body.id);
    if (known) return known;
    const parent = body.parent === null ? undefined : byId.get(body.parent);
    if (!parent || depth > 8) {
      const origin = { x: 0, y: 0 };
      positions.set(body.id, origin);
      return origin;
    }
    const center = resolve(parent, depth + 1);
    const radius = body.kind === "Moon" ? moonRadiusPx(bodies, body) : orbitRadiusPx(body.orbit_micro_au, scalePx);
    const angle = bodyAngle(body, turn, turnYears);
    const point = { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius };
    positions.set(body.id, point);
    return point;
  };
  for (const body of bodies) resolve(body, 0);
  return positions;
}

export function launchProgress(launch: Pick<Launch, "launched_turn" | "arrive_turn">, turn: number): number {
  const span = launch.arrive_turn - launch.launched_turn;
  if (!(span > 0)) return 1;
  return Math.max(0, Math.min(1, (turn - launch.launched_turn) / span));
}

export function arcControl(from: Vec, to: Vec, lift = 0.25): Vec {
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return { x: mid.x - dy * lift, y: mid.y + dx * lift };
}

export function arcPoint(from: Vec, to: Vec, t: number, lift = 0.25): Vec {
  const control = arcControl(from, to, lift);
  const u = 1 - t;
  return {
    x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
    y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
  };
}

export function swarmCount(shareMilli: number, cap = SWARM_PARTICLE_CAP): number {
  if (!(shareMilli > 0)) return 0;
  return Math.max(1, Math.min(cap, Math.round((Math.min(1000, shareMilli) / 1000) * cap)));
}

export function swarmPoint(index: number, count: number, radiusPx: number, bandPx: number, spin: number): Vec {
  const t = count > 1 ? index / (count - 1) : 0.5;
  const angle = index * GOLDEN_ANGLE + spin;
  const radius = radiusPx + (t - 0.5) * bandPx;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

export class OrbitClock {
  private display = 0;
  private synced = false;

  get turn(): number {
    return this.display;
  }

  advance(simTurn: number, turnsPerSecond: number, playing: boolean, dtMs: number): number {
    if (!this.synced || !playing || Math.abs(simTurn - this.display) > 1e6) {
      this.display = simTurn;
      this.synced = true;
      return this.display;
    }
    const rate = Math.min(Math.max(0, turnsPerSecond), MAX_ORBIT_TURNS_PER_SECOND);
    this.display += (Math.max(0, Math.min(dtMs, 250)) / 1000) * rate;
    if (turnsPerSecond <= MAX_ORBIT_TURNS_PER_SECOND && this.display > simTurn + 1) this.display = simTurn + 1;
    return this.display;
  }

  reset(): void {
    this.synced = false;
  }
}

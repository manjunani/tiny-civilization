import { describe, expect, it } from "vitest";
import { HOURS_PER_YEAR, type Body } from "./contract";
import { fixtureBodies } from "./fixtures";
import {
  arcPoint,
  bodyAngle,
  bodyPositions,
  fitScalePx,
  launchProgress,
  moonRadiusPx,
  MOON_BASE_PX,
  MOON_SPACING_PX,
  OrbitClock,
  orbitRadiusPx,
  revolutions,
  swarmCount,
  SWARM_PARTICLE_CAP,
} from "./orrery";

const planet = (overrides: Partial<Body> = {}): Body => ({
  id: 3,
  name: "Mars",
  kind: "Planet",
  parent: 0,
  orbit_micro_au: 1_523_700,
  period_hours: 2 * HOURS_PER_YEAR,
  phase_milli: 0,
  radius_km: 3390,
  gravity_milli: 379,
  ...overrides,
});

describe("orrery position math", () => {
  it("advances a body by turn_years over its period", () => {
    expect(revolutions(planet(), 1, 1)).toBeCloseTo(0.5);
    expect(revolutions(planet({ phase_milli: 250 }), 2, 1)).toBeCloseTo(1.25);
    expect(bodyAngle(planet(), 1, 1)).toBeCloseTo(Math.PI);
    expect(bodyAngle(planet(), 2, 1)).toBeCloseTo(0);
  });

  it("keeps the phase when there is no period or no turn length", () => {
    expect(revolutions(planet({ period_hours: 0, phase_milli: 300 }), 50, 1)).toBeCloseTo(0.3);
    expect(revolutions(planet({ phase_milli: 300 }), 50, 0)).toBeCloseTo(0.3);
  });

  it("slows moons to at least the minimum display period", () => {
    const moon = planet({ kind: "Moon", period_hours: 656 });
    expect(revolutions(moon, 1, 1)).toBeCloseTo(0.5);
  });

  it("scales orbits by the square root of their distance", () => {
    expect(orbitRadiusPx(1_000_000, 100)).toBeCloseTo(100);
    expect(orbitRadiusPx(4_000_000, 100)).toBeCloseTo(200);
    expect(orbitRadiusPx(-5, 100)).toBe(0);
  });

  it("fits Jupiter's orbit inside the view", () => {
    const bodies = fixtureBodies().bodies;
    const scale = fitScalePx(bodies, 800, 600, 48);
    expect(orbitRadiusPx(5_203_400, scale)).toBeCloseTo(600 / 2 - 48);
  });

  it("places the Sun at the centre, planets on their orbits and moons around their planet", () => {
    const bodies = fixtureBodies().bodies;
    const positions = bodyPositions(bodies, 0, 1, 100);
    expect(positions.get(0)).toEqual({ x: 0, y: 0 });
    const earth = positions.get(1);
    expect(earth?.x).toBeCloseTo(100);
    expect(earth?.y).toBeCloseTo(0);
    const moon = positions.get(2);
    const moonBody = bodies.find((body) => body.id === 2) as Body;
    expect(Math.hypot((moon?.x ?? 0) - (earth?.x ?? 0), (moon?.y ?? 0) - (earth?.y ?? 0))).toBeCloseTo(moonRadiusPx(bodies, moonBody));
    const mars = positions.get(3);
    expect(Math.hypot(mars?.x ?? 0, mars?.y ?? 0)).toBeCloseTo(orbitRadiusPx(1_523_700, 100));
  });

  it("stacks Jovian moons outward by orbit order", () => {
    const bodies = fixtureBodies().bodies;
    const radii = [6, 7, 8].map((id) => moonRadiusPx(bodies, bodies.find((body) => body.id === id) as Body));
    expect(radii).toEqual([MOON_BASE_PX, MOON_BASE_PX + MOON_SPACING_PX, MOON_BASE_PX + 2 * MOON_SPACING_PX]);
  });

  it("measures launch progress and draws the arc through its ends", () => {
    expect(launchProgress({ launched_turn: 10, arrive_turn: 20 }, 15)).toBeCloseTo(0.5);
    expect(launchProgress({ launched_turn: 10, arrive_turn: 20 }, 40)).toBe(1);
    expect(launchProgress({ launched_turn: 10, arrive_turn: 10 }, 5)).toBe(1);
    const from = { x: 0, y: 0 };
    const to = { x: 100, y: 0 };
    expect(arcPoint(from, to, 0)).toEqual(from);
    expect(arcPoint(from, to, 1)).toEqual(to);
    expect(arcPoint(from, to, 0.5).y).not.toBe(0);
  });

  it("turns the swarm share into a bounded particle count", () => {
    expect(swarmCount(0)).toBe(0);
    expect(swarmCount(1)).toBe(2);
    expect(swarmCount(240)).toBe(480);
    expect(swarmCount(5000)).toBe(SWARM_PARTICLE_CAP);
  });

  it("lets the display clock follow slow runs and cap fast ones", () => {
    const clock = new OrbitClock();
    expect(clock.advance(100, 1, true, 16)).toBe(100);
    expect(clock.advance(100, 1, true, 500)).toBeCloseTo(100.25);
    expect(clock.advance(400, 100, true, 1000)).toBeCloseTo(100.5);
    expect(clock.advance(400, 100, false, 16)).toBe(400);
  });
});

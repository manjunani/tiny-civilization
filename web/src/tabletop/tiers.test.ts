import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { CosmosView } from "../cosmos/contract";
import { fixtureBodies, fixtureCosmos, fixtureGalaxyFrame, fixtureStars } from "../cosmos/fixtures";
import type { TabletopTier } from "../cosmos/scale";
import type { CitizenSummary, CivEvent, Frame, Settlement, TerrainView } from "../sim/types";
import { FLAG_LIFETIME_MS, FLAG_RISE_MS, flagRise } from "./scene/flags";
import { TabletopDiorama } from "./scene/diorama";
import type { PanelInputs, TabletopCosmos, TabletopSource, TabletopViewState } from "./source";
import {
  GALAXY_DIAMETER_M,
  galaxyPoint,
  galaxyRadiusUnits,
  globeTexelTile,
  latLonToGlobe,
  ORRERY_RADIUS_M,
  orreryPositions,
  panelsOnlyView,
  sphereTexelLatLon,
  texelSourceOf,
  tileLatLon,
} from "./tierGeometry";
import { TRAIL_JUMP_TILES, TRAIL_POINTS, TrailBuffer } from "./trails";

const WIDTH = 32;
const HEIGHT = 12;

function terrain(): TerrainView {
  const tiles = Array.from({ length: WIDTH * HEIGHT }, (_, index) => (index % 5 === 0 ? 0 : 1));
  return { width: WIDTH, height: HEIGHT, tiles, map: "Earth", flags: [], labels: [], lat_top: 67.5, lon0: -180, deg_per_tile: 11.25 };
}

function citizen(id: number, x: number, y: number): CitizenSummary {
  return { id, x, y, occupation: "Farmer", goal: "Idle", health: 1, hunger: 0, energy: 1, age: 30, settlement: null, agent: false };
}

function settlement(id: number, x: number, y: number, parent: number | null): Settlement {
  return { id, name: `S${id}`, leader: null, rule: null, population: 10, food: 0, wood: 0, stone: 0, x, y, awareness: 0, factions: {}, culture: null, relations: [], policy: null, records: 0, library: [], parent } as unknown as Settlement;
}

function frame(tick: number, citizens: CitizenSummary[], events: CivEvent[] = [], settlements: Settlement[] = []): Frame {
  return { tick, day: 0, season: "Spring", year: 1, weather: "Clear", citizens, buildings: [], settlements, tile_changes: [], stats: {}, events, directives: [], shock: null, net_questions: [] } as unknown as Frame;
}

interface Fake extends TabletopSource {
  tier: TabletopTier;
  current: Frame | null;
  viewState: TabletopViewState;
  cosmosView: CosmosView;
  fire(): void;
}

function fakeSource(): Fake {
  const listeners = new Set<() => void>();
  const fake: Fake = {
    tier: "map",
    current: null,
    cosmosView: fixtureCosmos(3),
    viewState: {
      origin: false,
      speed: 16,
      playing: true,
      live: false,
      selectedId: null,
      following: false,
      organism: null,
      names: {},
      eons: true,
      eonsSpeed: 20,
      eonsReady: false,
      scaleView: "earth",
    },
    terrain: () => terrain(),
    frame: () => fake.current,
    originFrame: () => null,
    cosmos: () => fake.cosmosView,
    cosmosDetail: (): TabletopCosmos => ({
      view: fake.cosmosView,
      frame: fixtureGalaxyFrame(),
      bodies: fixtureBodies(),
      stars: fixtureStars(),
      preview: true,
      tier: fake.tier,
      playing: true,
      eonsSpeed: 20,
    }),
    view: () => fake.viewState,
    panels: () => ({}) as PanelInputs,
    onFrame: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    onPanels: () => () => undefined,
    fire: () => {
      for (const cb of listeners) cb();
    },
  };
  return fake;
}

describe("tier geometry", () => {
  it("puts latitude and longitude on the globe", () => {
    const north = latLonToGlobe(90, 0, 0.09);
    expect(north.y).toBeCloseTo(0.09, 9);
    const front = latLonToGlobe(0, 0, 0.09);
    expect(front.z).toBeCloseTo(0.09, 9);
    const east = latLonToGlobe(0, 90, 0.09);
    expect(east.x).toBeCloseTo(0.09, 9);
  });

  it("textures the globe from the terrain grid with the sphere's own UV layout", () => {
    const source = texelSourceOf(terrain());
    const { lat, lon } = tileLatLon(terrain(), 5, 3);
    expect(globeTexelTile(source, lat, lon)).toEqual({ x: 5, y: 3 });
    expect(globeTexelTile(source, 80, 0)).toBeNull();
    const back = sphereTexelLatLon(0.25, 0.5);
    expect(back.lat).toBeCloseTo(0, 9);
    expect(back.lon).toBeCloseTo(0, 9);
    const dir = latLonToGlobe(back.lat, back.lon, 1);
    expect(dir.z).toBeCloseTo(1, 9);
  });

  it("fits the orrery inside its radius with the Sun at the centre", () => {
    const bodies = fixtureBodies().bodies;
    const positions = orreryPositions(bodies, 0, 1);
    const sun = bodies.find((body) => body.kind === "Star");
    expect(positions.get(sun?.id ?? -1)).toEqual({ x: 0, y: 0 });
    for (const point of positions.values()) expect(Math.hypot(point.x, point.y)).toBeLessThanOrEqual(ORRERY_RADIUS_M + 1e-9);
  });

  it("fits every star of the galaxy on the 0.8 m disc", () => {
    const stars = fixtureStars();
    const radius = galaxyRadiusUnits(stars);
    for (let index = 0; index < stars.count; index += 1) {
      const point = galaxyPoint(stars.x[index] ?? 0, stars.y[index] ?? 0, radius);
      expect(Math.hypot(point.x, point.z)).toBeLessThanOrEqual(GALAXY_DIAMETER_M / 2 + 1e-6);
    }
  });

  it("leaves Types IV and V to the panels", () => {
    expect(panelsOnlyView("universe")).toBe(true);
    expect(panelsOnlyView("multiverse")).toBe(true);
    expect(panelsOnlyView("galaxy")).toBe(false);
  });
});

describe("diorama tiers", () => {
  it("follows the store's scale switcher", () => {
    const source = fakeSource();
    const diorama = TabletopDiorama.fromSource(source);
    if (!diorama) throw new Error("no diorama");
    diorama.update(16);
    expect(diorama.currentTier).toBe("map");
    expect(diorama.content.visible).toBe(true);
    source.tier = "orrery";
    diorama.update(16);
    expect(diorama.currentTier).toBe("orrery");
    expect(diorama.content.visible).toBe(false);
    expect(diorama.tierViews.orrery.group.visible).toBe(true);
    expect(diorama.tierViews.orrery.bodyCount).toBeGreaterThan(3);
    source.tier = "galaxy";
    source.cosmosView = { ...fixtureCosmos(3), system: { ...(fixtureCosmos(3).system as NonNullable<CosmosView["system"]>), swarm_share_milli: 500 } };
    diorama.update(16);
    expect(diorama.tierViews.orrery.group.visible).toBe(false);
    expect(diorama.tierViews.galaxy.group.visible).toBe(true);
    expect(diorama.tierViews.galaxy.starCount).toBe(fixtureStars().count);
    source.tier = "globe";
    diorama.update(16);
    expect(diorama.tierViews.globe.group.visible).toBe(true);
    diorama.dispose();
  });

  it("lets a manual tier stand until the store changes", () => {
    const source = fakeSource();
    const diorama = TabletopDiorama.fromSource(source);
    if (!diorama) throw new Error("no diorama");
    diorama.update(16);
    diorama.setTier("galaxy");
    diorama.update(16);
    expect(diorama.currentTier).toBe("galaxy");
    source.tier = "globe";
    diorama.update(16);
    expect(diorama.currentTier).toBe("globe");
    diorama.dispose();
  });

  it("shows the swarm as points in the orrery", () => {
    const source = fakeSource();
    source.tier = "orrery";
    source.cosmosView = { ...fixtureCosmos(3), system: { ...(fixtureCosmos(3).system as NonNullable<CosmosView["system"]>), swarm_share_milli: 500 } };
    const diorama = TabletopDiorama.fromSource(source);
    if (!diorama) throw new Error("no diorama");
    diorama.update(16);
    expect(diorama.tierViews.orrery.swarmCount).toBe(1000);
    diorama.dispose();
  });

  it("does not pick tiles while a tier view covers the map", () => {
    const source = fakeSource();
    const diorama = TabletopDiorama.fromSource(source);
    if (!diorama) throw new Error("no diorama");
    diorama.update(16);
    expect(diorama.pickPoint({ x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 })).not.toBeNull();
    source.tier = "galaxy";
    diorama.update(16);
    expect(diorama.pickPoint({ x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 })).toBeNull();
    diorama.dispose();
  });
});

describe("diorama hands and comfort", () => {
  it("clips and picks through a panned, turned and grown world", () => {
    const source = fakeSource();
    const diorama = TabletopDiorama.fromSource(source);
    if (!diorama) throw new Error("no diorama");
    diorama.jumpTransform({ scale: 2, x: 0.05, z: 0, yaw: 0 });
    diorama.update(16);
    expect(diorama.clippingActive).toBe(true);
    const hit = diorama.pickPoint({ x: 0.05, y: 1, z: 0 }, { x: 0, y: -1, z: 0 });
    expect(hit?.x).toBeCloseTo(WIDTH / 2, 1);
    expect(diorama.pickPoint({ x: 2, y: 1, z: 0 }, { x: 0, y: -1, z: 0 })).toBeNull();
    diorama.dispose();
  });

  it("measures a fingertip above the table and picks the tile below it", () => {
    const source = fakeSource();
    const diorama = TabletopDiorama.fromSource(source);
    if (!diorama) throw new Error("no diorama");
    diorama.update(16);
    const tip = new Vector3(0, 0.03, 0);
    expect(diorama.fingertipDistance(tip)).toBeGreaterThan(0.01);
    expect(diorama.fingertipDistance(tip)).toBeLessThan(0.03);
    expect(diorama.fingertipDistance(new Vector3(5, 0.01, 0))).toBe(Number.POSITIVE_INFINITY);
    expect(diorama.pickBelow(tip)?.tile).toEqual({ x: WIDTH / 2, y: HEIGHT / 2 });
    diorama.dispose();
  });

  it("lifts and tilts the table with a short ease", () => {
    const source = fakeSource();
    const diorama = TabletopDiorama.fromSource(source);
    if (!diorama) throw new Error("no diorama");
    diorama.setComfort({ lift: 0.5, tiltDeg: 40 });
    expect(diorama.comfortPose).toEqual({ lift: 0.3, tiltDeg: 20 });
    diorama.update(150);
    expect(diorama.stage.position.y).toBeGreaterThan(0.27);
    for (let frame = 0; frame < 40; frame += 1) diorama.update(14);
    expect(diorama.stage.position.y).toBeCloseTo(0.3, 9);
    expect(diorama.stage.rotation.x).toBeCloseTo((20 * Math.PI) / 180, 9);
    diorama.dispose();
  });
});

describe("settlement trails and flags", () => {
  it("shows trails instead of figures at Years speed and above", () => {
    const source = fakeSource();
    source.viewState = { ...source.viewState, speed: 64 };
    const diorama = TabletopDiorama.fromSource(source);
    if (!diorama) throw new Error("no diorama");
    const homes = [settlement(1, 4, 4, null), settlement(2, 10, 6, 1)];
    for (let step = 0; step < 6; step += 1) {
      source.current = frame(step, [citizen(1, 2 + step, 3), citizen(2, 8, 2 + step)], [], homes);
      source.fire();
      diorama.update(16);
    }
    expect(diorama.trailsVisible).toBe(true);
    expect(diorama.trailSegments).toBe(5 + 5 + 1);
    source.viewState = { ...source.viewState, speed: 16 };
    diorama.update(16);
    expect(diorama.trailsVisible).toBe(false);
    diorama.dispose();
  });

  it("raises a flag at the tile of a located tier 1 event, once", () => {
    const source = fakeSource();
    const diorama = TabletopDiorama.fromSource(source);
    if (!diorama) throw new Error("no diorama");
    const era = { id: 9, tick: 1, kind: "EraReached", text: "Bronze", citizens: [], x: 5, y: 5 } as CivEvent;
    const birth = { id: 10, tick: 1, kind: "Birth", text: "A baby", citizens: [], x: 6, y: 6 } as CivEvent;
    diorama.noteEvents([era, birth], 0);
    diorama.noteEvents([era], 10);
    expect(diorama.flagCount).toBe(1);
    expect(diorama.flashIntensity(160)).toBeGreaterThan(0);
    diorama.dispose();
  });

  it("raises a flag over 150 ms and lowers it at the end of its life", () => {
    expect(flagRise(0)).toBe(0);
    expect(flagRise(FLAG_RISE_MS / 2)).toBeCloseTo(0.5, 9);
    expect(flagRise(FLAG_RISE_MS * 3)).toBe(1);
    expect(flagRise(FLAG_LIFETIME_MS - FLAG_RISE_MS / 2)).toBeCloseTo(0.5, 9);
    expect(flagRise(FLAG_LIFETIME_MS)).toBe(0);
  });

  it("keeps the last eight points of each trail and restarts after a jump", () => {
    const trails = new TrailBuffer();
    for (let step = 0; step < 20; step += 1) trails.push(1, step, 0);
    expect(trails.points(1)).toBe(TRAIL_POINTS);
    trails.push(1, 19 + TRAIL_JUMP_TILES + 1, 0);
    expect(trails.points(1)).toBe(1);
    trails.push(2, 0, 0);
    trails.push(2, 0.1, 0);
    expect(trails.points(2)).toBe(1);
    trails.keepOnly(new Set([2]));
    expect(trails.size).toBe(1);
    const fades: number[] = [];
    trails.push(2, 1, 0);
    trails.push(2, 2, 0);
    trails.forEachSegment((segment) => fades.push(segment.fade));
    expect(fades).toEqual([0.5, 1]);
  });
});

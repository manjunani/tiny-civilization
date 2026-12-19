import type { Body } from "../cosmos/contract";
import { bodyPositions, fitScalePx, type Vec } from "../cosmos/orrery";
import type { ScaleView, TabletopTier } from "../cosmos/scale";
import type { TerrainView } from "../sim/types";
import type { Vec3Like } from "./layout";

export type DioramaTier = TabletopTier;

export const GLOBE_DIAMETER_M = 0.18;
export const GLOBE_LIFT_M = 0.16;
export const ORRERY_RADIUS_M = 0.3;
export const ORRERY_LIFT_M = 0.05;
export const ORRERY_VIRTUAL_PX = 800;
export const GALAXY_DIAMETER_M = 0.8;
export const GALAXY_LIFT_M = 0.08;
export const GALAXY_RADIUS_UNITS = 12_500;
export const TIER_EASE_MS = 150;

export function panelsOnlyView(view: ScaleView): boolean {
  return view === "universe" || view === "multiverse";
}

export function latLonToGlobe(latDeg: number, lonDeg: number, radius: number): Vec3Like {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  return { x: radius * Math.cos(lat) * Math.sin(lon), y: radius * Math.sin(lat), z: radius * Math.cos(lat) * Math.cos(lon) };
}

export function tileLatLon(terrain: Pick<TerrainView, "map" | "lat_top" | "lon0" | "deg_per_tile" | "width" | "height">, x: number, y: number): { lat: number; lon: number } {
  if (terrain.map === "Earth" && terrain.deg_per_tile > 0) {
    return { lat: terrain.lat_top - (y + 0.5) * terrain.deg_per_tile, lon: terrain.lon0 + (x + 0.5) * terrain.deg_per_tile };
  }
  const width = Math.max(1, terrain.width);
  const height = Math.max(1, terrain.height);
  return { lat: 60 - ((y + 0.5) / height) * 120, lon: -180 + ((x + 0.5) / width) * 360 };
}

export interface TexelSource {
  width: number;
  height: number;
  latTop: number;
  degPerTile: number;
  lon0: number;
}

export function sphereTexelLatLon(u: number, v: number): { lat: number; lon: number } {
  return { lat: -90 + v * 180, lon: wrapLongitude(u * 360 - 90) };
}

export function wrapLongitude(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

export function lightLevel(useMillidex: number): number {
  return Math.max(0, Math.min(1, (useMillidex - 9000) / 4000));
}

export const MAX_SIGNAL_LY = 60_000;

export function signalRadiusLy(turn: number, bornTurn: number, turnYears: number, speedMilliC: number): number {
  return Math.max(0, (turn - bornTurn) * turnYears * (speedMilliC / 1000));
}

export function globeTexelTile(source: TexelSource, lat: number, lon: number): { x: number; y: number } | null {
  const y = Math.floor((source.latTop - lat) / source.degPerTile);
  if (y < 0 || y >= source.height) return null;
  const eastward = ((((lon - source.lon0) % 360) + 360) % 360) / source.degPerTile;
  const x = Math.floor(eastward);
  if (x < 0 || x >= source.width) return null;
  return { x, y };
}

export function texelSourceOf(terrain: Pick<TerrainView, "map" | "lat_top" | "lon0" | "deg_per_tile" | "width" | "height">): TexelSource {
  if (terrain.map === "Earth" && terrain.deg_per_tile > 0) {
    return { width: terrain.width, height: terrain.height, latTop: terrain.lat_top, degPerTile: terrain.deg_per_tile, lon0: terrain.lon0 };
  }
  const width = Math.max(1, terrain.width);
  const height = Math.max(1, terrain.height);
  const degPerTile = 360 / width;
  return { width, height, latTop: Math.min(80, (height * degPerTile) / 2), degPerTile, lon0: -180 };
}

export function arcPoints(a: Vec3Like, b: Vec3Like, radius: number, segments: number, lift = 0.18): Vec3Like[] {
  const points: Vec3Like[] = [];
  const dot = (a.x * b.x + a.y * b.y + a.z * b.z) / (radius * radius);
  const angle = Math.acos(Math.min(1, Math.max(-1, dot)));
  for (let step = 0; step <= segments; step += 1) {
    const t = step / segments;
    let x: number;
    let y: number;
    let z: number;
    if (angle < 1e-6) {
      x = a.x;
      y = a.y;
      z = a.z;
    } else {
      const sin = Math.sin(angle);
      const wa = Math.sin((1 - t) * angle) / sin;
      const wb = Math.sin(t * angle) / sin;
      x = a.x * wa + b.x * wb;
      y = a.y * wa + b.y * wb;
      z = a.z * wa + b.z * wb;
    }
    const length = Math.hypot(x, y, z) || 1;
    const height = radius * (1 + lift * Math.sin(Math.PI * t) * Math.min(1, angle));
    points.push({ x: (x / length) * height, y: (y / length) * height, z: (z / length) * height });
  }
  return points;
}

export function orreryMetersPerPx(bodies: readonly Body[], radiusM: number = ORRERY_RADIUS_M): { scalePx: number; metersPerPx: number } {
  const scalePx = fitScalePx(bodies, ORRERY_VIRTUAL_PX, ORRERY_VIRTUAL_PX, 40);
  return { scalePx, metersPerPx: radiusM / (ORRERY_VIRTUAL_PX / 2) };
}

export function orreryPositions(bodies: readonly Body[], turn: number, turnYears: number, radiusM: number = ORRERY_RADIUS_M): Map<number, Vec> {
  const { scalePx, metersPerPx } = orreryMetersPerPx(bodies, radiusM);
  const positions = bodyPositions(bodies, turn, turnYears, scalePx);
  const meters = new Map<number, Vec>();
  for (const [id, point] of positions) meters.set(id, { x: point.x * metersPerPx, y: point.y * metersPerPx });
  return meters;
}

export function galaxyRadiusUnits(stars: { count: number; x: ArrayLike<number>; y: ArrayLike<number> }): number {
  let widest = 0;
  for (let index = 0; index < stars.count; index += 1) widest = Math.max(widest, Math.hypot(stars.x[index] ?? 0, stars.y[index] ?? 0));
  return widest > 0 ? widest : GALAXY_RADIUS_UNITS;
}

export function galaxyPoint(starX: number, starY: number, radiusUnits: number = GALAXY_RADIUS_UNITS, diameterM: number = GALAXY_DIAMETER_M): { x: number; z: number } {
  const scale = diameterM / 2 / radiusUnits;
  return { x: starX * scale, z: starY * scale };
}

export function galaxyMetersPerLy(radiusUnits: number = GALAXY_RADIUS_UNITS, unitLy = 4, diameterM: number = GALAXY_DIAMETER_M): number {
  return diameterM / 2 / radiusUnits / unitLy;
}

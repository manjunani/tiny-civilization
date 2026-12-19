import { SEASONS, type Season, type TerrainView } from "../sim/types";
import { latitudeAt } from "./geo";
import { TILE_PX } from "./palette";

export const FALLBACK_LATITUDE = 45;
export const TICKS_PER_DAY = 24;

const NORTH_WINTER_PEAK = 0.875;
const NORTH_DRY_PEAK = 0;
const SNOW_LINE_SUMMER = 74;
const SNOW_LINE_WINTER = 34;
const SNOW_EDGE_DEGREES = 12;
const TROPIC_BLEND_FROM = 18;
const TROPIC_BLEND_TO = 29;

export function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function wrapPhase(phase: number): number {
  if (!Number.isFinite(phase)) return 0;
  const wrapped = phase % 1;
  return wrapped < 0 ? wrapped + 1 : wrapped;
}

export function yearPhase(season: string | null | undefined, tick: number, ticksPerYear: number): number {
  const index = SEASONS.indexOf(season as Season);
  const seasonIndex = index < 0 ? 0 : index;
  if (!(ticksPerYear > 0) || !Number.isFinite(tick)) return (seasonIndex + 0.5) / 4;
  const seasonLength = Math.max(Math.floor(ticksPerYear / 4), 24);
  const intoYear = ((tick % ticksPerYear) + ticksPerYear) % ticksPerYear;
  const derived = Math.floor(intoYear / seasonLength) % 4;
  const within = derived === seasonIndex ? (intoYear % seasonLength) / seasonLength : 0.5;
  return (seasonIndex + within) / 4;
}

export function originYearPhase(tick: number, seasonTicks: number): number {
  if (!(seasonTicks > 0) || !Number.isFinite(tick)) return 0;
  return wrapPhase(tick / (seasonTicks * 4));
}

export function seasonAtPhase(phase: number): Season {
  return SEASONS[Math.floor(wrapPhase(phase) * 4) % 4] as Season;
}

function hemispherePhase(phase: number, latitude: number): number {
  return wrapPhase(latitude < 0 ? phase + 0.5 : phase);
}

export function coldness(phase: number, latitude: number): number {
  const local = hemispherePhase(phase, latitude);
  return (1 + Math.cos(2 * Math.PI * (local - NORTH_WINTER_PEAK))) / 2;
}

export function dryness(phase: number, latitude: number): number {
  const local = hemispherePhase(phase, latitude);
  const strength = smoothstep(3, 12, Math.abs(latitude));
  return strength * ((1 + Math.cos(2 * Math.PI * (local - NORTH_DRY_PEAK))) / 2);
}

export function snowLine(phase: number, latitude: number): number {
  return SNOW_LINE_SUMMER - (SNOW_LINE_SUMMER - SNOW_LINE_WINTER) * coldness(phase, latitude);
}

export function winterWeight(latitude: number | null, phase: number): number {
  const lat = latitude ?? FALLBACK_LATITUDE;
  const abs = Math.abs(lat);
  const snow = Math.min(1, Math.max(0, (abs - snowLine(phase, lat)) / SNOW_EDGE_DEGREES + 0.5));
  const dry = dryness(phase, lat);
  const towardTemperate = smoothstep(TROPIC_BLEND_FROM, TROPIC_BLEND_TO, abs);
  return Math.min(1, Math.max(0, dry * (1 - towardTemperate) + snow * towardTemperate));
}

export function seasonMask(rows: number, latitudeOfRow: (row: number) => number | null, phase: number): Uint8Array {
  const mask = new Uint8Array(Math.max(0, rows));
  for (let row = 0; row < mask.length; row += 1) mask[row] = Math.round(winterWeight(latitudeOfRow(row), phase) * 255);
  return mask;
}

export function daysPerYear(ticksPerYear: number): number {
  return Math.max(4, Math.round(ticksPerYear / TICKS_PER_DAY));
}

export function maskStep(phase: number, stepsPerYear: number): number {
  return Math.floor(wrapPhase(phase) * stepsPerYear);
}

export function phaseOfStep(step: number, stepsPerYear: number): number {
  return (step + 0.5) / stepsPerYear;
}

export function viewLatitude(
  camera: { y: number; zoom: number },
  viewHeight: number,
  terrain: Pick<TerrainView, "map" | "lat_top" | "deg_per_tile" | "height"> | null,
): number | null {
  if (!terrain || !(camera.zoom > 0) || !(viewHeight > 0)) return null;
  const row = Math.floor((viewHeight / 2 - camera.y) / camera.zoom / TILE_PX);
  return latitudeAt(terrain, Math.min(terrain.height - 1, Math.max(0, row)));
}

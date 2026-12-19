export type Lod = "far" | "mid" | "near";

export const NEAR_DISTANCE_M = 0.45;
export const MID_DISTANCE_M = 0.9;
export const LOD_HYSTERESIS_M = 0.04;
export const FIGURE_SPEED_LIMIT = 64;

export interface LodStyle {
  figureHeight: number;
  walk: boolean;
  buildings: boolean;
  nameTags: boolean;
  bonds: boolean;
  organismDots: boolean;
  density: boolean;
  buildingScale: number;
}

export const LOD_STYLES: Readonly<Record<Lod, LodStyle>> = {
  far: { figureHeight: 0.006, walk: false, buildings: false, nameTags: false, bonds: false, organismDots: false, density: true, buildingScale: 0.8 },
  mid: { figureHeight: 0.006, walk: false, buildings: true, nameTags: false, bonds: false, organismDots: true, density: false, buildingScale: 1 },
  near: { figureHeight: 0.01, walk: true, buildings: true, nameTags: true, bonds: true, organismDots: true, density: false, buildingScale: 1.25 },
};

function rank(lod: Lod): number {
  return lod === "near" ? 0 : lod === "mid" ? 1 : 2;
}

export function chooseLod(distance: number, current: Lod | null = null, allowNear = true): Lod {
  if (!Number.isFinite(distance)) return "far";
  const margin = current === null ? 0 : LOD_HYSTERESIS_M;
  const nearEdge = NEAR_DISTANCE_M + (current === "near" ? margin : -margin);
  const midEdge = MID_DISTANCE_M + (current !== null && rank(current) <= 1 ? margin : -margin);
  let chosen: Lod = "far";
  if (distance < nearEdge) chosen = "near";
  else if (distance < midEdge) chosen = "mid";
  if (!allowNear && chosen === "near") return "mid";
  return chosen;
}

export function figuresVisible(speed: number, playing: boolean, origin: boolean): boolean {
  if (origin) return false;
  return !playing || speed < FIGURE_SPEED_LIMIT;
}

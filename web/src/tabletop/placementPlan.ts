import type { Vec3Like } from "./layout";

export const TABLE_MIN_HEIGHT_M = 0.5;
export const TABLE_MAX_HEIGHT_M = 1.1;
export const TABLE_MAX_DISTANCE_M = 2;
export const TABLE_MIN_AREA_M2 = 0.08;
export const MANUAL_HEIGHT_M = 0.75;
export const MANUAL_AHEAD_M = 0.6;
export const PLANE_WAIT_MS = 2500;
export const HIT_TEST_WAIT_MS = 6000;

export interface PlaneCandidate<T = unknown> {
  ref: T;
  orientation: "horizontal" | "vertical";
  label: string | null;
  height: number;
  width: number;
  depth: number;
  area: number;
  distance: number;
}

export interface PolygonExtent {
  width: number;
  depth: number;
  area: number;
  centerX: number;
  centerZ: number;
}

export function polygonExtent(points: readonly { x: number; z: number }[]): PolygonExtent {
  if (points.length === 0) return { width: 0, depth: 0, area: 0, centerX: 0, centerZ: 0 };
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  let twiceArea = 0;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index] as { x: number; z: number };
    const b = points[(index + 1) % points.length] as { x: number; z: number };
    minX = Math.min(minX, a.x);
    maxX = Math.max(maxX, a.x);
    minZ = Math.min(minZ, a.z);
    maxZ = Math.max(maxZ, a.z);
    twiceArea += a.x * b.z - b.x * a.z;
  }
  return { width: maxX - minX, depth: maxZ - minZ, area: Math.abs(twiceArea) / 2, centerX: (minX + maxX) / 2, centerZ: (minZ + maxZ) / 2 };
}

function isTableLabel(label: string | null): boolean {
  return label !== null && label.toLowerCase() === "table";
}

export function choosePlane<T>(candidates: readonly PlaneCandidate<T>[]): PlaneCandidate<T> | null {
  const horizontal = candidates.filter((plane) => plane.orientation === "horizontal" && plane.area >= TABLE_MIN_AREA_M2);
  const labelled = horizontal.filter((plane) => isTableLabel(plane.label));
  if (labelled.length > 0) return labelled.reduce((best, plane) => (plane.distance < best.distance ? plane : best));
  let best: PlaneCandidate<T> | null = null;
  for (const plane of horizontal) {
    if (plane.height < TABLE_MIN_HEIGHT_M || plane.height > TABLE_MAX_HEIGHT_M) continue;
    if (plane.distance > TABLE_MAX_DISTANCE_M) continue;
    if (!best || plane.area > best.area) best = plane;
  }
  return best;
}

export type PlacementRung = "planes" | "hitTest" | "manual";

export interface PlacementCapabilities {
  planes: boolean;
  hitTest: boolean;
}

export interface PlacementProgress {
  elapsedMs: number;
  planeFound: boolean;
  hitSeen: boolean;
}

export function placementRung(capabilities: PlacementCapabilities, progress: PlacementProgress): PlacementRung {
  if (capabilities.planes && (progress.planeFound || progress.elapsedMs < PLANE_WAIT_MS)) return "planes";
  const hitDeadline = (capabilities.planes ? PLANE_WAIT_MS : 0) + HIT_TEST_WAIT_MS;
  if (capabilities.hitTest && (progress.hitSeen || progress.elapsedMs < hitDeadline)) return "hitTest";
  return "manual";
}

export function yawOfForward(forward: Vec3Like): number {
  return Math.atan2(-forward.x, -forward.z);
}

export function facingYaw(from: Vec3Like, toward: Vec3Like): number {
  const dx = toward.x - from.x;
  const dz = toward.z - from.z;
  if (dx * dx + dz * dz < 1e-10) return 0;
  return Math.atan2(dx, dz);
}

export function manualPosition(head: Vec3Like, headYaw: number): Vec3Like {
  return {
    x: head.x - Math.sin(headYaw) * MANUAL_AHEAD_M,
    y: MANUAL_HEIGHT_M,
    z: head.z - Math.cos(headYaw) * MANUAL_AHEAD_M,
  };
}

export function wrapAngle(angle: number): number {
  const full = Math.PI * 2;
  let wrapped = (angle + Math.PI) % full;
  if (wrapped < 0) wrapped += full;
  return wrapped - Math.PI;
}

export interface SnappedYaw {
  yaw: number;
  swapped: boolean;
}

export function snapYawToPlane(planeYaw: number, facing: number): SnappedYaw {
  let best: SnappedYaw = { yaw: wrapAngle(planeYaw), swapped: false };
  let bestGap = Number.POSITIVE_INFINITY;
  for (let quarter = 0; quarter < 4; quarter += 1) {
    const yaw = wrapAngle(planeYaw + (quarter * Math.PI) / 2);
    const gap = Math.abs(wrapAngle(yaw - facing));
    if (gap < bestGap - 1e-9) {
      bestGap = gap;
      best = { yaw, swapped: quarter % 2 === 1 };
    }
  }
  return best;
}

import { wrapAngle } from "./placementPlan";

export const MIN_WORLD_SCALE = 0.5;
export const MAX_WORLD_SCALE = 4;
export const TRANSFORM_EASE_MS = 150;
export const MIN_HAND_SPAN_M = 0.03;
export const TABLE_REACH_MARGIN_M = 0.15;

export interface WorldTransform {
  scale: number;
  x: number;
  z: number;
  yaw: number;
}

export interface PlanePoint {
  x: number;
  z: number;
}

export interface TableRect {
  halfWidth: number;
  halfDepth: number;
}

export const IDENTITY_TRANSFORM: WorldTransform = { scale: 1, x: 0, z: 0, yaw: 0 };

export function withinTableReach(rect: TableRect, point: PlanePoint, margin: number = TABLE_REACH_MARGIN_M): boolean {
  return Math.abs(point.x) <= rect.halfWidth + margin && Math.abs(point.z) <= rect.halfDepth + margin;
}

export function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.min(MAX_WORLD_SCALE, Math.max(MIN_WORLD_SCALE, scale));
}

export function fromWorld(transform: WorldTransform, point: PlanePoint): PlanePoint {
  const cos = Math.cos(transform.yaw);
  const sin = Math.sin(transform.yaw);
  const rx = point.x * cos + point.z * sin;
  const rz = -point.x * sin + point.z * cos;
  return { x: transform.x + transform.scale * rx, z: transform.z + transform.scale * rz };
}

export function toWorld(transform: WorldTransform, point: PlanePoint): PlanePoint {
  const cos = Math.cos(transform.yaw);
  const sin = Math.sin(transform.yaw);
  const dx = (point.x - transform.x) / transform.scale;
  const dz = (point.z - transform.z) / transform.scale;
  return { x: dx * cos - dz * sin, z: dx * sin + dz * cos };
}

function withPivot(transform: Omit<WorldTransform, "x" | "z">, world: PlanePoint, at: PlanePoint): WorldTransform {
  const placed = fromWorld({ ...transform, x: 0, z: 0 }, world);
  return { ...transform, x: at.x - placed.x, z: at.z - placed.z };
}

export function clampTransform(transform: WorldTransform, rect: TableRect): WorldTransform {
  const scale = clampScale(transform.scale);
  const yaw = wrapAngle(Number.isFinite(transform.yaw) ? transform.yaw : 0);
  const base = { scale, yaw, x: Number.isFinite(transform.x) ? transform.x : 0, z: Number.isFinite(transform.z) ? transform.z : 0 };
  const center = toWorld(base, { x: 0, z: 0 });
  const clamped = {
    x: Math.min(rect.halfWidth, Math.max(-rect.halfWidth, center.x)),
    z: Math.min(rect.halfDepth, Math.max(-rect.halfDepth, center.z)),
  };
  if (clamped.x === center.x && clamped.z === center.z) return base;
  return withPivot({ scale, yaw }, clamped, { x: 0, z: 0 });
}

function angleOf(dx: number, dz: number): number {
  return Math.atan2(-dz, dx);
}

export function twoHandTransform(
  start: WorldTransform,
  a0: PlanePoint,
  b0: PlanePoint,
  a1: PlanePoint,
  b1: PlanePoint,
  rect: TableRect,
): WorldTransform {
  const span0 = Math.hypot(b0.x - a0.x, b0.z - a0.z);
  const span1 = Math.hypot(b1.x - a1.x, b1.z - a1.z);
  if (span0 < MIN_HAND_SPAN_M || span1 < MIN_HAND_SPAN_M) return start;
  const scale = clampScale(start.scale * (span1 / span0));
  const yaw = start.yaw + wrapAngle(angleOf(b1.x - a1.x, b1.z - a1.z) - angleOf(b0.x - a0.x, b0.z - a0.z));
  const mid0 = { x: (a0.x + b0.x) / 2, z: (a0.z + b0.z) / 2 };
  const mid1 = { x: (a1.x + b1.x) / 2, z: (a1.z + b1.z) / 2 };
  const anchor = toWorld(start, mid0);
  return clampTransform(withPivot({ scale, yaw }, anchor, mid1), rect);
}

export function scaleAbout(transform: WorldTransform, factor: number, pivot: PlanePoint, rect: TableRect): WorldTransform {
  const anchor = toWorld(transform, pivot);
  return clampTransform(withPivot({ scale: clampScale(transform.scale * factor), yaw: transform.yaw }, anchor, pivot), rect);
}

export function panBy(transform: WorldTransform, dx: number, dz: number, rect: TableRect): WorldTransform {
  return clampTransform({ ...transform, x: transform.x + dx, z: transform.z + dz }, rect);
}

export function easeFactor(dtMs: number, easeMs: number = TRANSFORM_EASE_MS): number {
  if (!(dtMs > 0)) return 0;
  if (!(easeMs > 0)) return 1;
  return 1 - Math.exp((-3 * dtMs) / easeMs);
}

export function easeTransform(current: WorldTransform, target: WorldTransform, dtMs: number, easeMs: number = TRANSFORM_EASE_MS): WorldTransform {
  const k = easeFactor(dtMs, easeMs);
  const next = {
    scale: current.scale + (target.scale - current.scale) * k,
    x: current.x + (target.x - current.x) * k,
    z: current.z + (target.z - current.z) * k,
    yaw: current.yaw + wrapAngle(target.yaw - current.yaw) * k,
  };
  const settled =
    Math.abs(next.scale - target.scale) < 1e-4 &&
    Math.abs(next.x - target.x) < 1e-5 &&
    Math.abs(next.z - target.z) < 1e-5 &&
    Math.abs(wrapAngle(next.yaw - target.yaw)) < 1e-4;
  return settled ? { ...target } : next;
}

export function sameTransform(a: WorldTransform, b: WorldTransform): boolean {
  return a.scale === b.scale && a.x === b.x && a.z === b.z && a.yaw === b.yaw;
}

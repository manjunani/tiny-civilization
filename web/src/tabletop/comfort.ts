import { easeFactor } from "./worldTransform";

export const LIFT_MAX_M = 0.3;
export const LIFT_STEP_M = 0.1;
export const TILT_MAX_DEG = 20;
export const TILT_STEP_DEG = 10;
export const COMFORT_EASE_MS = 150;

export const FINGERTIP_TOUCH_M = 0.015;
export const FINGERTIP_RELEASE_M = 0.03;

export const MAX_FLASH_HZ = 3;
export const MIN_FLASH_GAP_MS = 1000 / MAX_FLASH_HZ;
export const FLASH_MS = 320;
export const MAX_FLASH_INTENSITY = 0.35;

export interface ComfortPose {
  lift: number;
  tiltDeg: number;
}

export const NEUTRAL_COMFORT: ComfortPose = { lift: 0, tiltDeg: 0 };

export function clampLift(lift: number): number {
  if (!Number.isFinite(lift)) return 0;
  return Math.min(LIFT_MAX_M, Math.max(0, lift));
}

export function clampTilt(tiltDeg: number): number {
  if (!Number.isFinite(tiltDeg)) return 0;
  return Math.min(TILT_MAX_DEG, Math.max(0, tiltDeg));
}

function nextStep(current: number, step: number, max: number): number {
  const index = Math.round(current / step) + 1;
  const next = index * step;
  return next > max + 1e-9 ? 0 : Math.min(max, next);
}

export function nextLift(current: number): number {
  return nextStep(clampLift(current), LIFT_STEP_M, LIFT_MAX_M);
}

export function nextTilt(current: number): number {
  return nextStep(clampTilt(current), TILT_STEP_DEG, TILT_MAX_DEG);
}

export function easeComfort(current: ComfortPose, target: ComfortPose, dtMs: number): ComfortPose {
  const k = easeFactor(dtMs, COMFORT_EASE_MS);
  const lift = current.lift + (target.lift - current.lift) * k;
  const tiltDeg = current.tiltDeg + (target.tiltDeg - current.tiltDeg) * k;
  return {
    lift: Math.abs(lift - target.lift) < 1e-5 ? target.lift : lift,
    tiltDeg: Math.abs(tiltDeg - target.tiltDeg) < 1e-3 ? target.tiltDeg : tiltDeg,
  };
}

export class FingertipTap {
  private armed = true;

  update(distance: number): boolean {
    if (!Number.isFinite(distance)) {
      this.armed = true;
      return false;
    }
    if (this.armed && distance <= FINGERTIP_TOUCH_M) {
      this.armed = false;
      return true;
    }
    if (!this.armed && distance >= FINGERTIP_RELEASE_M) this.armed = true;
    return false;
  }

  reset(): void {
    this.armed = true;
  }
}

export class FlashLimiter {
  private startedAt = Number.NEGATIVE_INFINITY;
  private peak = 0;

  trigger(now: number, strength = 1): boolean {
    if (now - this.startedAt < MIN_FLASH_GAP_MS) return false;
    this.startedAt = now;
    this.peak = Math.min(MAX_FLASH_INTENSITY, Math.max(0, strength) * MAX_FLASH_INTENSITY);
    return true;
  }

  intensity(now: number): number {
    const t = (now - this.startedAt) / FLASH_MS;
    if (!(t >= 0) || t >= 1) return 0;
    return this.peak * Math.sin(Math.PI * t);
  }

  reset(): void {
    this.startedAt = Number.NEGATIVE_INFINITY;
    this.peak = 0;
  }
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface PinchStep {
  factor: number;
  centerX: number;
  centerY: number;
  panX: number;
  panY: number;
}

export const TOUCH_TARGET_PX = 44;
const MIN_PINCH_SPAN_PX = 8;

function midpoint(a: ScreenPoint, b: ScreenPoint): ScreenPoint {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function span(a: ScreenPoint, b: ScreenPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function pinchStep(fromA: ScreenPoint, fromB: ScreenPoint, toA: ScreenPoint, toB: ScreenPoint): PinchStep {
  const before = midpoint(fromA, fromB);
  const after = midpoint(toA, toB);
  const fromSpan = span(fromA, fromB);
  const toSpan = span(toA, toB);
  const factor = fromSpan < MIN_PINCH_SPAN_PX || toSpan < MIN_PINCH_SPAN_PX ? 1 : toSpan / fromSpan;
  return { factor, centerX: before.x, centerY: before.y, panX: after.x - before.x, panY: after.y - before.y };
}

export function pickRadiusFor(pointerType: string, mouseRadius: number): number {
  return pointerType === "touch" || pointerType === "pen" ? Math.max(mouseRadius, TOUCH_TARGET_PX / 2) : mouseRadius;
}

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

export function applyPinch(camera: CameraState, step: PinchStep, minZoom: number, maxZoom: number): CameraState {
  const zoom = Math.min(maxZoom, Math.max(minZoom, camera.zoom * step.factor));
  const ratio = zoom / camera.zoom;
  return {
    zoom,
    x: step.centerX - (step.centerX - camera.x) * ratio + step.panX,
    y: step.centerY - (step.centerY - camera.y) * ratio + step.panY,
  };
}

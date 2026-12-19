import type { CameraLike, ViewSize } from "./geo";

export interface WorldPx {
  width: number;
  height: number;
}

export function wrapValue(value: number, period: number): number {
  if (!(period > 0) || !Number.isFinite(value)) return value;
  const wrapped = value % period;
  return wrapped < 0 ? wrapped + period : wrapped;
}

export function fillZoom(view: ViewSize, world: WorldPx, wraps: boolean): number {
  if (!(world.width > 0) || !(world.height > 0) || !(view.width > 0) || !(view.height > 0)) return 1;
  const heightFill = view.height / world.height;
  if (wraps) return heightFill;
  return Math.max(view.width / world.width, heightFill);
}

export function wrapCopies(cameraX: number, scaledWorldWidth: number, viewWidth: number): number[] {
  if (!(scaledWorldWidth > 0) || !Number.isFinite(cameraX)) return [0];
  const first = -Math.ceil(cameraX / scaledWorldWidth);
  const offsets: number[] = [];
  for (let k = first; cameraX + k * scaledWorldWidth < viewWidth; k += 1) {
    offsets.push(k * scaledWorldWidth);
    if (offsets.length > 64) break;
  }
  return offsets.length > 0 ? offsets : [0];
}

export function nearestCopyX(screenX: number, scaledWorldWidth: number, viewWidth: number): number {
  if (!(scaledWorldWidth > 0) || !Number.isFinite(screenX)) return screenX;
  return screenX - Math.round((screenX - viewWidth / 2) / scaledWorldWidth) * scaledWorldWidth;
}

export function centerWorldX(camera: CameraLike, viewWidth: number): number {
  return (viewWidth / 2 - camera.x) / camera.zoom;
}

export function normalizeWrappedCamera(camera: CameraLike, viewWidth: number, worldWidth: number): CameraLike {
  if (!(worldWidth > 0) || !(camera.zoom > 0)) return camera;
  const center = wrapValue(centerWorldX(camera, viewWidth), worldWidth);
  return { zoom: camera.zoom, x: viewWidth / 2 - center * camera.zoom, y: camera.y };
}

export function shortestWrapTarget(from: CameraLike, to: CameraLike, viewWidth: number, worldWidth: number): CameraLike {
  if (!(worldWidth > 0) || !(from.zoom > 0) || !(to.zoom > 0)) return to;
  const fromCenter = centerWorldX(from, viewWidth);
  const toCenter = centerWorldX(to, viewWidth);
  const shifted = toCenter + Math.round((fromCenter - toCenter) / worldWidth) * worldWidth;
  return { zoom: to.zoom, x: viewWidth / 2 - shifted * to.zoom, y: to.y };
}

function clampAxis(position: number, viewLength: number, scaledLength: number): number {
  if (scaledLength <= viewLength) return (viewLength - scaledLength) / 2;
  return Math.min(0, Math.max(viewLength - scaledLength, position));
}

export function coverClamp(camera: CameraLike, view: ViewSize, world: WorldPx, wraps: boolean): CameraLike {
  const y = clampAxis(camera.y, view.height, world.height * camera.zoom);
  if (wraps) return normalizeWrappedCamera({ ...camera, y }, view.width, world.width);
  return { zoom: camera.zoom, x: clampAxis(camera.x, view.width, world.width * camera.zoom), y };
}

export function viewCoverage(camera: CameraLike, view: ViewSize, world: WorldPx, wraps: boolean): number {
  if (!(view.width > 0) || !(view.height > 0)) return 0;
  const top = Math.max(0, camera.y);
  const bottom = Math.min(view.height, camera.y + world.height * camera.zoom);
  const covered = Math.max(0, bottom - top);
  if (wraps) return covered / view.height;
  const left = Math.max(0, camera.x);
  const right = Math.min(view.width, camera.x + world.width * camera.zoom);
  return (Math.max(0, right - left) * covered) / (view.width * view.height);
}

export function visibleTileSpan(
  camera: CameraLike,
  view: ViewSize,
  tilePx: number,
  worldTilesWide: number,
  wraps: boolean,
  margin = 0,
): { left: number; right: number; top: number; bottom: number } {
  const scale = camera.zoom * tilePx;
  let left = Math.floor(-camera.x / scale) - margin;
  let right = Math.ceil((view.width - camera.x) / scale) + margin;
  if (wraps && (left < 0 || right >= worldTilesWide)) {
    left = Number.NEGATIVE_INFINITY;
    right = Number.POSITIVE_INFINITY;
  }
  return {
    left,
    right,
    top: Math.floor(-camera.y / scale) - margin,
    bottom: Math.ceil((view.height - camera.y) / scale) + margin,
  };
}

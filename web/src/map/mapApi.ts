export interface MapControls {
  panBy(dx: number, dy: number): void;
  zoomBy(factor: number): void;
  fitWorld(smooth?: boolean): void;
  flyToOrigin(smooth?: boolean): void;
  centerOnTile(x: number, y: number, smooth?: boolean): void;
  viewSize(): { width: number; height: number };
  screenPointOfTile(x: number, y: number): { x: number; y: number } | null;
  guidePoint(): { x: number; y: number } | null;
  citizenScreenPoint(id: number): { x: number; y: number } | null;
  captureFrame(draw: (canvas: HTMLCanvasElement) => void): boolean;
  centerTile(): { x: number; y: number } | null;
}

let lastManualMoveAt = Number.NEGATIVE_INFINITY;

export function markManualMove(now: number = performance.now()): void {
  lastManualMoveAt = now;
}

export function lastManualMove(): number {
  return lastManualMoveAt;
}

export interface CameraView {
  x: number;
  y: number;
  zoom: number;
}

let current: MapControls | null = null;
const cameraListeners = new Set<(camera: CameraView) => void>();

export function onCameraMove(listener: (camera: CameraView) => void): () => void {
  cameraListeners.add(listener);
  return () => {
    cameraListeners.delete(listener);
  };
}

export function emitCameraMove(camera: CameraView): void {
  for (const listener of cameraListeners) listener(camera);
}

export function registerMapControls(controls: MapControls): void {
  current = controls;
}

export function releaseMapControls(controls: MapControls): void {
  if (current === controls) current = null;
}

export const mapApi = {
  panBy(dx: number, dy: number): void {
    current?.panBy(dx, dy);
  },
  zoomBy(factor: number): void {
    current?.zoomBy(factor);
  },
  fitWorld(smooth = true): void {
    current?.fitWorld(smooth);
  },
  flyToOrigin(smooth = true): void {
    current?.flyToOrigin(smooth);
  },
  centerOnTile(x: number, y: number, smooth = true): void {
    current?.centerOnTile(x, y, smooth);
  },
  viewSize(): { width: number; height: number } {
    return current?.viewSize() ?? { width: 1, height: 1 };
  },
  screenPointOfTile(x: number, y: number): { x: number; y: number } | null {
    return current?.screenPointOfTile(x, y) ?? null;
  },
  guidePoint(): { x: number; y: number } | null {
    return current?.guidePoint() ?? null;
  },
  citizenScreenPoint(id: number): { x: number; y: number } | null {
    return current?.citizenScreenPoint(id) ?? null;
  },
  captureFrame(draw: (canvas: HTMLCanvasElement) => void): boolean {
    return current?.captureFrame(draw) ?? false;
  },
  centerTile(): { x: number; y: number } | null {
    return current?.centerTile() ?? null;
  },
};

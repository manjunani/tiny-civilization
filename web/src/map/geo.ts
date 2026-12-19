import type { CivEvent, Frame, GeoLabel, GeoLabelKind, TerrainView } from "../sim/types";
import { nearestCopyX } from "./camera";

export const CHUNK_TILES = 64;

export interface ChunkRect {
  cx: number;
  cy: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function chunkGrid(width: number, height: number, size: number = CHUNK_TILES): { columns: number; rows: number } {
  return { columns: Math.ceil(Math.max(0, width) / size), rows: Math.ceil(Math.max(0, height) / size) };
}

export function chunkOf(x: number, y: number, size: number = CHUNK_TILES): { cx: number; cy: number } {
  return { cx: Math.floor(x / size), cy: Math.floor(y / size) };
}

export function chunkIndex(x: number, y: number, width: number, size: number = CHUNK_TILES): number {
  const { columns } = chunkGrid(width, 1, size);
  const { cx, cy } = chunkOf(x, y, size);
  return cy * columns + cx;
}

export function chunkRects(width: number, height: number, size: number = CHUNK_TILES): ChunkRect[] {
  const { columns, rows } = chunkGrid(width, height, size);
  const rects: ChunkRect[] = [];
  for (let cy = 0; cy < rows; cy += 1) {
    for (let cx = 0; cx < columns; cx += 1) {
      const x = cx * size;
      const y = cy * size;
      rects.push({ cx, cy, x, y, width: Math.min(size, width - x), height: Math.min(size, height - y) });
    }
  }
  return rects;
}

export function latitudeAt(terrain: Pick<TerrainView, "map" | "lat_top" | "deg_per_tile">, y: number): number | null {
  if (terrain.map !== "Earth" || terrain.deg_per_tile <= 0) return null;
  return terrain.lat_top - (y + 0.5) * terrain.deg_per_tile;
}

export type ZoomTier = "far" | "mid" | "near";

export const MID_TILE_PX = 7;
export const NEAR_TILE_PX = 20;

export function zoomTier(screenTilePx: number): ZoomTier {
  if (screenTilePx >= NEAR_TILE_PX) return "near";
  if (screenTilePx >= MID_TILE_PX) return "mid";
  return "far";
}

const BIG_KINDS: ReadonlySet<GeoLabelKind> = new Set(["Ocean", "Sea", "Region", "Desert", "Mountains"]);

export function geoLabelVisible(kind: GeoLabelKind, tier: ZoomTier): boolean {
  if (BIG_KINDS.has(kind)) return tier !== "near";
  return tier === "mid";
}

export function settlementLabelsVisible(tier: ZoomTier): boolean {
  return tier !== "far";
}

export function citizenNamesVisible(tier: ZoomTier): boolean {
  return tier === "near";
}

export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface CameraLike {
  x: number;
  y: number;
  zoom: number;
}

export function worldToScreen(camera: CameraLike, worldX: number, worldY: number): { x: number; y: number } {
  return { x: worldX * camera.zoom + camera.x, y: worldY * camera.zoom + camera.y };
}

export function onScreen(point: { x: number; y: number }, view: ScreenRect, margin = 0): boolean {
  return point.x >= view.left - margin && point.x <= view.right + margin && point.y >= view.top - margin && point.y <= view.bottom + margin;
}

export function wrappedWorldToScreen(
  camera: CameraLike,
  worldX: number,
  worldY: number,
  scaledWrapWidth: number,
  viewWidth: number,
): { x: number; y: number } {
  const point = worldToScreen(camera, worldX, worldY);
  return { x: nearestCopyX(point.x, scaledWrapWidth, viewWidth), y: point.y };
}

export function visibleGeoLabels(
  labels: readonly GeoLabel[],
  camera: CameraLike,
  tilePx: number,
  view: ScreenRect,
  scaledWrapWidth = 0,
): GeoLabel[] {
  const tier = zoomTier(tilePx * camera.zoom);
  const result: GeoLabel[] = [];
  for (const label of labels) {
    if (!geoLabelVisible(label.kind, tier)) continue;
    const point = wrappedWorldToScreen(camera, (label.x + 0.5) * tilePx, (label.y + 0.5) * tilePx, scaledWrapWidth, view.right - view.left);
    if (!onScreen(point, view, 80)) continue;
    if (tier === "far" && label.kind !== "Ocean" && label.radius * tilePx * camera.zoom < 18) continue;
    result.push(label);
  }
  return result;
}

export function revealAround(mask: Uint8Array, width: number, height: number, x: number, y: number, radius: number): boolean {
  let changed = false;
  const r2 = radius * radius;
  const minY = Math.max(0, Math.floor(y - radius));
  const maxY = Math.min(height - 1, Math.ceil(y + radius));
  const minX = Math.max(0, Math.floor(x - radius));
  const maxX = Math.min(width - 1, Math.ceil(x + radius));
  for (let ty = minY; ty <= maxY; ty += 1) {
    for (let tx = minX; tx <= maxX; tx += 1) {
      const dx = tx - x;
      const dy = ty - y;
      if (dx * dx + dy * dy > r2) continue;
      const index = ty * width + tx;
      if (mask[index] === 0) {
        mask[index] = 1;
        changed = true;
      }
    }
  }
  return changed;
}

export function containZoom(viewWidth: number, viewHeight: number, worldWidth: number, worldHeight: number): number {
  if (worldWidth <= 0 || worldHeight <= 0) return 1;
  return Math.min(viewWidth / worldWidth, viewHeight / worldHeight);
}

export function clampCamera(
  camera: CameraLike,
  viewWidth: number,
  viewHeight: number,
  worldWidth: number,
  worldHeight: number,
  keepPx = 120,
): CameraLike {
  const scaledWidth = worldWidth * camera.zoom;
  const scaledHeight = worldHeight * camera.zoom;
  const keepX = Math.min(keepPx, scaledWidth);
  const keepY = Math.min(keepPx, scaledHeight);
  const minX = keepX - scaledWidth;
  const maxX = viewWidth - keepX;
  const minY = keepY - scaledHeight;
  const maxY = viewHeight - keepY;
  return {
    zoom: camera.zoom,
    x: Math.min(maxX, Math.max(minX, camera.x)),
    y: Math.min(maxY, Math.max(minY, camera.y)),
  };
}

export function isMapCenter(terrain: Pick<TerrainView, "width" | "height">, x: number, y: number): boolean {
  return Math.abs(x - Math.floor(terrain.width / 2)) <= 1 && Math.abs(y - Math.floor(terrain.height / 2)) <= 1;
}

export function populationCenter(frame: Pick<Frame, "citizens" | "settlements">): { x: number; y: number } | null {
  let largest = null as Frame["settlements"][number] | null;
  for (const settlement of frame.settlements) {
    if (!largest || settlement.population > largest.population) largest = settlement;
  }
  if (largest) return { x: largest.x, y: largest.y };
  if (frame.citizens.length === 0) return null;
  let sumX = 0;
  let sumY = 0;
  for (const citizen of frame.citizens) {
    sumX += citizen.x;
    sumY += citizen.y;
  }
  return { x: Math.round(sumX / frame.citizens.length), y: Math.round(sumY / frame.citizens.length) };
}

export function eventFocus(
  event: CivEvent,
  frame: Pick<Frame, "citizens" | "settlements"> | null,
  terrain: Pick<TerrainView, "width" | "height"> | null,
): { x: number; y: number } {
  const citizenId = event.citizens[0];
  if (frame && citizenId !== undefined) {
    const citizen = frame.citizens.find((entry) => entry.id === citizenId);
    if (citizen) return { x: citizen.x, y: citizen.y };
  }
  if (frame && terrain && isMapCenter(terrain, event.x, event.y)) {
    const center = populationCenter(frame);
    if (center) return center;
  }
  return { x: event.x, y: event.y };
}

export interface ViewSize {
  width: number;
  height: number;
}

export const MIN_VIEW_PX = 2;

export function usableView(view: ViewSize): boolean {
  return Number.isFinite(view.width) && Number.isFinite(view.height) && view.width >= MIN_VIEW_PX && view.height >= MIN_VIEW_PX;
}

export function resizeCamera(camera: CameraLike, oldView: ViewSize, newView: ViewSize, oldFit: number, newFit: number): CameraLike {
  if (!usableView(newView) || !usableView(oldView)) return camera;
  if (!(oldFit > 0) || !(newFit > 0) || !(camera.zoom > 0) || !Number.isFinite(camera.zoom)) return camera;
  const centerWorldX = (oldView.width / 2 - camera.x) / camera.zoom;
  const centerWorldY = (oldView.height / 2 - camera.y) / camera.zoom;
  const zoom = camera.zoom * (newFit / oldFit);
  return { zoom, x: newView.width / 2 - centerWorldX * zoom, y: newView.height / 2 - centerWorldY * zoom };
}

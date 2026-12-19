export const EARTH_TABLE_WIDTH_M = 0.96;
export const EARTH_TABLE_DEPTH_M = 0.36;
export const ISLAND_TABLE_SIDE_M = 0.5;
export const SURFACE_MARGIN_M = 0.04;
export const MIN_TABLE_WIDTH_M = 0.24;
export const SLAB_HEIGHT_M = 0.012;
export const REFERENCE_TILE_M = EARTH_TABLE_WIDTH_M / 256;

export interface TableLayout {
  tilesX: number;
  tilesY: number;
  width: number;
  depth: number;
  tile: number;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface TilePoint {
  x: number;
  y: number;
}

export interface LocalPoint {
  x: number;
  z: number;
}

export function layoutFor(tilesX: number, tilesY: number, isEarth: boolean): TableLayout {
  const columns = Math.max(1, Math.floor(tilesX));
  const rows = Math.max(1, Math.floor(tilesY));
  if (isEarth) {
    const tile = Math.min(EARTH_TABLE_WIDTH_M / columns, EARTH_TABLE_DEPTH_M / rows);
    return { tilesX: columns, tilesY: rows, width: tile * columns, depth: tile * rows, tile };
  }
  const tile = ISLAND_TABLE_SIDE_M / Math.max(columns, rows);
  return { tilesX: columns, tilesY: rows, width: tile * columns, depth: tile * rows, tile };
}

export function fitLayoutToSurface(layout: TableLayout, surfaceWidth: number, surfaceDepth: number, margin = SURFACE_MARGIN_M): TableLayout {
  const usableWidth = Math.max(0, surfaceWidth - margin * 2);
  const usableDepth = Math.max(0, surfaceDepth - margin * 2);
  const shrink = Math.min(1, usableWidth / layout.width, usableDepth / layout.depth);
  const floor = MIN_TABLE_WIDTH_M / layout.width;
  const factor = Math.min(1, Math.max(floor, Number.isFinite(shrink) ? shrink : 1));
  if (factor >= 1) return layout;
  const tile = layout.tile * factor;
  return { ...layout, tile, width: tile * layout.tilesX, depth: tile * layout.tilesY };
}

export function tileToLocal(layout: TableLayout, x: number, y: number): LocalPoint {
  return {
    x: (x + 0.5) * layout.tile - layout.width / 2,
    z: (y + 0.5) * layout.tile - layout.depth / 2,
  };
}

export function continuousToLocal(layout: TableLayout, x: number, y: number): LocalPoint {
  return { x: x * layout.tile - layout.width / 2, z: y * layout.tile - layout.depth / 2 };
}

export function localToTile(layout: TableLayout, x: number, z: number): TilePoint | null {
  const tx = Math.floor((x + layout.width / 2) / layout.tile);
  const ty = Math.floor((z + layout.depth / 2) / layout.tile);
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return null;
  if (tx < 0 || ty < 0 || tx >= layout.tilesX || ty >= layout.tilesY) return null;
  return { x: tx, y: ty };
}

export function insideTable(layout: TableLayout, x: number, z: number): boolean {
  return Math.abs(x) <= layout.width / 2 && Math.abs(z) <= layout.depth / 2;
}

export function rayPlaneHit(origin: Vec3Like, direction: Vec3Like, planeY: number): LocalPoint | null {
  if (Math.abs(direction.y) < 1e-6) return null;
  const t = (planeY - origin.y) / direction.y;
  if (!(t > 0) || !Number.isFinite(t)) return null;
  return { x: origin.x + direction.x * t, z: origin.z + direction.z * t };
}

export function rayToTile(layout: TableLayout, origin: Vec3Like, direction: Vec3Like, planeY: number): TilePoint | null {
  const hit = rayPlaneHit(origin, direction, planeY);
  return hit ? localToTile(layout, hit.x, hit.z) : null;
}

export function distanceToTable(layout: TableLayout, point: Vec3Like, surfaceY = 0): number {
  const dx = Math.max(0, Math.abs(point.x) - layout.width / 2);
  const dz = Math.max(0, Math.abs(point.z) - layout.depth / 2);
  const dy = point.y - surfaceY;
  return Math.hypot(dx, dy, dz);
}

export function reliefScale(layout: TableLayout): number {
  return Math.min(2, Math.max(1, layout.tile / REFERENCE_TILE_M));
}

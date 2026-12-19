import { hueColor } from "../origin/body";
import { ORGANISM_FLAGS, ORIGIN_SUB, type OrganismColumns } from "../origin/types";
import { continuousToLocal, type TableLayout } from "./layout";

export const ORGANISM_SNAP_TILES = 2;
export const MIN_ORGANISM_DIAMETER_M = 0.0008;
export const BOND_LINK_TILES = 1.5;

export interface PackedOrganisms {
  capacity: number;
  count: number;
  prev: Float32Array;
  next: Float32Array;
  color: Float32Array;
  size: Float32Array;
  species: Int32Array;
}

export type HeightAt = (tileX: number, tileY: number) => number;

const HUE_TABLE = (() => {
  const table = new Float32Array(256 * 3);
  for (let hue = 0; hue < 256; hue += 1) {
    const rgb = hueColor(hue, 0.78, 0.6);
    table[hue * 3] = ((rgb >> 16) & 0xff) / 255;
    table[hue * 3 + 1] = ((rgb >> 8) & 0xff) / 255;
    table[hue * 3 + 2] = (rgb & 0xff) / 255;
  }
  return table;
})();

export function emptyPacked(capacity: number): PackedOrganisms {
  const size = Math.max(1, Math.ceil(capacity));
  return {
    capacity: size,
    count: 0,
    prev: new Float32Array(size * 3),
    next: new Float32Array(size * 3),
    color: new Float32Array(size * 3),
    size: new Float32Array(size),
    species: new Int32Array(size).fill(-1),
  };
}

export function growCapacity(current: number, needed: number): number {
  let capacity = Math.max(1, current);
  while (capacity < needed) capacity *= 2;
  return capacity;
}

function grown(packed: PackedOrganisms, needed: number): PackedOrganisms {
  if (needed <= packed.capacity) return packed;
  const next = emptyPacked(growCapacity(packed.capacity, needed));
  next.prev.set(packed.prev);
  next.next.set(packed.next);
  next.color.set(packed.color);
  next.size.set(packed.size);
  next.species.set(packed.species);
  next.count = packed.count;
  return next;
}

export function organismDiameter(layout: TableLayout, sizeByte: number, sub: number = ORIGIN_SUB): number {
  const cell = layout.tile / sub;
  return Math.max(MIN_ORGANISM_DIAMETER_M, cell * (0.8 + (Math.min(255, Math.max(0, sizeByte)) / 255) * 1.6));
}

export function packOrganisms(
  previous: PackedOrganisms,
  columns: OrganismColumns,
  count: number,
  layout: TableLayout,
  heightAt: HeightAt,
  sub: number = ORIGIN_SUB,
): PackedOrganisms {
  const packed = grown(previous, count);
  const oldCount = packed.count;
  const snap = ORGANISM_SNAP_TILES * layout.tile;
  const snapSquared = snap * snap;
  for (let index = 0; index < count; index += 1) {
    const at = index * 3;
    const latticeX = columns.x[index] ?? 0;
    const latticeY = columns.y[index] ?? 0;
    const species = columns.species[index] ?? 0;
    const local = continuousToLocal(layout, (latticeX + 0.5) / sub, (latticeY + 0.5) / sub);
    const height = heightAt(Math.floor(latticeX / sub), Math.floor(latticeY / sub));
    const oldX = packed.next[at] as number;
    const oldY = packed.next[at + 1] as number;
    const oldZ = packed.next[at + 2] as number;
    const dx = local.x - oldX;
    const dz = local.z - oldZ;
    const continues = index < oldCount && packed.species[index] === species && dx * dx + dz * dz <= snapSquared;
    if (continues) {
      packed.prev[at] = oldX;
      packed.prev[at + 1] = oldY;
      packed.prev[at + 2] = oldZ;
    } else {
      packed.prev[at] = local.x;
      packed.prev[at + 1] = height;
      packed.prev[at + 2] = local.z;
    }
    packed.next[at] = local.x;
    packed.next[at + 1] = height;
    packed.next[at + 2] = local.z;
    const hue = (columns.hue[index] ?? 0) * 3;
    packed.color[at] = HUE_TABLE[hue] as number;
    packed.color[at + 1] = HUE_TABLE[hue + 1] as number;
    packed.color[at + 2] = HUE_TABLE[hue + 2] as number;
    packed.size[index] = organismDiameter(layout, columns.size[index] ?? 0, sub);
    packed.species[index] = species;
  }
  for (let index = count; index < oldCount; index += 1) packed.species[index] = -1;
  packed.count = count;
  return packed;
}

export function bondSegments(
  columns: Pick<OrganismColumns, "colony" | "flags">,
  count: number,
  packed: Pick<PackedOrganisms, "next">,
  layout: TableLayout,
  out: Float32Array,
): number {
  const members: number[] = [];
  for (let index = 0; index < count; index += 1) {
    if ((columns.colony[index] ?? 0) === 0) continue;
    if (((columns.flags[index] ?? 0) & ORGANISM_FLAGS.bonded) === 0) continue;
    members.push(index);
  }
  members.sort((a, b) => (columns.colony[a] ?? 0) - (columns.colony[b] ?? 0) || a - b);
  const limit = Math.floor(out.length / 6);
  const reach = BOND_LINK_TILES * layout.tile;
  const reachSquared = reach * reach;
  let segments = 0;
  for (let cursor = 1; cursor < members.length && segments < limit; cursor += 1) {
    const a = members[cursor - 1] as number;
    const b = members[cursor] as number;
    if (columns.colony[a] !== columns.colony[b]) continue;
    const ax = packed.next[a * 3] as number;
    const ay = packed.next[a * 3 + 1] as number;
    const az = packed.next[a * 3 + 2] as number;
    const bx = packed.next[b * 3] as number;
    const by = packed.next[b * 3 + 1] as number;
    const bz = packed.next[b * 3 + 2] as number;
    if ((ax - bx) * (ax - bx) + (az - bz) * (az - bz) > reachSquared) continue;
    out.set([ax, ay, az, bx, by, bz], segments * 6);
    segments += 1;
  }
  return segments;
}

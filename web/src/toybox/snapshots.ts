import { OCCUPATIONS, type Frame, type TileChange } from "../sim/types";

export const CITIZEN_STRIDE = 5;
export const MAX_SNAPSHOT_CITIZENS = 512;
export const MAX_SNAPSHOT_SETTLEMENTS = 64;
export const FLAG_AGENT = 1;
export const FLAG_DORMANT = 2;
const UNKNOWN_OCCUPATION = 255;
const SETTLEMENT_BYTES = 96;
const SNAPSHOT_OVERHEAD = 96;

export interface ReelSettlement {
  name: string;
  x: number;
  y: number;
  population: number;
}

export interface ReelSnapshot {
  tick: number;
  year: number;
  era: string;
  population: number;
  citizens: Float32Array;
  settlements: ReelSettlement[];
}

export interface ReelClip {
  tiles: Uint8Array;
  frames: ReelSnapshot[];
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function compactFrame(frame: Frame): ReelSnapshot {
  const citizens = frame.citizens.slice(0, MAX_SNAPSHOT_CITIZENS);
  const packed = new Float32Array(citizens.length * CITIZEN_STRIDE);
  citizens.forEach((citizen, index) => {
    const offset = index * CITIZEN_STRIDE;
    const occupation = OCCUPATIONS.indexOf(citizen.occupation);
    packed[offset] = finite(citizen.id);
    packed[offset + 1] = finite(citizen.x);
    packed[offset + 2] = finite(citizen.y);
    packed[offset + 3] = occupation < 0 ? UNKNOWN_OCCUPATION : occupation;
    packed[offset + 4] = (citizen.agent ? FLAG_AGENT : 0) | (citizen.dormant ? FLAG_DORMANT : 0);
  });
  return {
    tick: finite(frame.tick),
    year: finite(frame.year, 1),
    era: String(frame.stats?.era ?? "Stone").slice(0, 24),
    population: finite(frame.stats?.population, citizens.length),
    citizens: packed,
    settlements: frame.settlements.slice(0, MAX_SNAPSHOT_SETTLEMENTS).map((settlement) => ({
      name: String(settlement.name ?? "").slice(0, 40),
      x: finite(settlement.x),
      y: finite(settlement.y),
      population: finite(settlement.population),
    })),
  };
}

export function snapshotBytes(snapshot: ReelSnapshot): number {
  return snapshot.citizens.byteLength + snapshot.settlements.length * SETTLEMENT_BYTES + SNAPSHOT_OVERHEAD;
}

export function occupationOf(code: number): (typeof OCCUPATIONS)[number] | null {
  return OCCUPATIONS[code] ?? null;
}

export interface RingLimits {
  maxSnapshots: number;
  maxBytes: number;
  minGapTicks: number;
  maxChanges: number;
}

export const DEFAULT_RING_LIMITS: RingLimits = {
  maxSnapshots: 1200,
  maxBytes: 6 * 1024 * 1024,
  minGapTicks: 6,
  maxChanges: 60_000,
};

interface RingEntry {
  snapshot: ReelSnapshot;
  changes: Int32Array;
}

export interface RingSpan {
  fromTick: number;
  toTick: number;
}

export class SnapshotRing {
  private width = 0;
  private height = 0;
  private tiles: Uint8Array | null = null;
  private entries: RingEntry[] = [];
  private pending: number[] = [];
  private bytes = 0;
  private changeCount = 0;

  constructor(private limits: RingLimits = DEFAULT_RING_LIMITS) {}

  configure(limits: RingLimits): void {
    this.limits = limits;
    this.evict();
  }

  currentTiles(): Uint8Array | null {
    return this.tiles ? this.tiles.slice() : null;
  }

  setTerrain(width: number, height: number, tiles: readonly number[]): void {
    this.width = Math.max(0, Math.floor(width));
    this.height = Math.max(0, Math.floor(height));
    const area = this.width * this.height;
    this.tiles = new Uint8Array(area);
    for (let index = 0; index < area; index += 1) this.tiles[index] = finite(tiles[index]) & 0xff;
    this.clear();
  }

  clear(): void {
    this.entries = [];
    this.pending = [];
    this.bytes = 0;
    this.changeCount = 0;
  }

  reset(): void {
    this.clear();
    this.tiles = null;
    this.width = 0;
    this.height = 0;
  }

  size(): number {
    return this.entries.length;
  }

  byteSize(): number {
    return this.bytes + this.pending.length * 4;
  }

  dimensions(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  span(): RingSpan | null {
    const first = this.entries[0];
    const last = this.entries[this.entries.length - 1];
    return first && last ? { fromTick: first.snapshot.tick, toTick: last.snapshot.tick } : null;
  }

  snapshots(): readonly ReelSnapshot[] {
    return this.entries.map((entry) => entry.snapshot);
  }

  private applyChanges(changes: readonly TileChange[]): void {
    const tiles = this.tiles;
    if (!tiles) return;
    for (const change of changes) {
      const x = Math.floor(finite(change.x, -1));
      const y = Math.floor(finite(change.y, -1));
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) continue;
      const index = y * this.width + x;
      const to = finite(change.kind) & 0xff;
      const from = tiles[index] as number;
      if (from === to) continue;
      tiles[index] = to;
      this.pending.push(index, from, to);
    }
    if (this.changeCount + this.pending.length / 3 > this.limits.maxChanges) {
      this.entries = [];
      this.bytes = 0;
      this.changeCount = 0;
      this.pending = [];
    }
  }

  observe(frame: Frame): void {
    if (!this.tiles) return;
    const last = this.entries[this.entries.length - 1];
    if (last && frame.tick < last.snapshot.tick) this.clear();
    this.applyChanges(Array.isArray(frame.tile_changes) ? frame.tile_changes : []);
    const newest = this.entries[this.entries.length - 1];
    if (newest && frame.tick - newest.snapshot.tick < this.limits.minGapTicks) return;
    const snapshot = compactFrame(frame);
    const changes = Int32Array.from(this.pending);
    this.pending = [];
    this.entries.push({ snapshot, changes });
    this.bytes += snapshotBytes(snapshot) + changes.byteLength;
    this.changeCount += changes.length / 3;
    this.evict();
  }

  private evict(): void {
    while (
      this.entries.length > 1 &&
      (this.entries.length > this.limits.maxSnapshots || this.bytes > this.limits.maxBytes || this.changeCount > this.limits.maxChanges)
    ) {
      const dropped = this.entries.shift() as RingEntry;
      this.bytes -= snapshotBytes(dropped.snapshot) + dropped.changes.byteLength;
      this.changeCount -= dropped.changes.length / 3;
      const oldest = this.entries[0];
      if (oldest && oldest.changes.length > 0) {
        this.bytes -= oldest.changes.byteLength;
        this.changeCount -= oldest.changes.length / 3;
        oldest.changes = new Int32Array(0);
      }
    }
  }

  tilesAt(index: number): Uint8Array | null {
    if (!this.tiles || index < 0 || index >= this.entries.length) return null;
    const copy = this.tiles.slice();
    const undo = (changes: ArrayLike<number>) => {
      for (let offset = changes.length - 3; offset >= 0; offset -= 3) copy[changes[offset] as number] = changes[offset + 1] as number;
    };
    undo(this.pending);
    for (let entry = this.entries.length - 1; entry > index; entry -= 1) undo((this.entries[entry] as RingEntry).changes);
    return copy;
  }

  nearestIndex(tick: number): number {
    let best = -1;
    let bestGap = Number.POSITIVE_INFINITY;
    this.entries.forEach((entry, index) => {
      const gap = Math.abs(entry.snapshot.tick - tick);
      if (gap < bestGap) {
        best = index;
        bestGap = gap;
      }
    });
    return best;
  }

  clip(tick: number, lead: number, tail: number, tolerance: number, maxFrames = 24): ReelClip | null {
    const centre = this.nearestIndex(tick);
    if (centre < 0) return null;
    const centreEntry = this.entries[centre] as RingEntry;
    if (Math.abs(centreEntry.snapshot.tick - tick) > tolerance) return null;
    const inWindow = this.entries.filter((entry) => entry.snapshot.tick >= tick - lead && entry.snapshot.tick <= tick + tail).map((entry) => entry.snapshot);
    const frames = inWindow.length > 0 ? thin(inWindow, maxFrames) : [centreEntry.snapshot];
    const tiles = this.tilesAt(centre);
    return tiles ? { tiles, frames } : null;
  }
}

export function thin<T>(items: readonly T[], max: number): T[] {
  if (items.length <= max || max <= 0) return items.slice();
  if (max === 1) return [items[Math.floor(items.length / 2)] as T];
  const step = (items.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, index) => items[Math.round(index * step)] as T);
}

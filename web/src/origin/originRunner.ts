import { countSpecies, summarizeTiles } from "./aggregate";
import { columnBuffers, decodeOriginFrame } from "./frameCodec";
import { normalizeOrganismDetail, normalizeOriginTree } from "./normalize";
import type { OriginSource } from "./source";
import { ORIGIN_TILES_X, ORIGIN_TILES_Y, type FieldKind, type OriginFrameView, type OriginWorkerToMain } from "./types";

export const EPOCHS_TICKS_PER_SECOND = 2000;
const FAST_FRAME_MS = 100;
const NORMAL_FRAME_MS = 50;
const TREE_MIN_MS = 1000;
const TREE_MAX_MS = 4000;
const FIELD_MIN_MS = 1000;
const STEP_CHUNK = 64;

export type OriginPost = (message: OriginWorkerToMain, transfer?: Transferable[]) => void;

function frameTransfer(frame: OriginFrameView): ArrayBuffer[] {
  return [
    ...columnBuffers(frame),
    frame.tiles.density.buffer as ArrayBuffer,
    frame.tiles.dominantHue.buffer as ArrayBuffer,
    frame.tiles.dominantSpecies.buffer as ArrayBuffer,
    frame.counts.species.buffer as ArrayBuffer,
    frame.counts.count.buffer as ArrayBuffer,
  ];
}

export class OriginRunner {
  private lastFrameAt = Number.NEGATIVE_INFINITY;
  private lastTreeAt = Number.NEGATIVE_INFINITY;
  private lastTreeKey = "";
  private lastFieldAt = Number.NEGATIVE_INFINITY;
  private fieldKind: FieldKind | null = null;
  private fieldDirty = false;
  private ticksPerSecond = 256;
  tick = 0;

  constructor(
    readonly source: OriginSource,
    private readonly post: OriginPost,
  ) {}

  setSpeed(ticksPerSecond: number): void {
    this.ticksPerSecond = ticksPerSecond;
  }

  runFor(ticks: number, budgetMs: number): number {
    const started = performance.now();
    let done = 0;
    while (done < ticks) {
      const chunk = Math.min(STEP_CHUNK, ticks - done);
      this.source.step(chunk);
      done += chunk;
      if (performance.now() - started >= budgetMs) break;
    }
    return done;
  }

  frameDue(now: number): boolean {
    const interval = this.ticksPerSecond >= EPOCHS_TICKS_PER_SECOND ? FAST_FRAME_MS : NORMAL_FRAME_MS;
    return now - this.lastFrameAt >= interval - 1;
  }

  publish(now: number): void {
    const decoded = decodeOriginFrame(this.source.frame());
    this.tick = decoded.tick;
    const frame: OriginFrameView = {
      ...decoded,
      tiles: summarizeTiles(decoded, decoded.count, ORIGIN_TILES_X, ORIGIN_TILES_Y),
      counts: countSpecies(decoded, decoded.count),
    };
    this.post({ type: "originFrame", frame }, frameTransfer(frame));
    this.lastFrameAt = now;
    if (decoded.tail.fieldsDirty) this.fieldDirty = true;
    const treeKey = `${decoded.tail.stats.species_total}:${decoded.tail.stats.species_alive}`;
    const treeAge = now - this.lastTreeAt;
    if ((treeKey !== this.lastTreeKey && treeAge >= TREE_MIN_MS) || treeAge >= TREE_MAX_MS) {
      this.lastTreeKey = treeKey;
      this.publishTree(now);
    }
    if (this.fieldKind && this.fieldDirty && now - this.lastFieldAt >= FIELD_MIN_MS) this.publishField(now);
  }

  publishTree(now: number): void {
    this.lastTreeAt = now;
    this.post({ type: "originTree", tree: normalizeOriginTree(this.source.tree()) });
  }

  setFieldKind(kind: FieldKind | null, now: number): void {
    this.fieldKind = kind;
    if (kind) this.publishField(now);
  }

  private publishField(now: number): void {
    const kind = this.fieldKind;
    if (!kind) return;
    const data = this.source.fields(kind);
    this.lastFieldAt = now;
    this.fieldDirty = false;
    if (data.length < ORIGIN_TILES_X * ORIGIN_TILES_Y) return;
    const copy = data.slice(0, ORIGIN_TILES_X * ORIGIN_TILES_Y);
    this.post({ type: "originField", field: { kind, width: ORIGIN_TILES_X, height: ORIGIN_TILES_Y, data: copy } }, [copy.buffer as ArrayBuffer]);
  }

  inspect(requestId: number, x: number, y: number): void {
    this.post({ type: "originInspect", requestId, detail: normalizeOrganismDetail(this.source.inspect(x, y)) });
  }
}

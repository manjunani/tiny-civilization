import { loadCivModule, type CivModule } from "../sim/civModule";
import { normalizeFrame, normalizeTerrain } from "../sim/normalize";
import type { CommandLogEntry, Config, Frame } from "../sim/types";
import { captureTicks, REEL_CHUNK_TICKS, REEL_LEAD_TICKS, REEL_MAX_TICKS, REEL_TAIL_TICKS, type ReelReply, type ReelRequest } from "./reelContract";
import { compactFrame, type ReelClip, type ReelSnapshot } from "./snapshots";

interface ReelScope {
  postMessage(message: ReelReply, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<ReelRequest>) => void) | null;
  location: { href: string };
}

const scope = self as unknown as ReelScope;
let civ: Promise<CivModule> | null = null;

function ready(): Promise<CivModule> {
  civ ??= loadCivModule(scope.location.href).catch((error: unknown) => {
    civ = null;
    throw error;
  });
  return civ;
}

function initWithFallback(module: CivModule, config: Config): void {
  try {
    module.init(config);
  } catch (error) {
    if (config.map !== "Earth") throw error;
    module.init({ ...config, map: "Island", start: null, width: 96, height: 64 });
  }
}

function yieldToEvents(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

class Resim {
  private tick = 0;
  private readonly changed = new Map<number, number>();

  constructor(
    private readonly module: CivModule,
    private readonly mode: Config["mode"],
    private readonly width: number,
    private readonly height: number,
  ) {}

  read(): Frame {
    const frame = normalizeFrame(this.module.frame(), this.mode);
    this.tick = frame.tick;
    for (const change of frame.tile_changes) {
      if (change.x < 0 || change.y < 0 || change.x >= this.width || change.y >= this.height) continue;
      this.changed.set(Math.floor(change.y) * this.width + Math.floor(change.x), change.kind & 0xff);
    }
    return frame;
  }

  current(): number {
    return this.tick;
  }

  async advance(target: number, onChunk: () => void): Promise<void> {
    while (this.tick < target) {
      const chunk = Math.min(target - this.tick, REEL_CHUNK_TICKS);
      this.module.step(chunk);
      const before = this.tick;
      this.read();
      if (this.tick <= before) this.tick = before + chunk;
      onChunk();
      await yieldToEvents();
    }
  }

  tiles(base: Uint8Array): Uint8Array {
    const copy = base.slice();
    for (const [index, kind] of this.changed) copy[index] = kind;
    return copy;
  }
}

async function run(request: ReelRequest): Promise<void> {
  const { runId } = request;
  const module = await ready();
  initWithFallback(module, request.config);
  const terrain = normalizeTerrain(module.terrain());
  const base = Uint8Array.from(terrain.tiles.map((kind) => kind & 0xff));
  const resim = new Resim(module, request.config.mode, terrain.width, terrain.height);
  resim.read();
  const moments = request.moments.map((tick) => Math.min(REEL_MAX_TICKS, Math.max(0, Math.floor(tick))));
  const ticks = captureTicks(moments);
  const commands = request.log
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.tick <= REEL_MAX_TICKS)
    .sort((a, b) => a.entry.tick - b.entry.tick || a.index - b.index)
    .map(({ entry }) => entry);
  const finalTick = Math.max(1, ...ticks);
  const captured = new Map<number, ReelSnapshot>();
  const tilesAt = new Map<number, Uint8Array>();
  const momentTicks = new Set(moments);
  let commandIndex = 0;
  const report = () => scope.postMessage({ type: "progress", runId, fraction: Math.min(1, resim.current() / finalTick) });
  const nextCommand = (): CommandLogEntry | null => commands[commandIndex] ?? null;

  for (const tick of ticks) {
    for (let entry = nextCommand(); entry && entry.tick <= tick; entry = nextCommand()) {
      await resim.advance(entry.tick, report);
      module.command(entry.command);
      commandIndex += 1;
    }
    await resim.advance(tick, report);
    const frame = resim.read();
    captured.set(tick, compactFrame(frame));
    if (momentTicks.has(tick)) tilesAt.set(tick, resim.tiles(base));
  }

  const clips: (ReelClip | null)[] = moments.map((moment) => {
    const tiles = tilesAt.get(moment);
    if (!tiles) return null;
    const frames = Array.from(captured.entries())
      .filter(([tick]) => tick >= moment - REEL_LEAD_TICKS && tick <= moment + REEL_TAIL_TICKS)
      .sort((a, b) => a[0] - b[0])
      .map(([, snapshot]) => snapshot);
    return { tiles, frames };
  });
  const transfer = Array.from(new Set(clips.flatMap((clip) => (clip ? [clip.tiles.buffer as ArrayBuffer] : []))));
  scope.postMessage({ type: "progress", runId, fraction: 1 });
  scope.postMessage({ type: "clips", runId, terrain: { width: terrain.width, height: terrain.height, map: terrain.map }, clips }, transfer);
}

scope.onmessage = (event) => {
  const request = event.data;
  if (request.type !== "reel") return;
  run(request).catch((error: unknown) => {
    scope.postMessage({ type: "error", runId: request.runId, message: error instanceof Error ? error.message : String(error) });
  });
};

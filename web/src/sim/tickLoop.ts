import type { CosmosMainToWorker } from "../cosmos/contract";
import { CosmosRunner } from "../cosmos/runner";
import { createCosmosSource } from "../cosmos/source";
import { OriginRunner } from "../origin/originRunner";
import type { StoryMainToWorker } from "../story/contract";
import { StoryRunner, storyUnavailable } from "../story/runner";
import { createPreviewOriginSource } from "../origin/preview/previewSource";
import { WasmOriginSource, wasmHasOrigin, type OriginSource } from "../origin/source";
import type { FieldKind, OriginConfig } from "../origin/types";
import { FrameEncoder } from "./frameWire";
import { mergeFrames } from "./merge";
import type { CivModule } from "./civModule";
import { normalizeFrame, normalizeTerrain } from "./normalize";
import type {
  Capsule,
  Command,
  CommandLogEntry,
  Config,
  ForkSlot,
  Frame,
  MainToWorker,
  TerrainView,
  WorkerToMain,
} from "./types";

const FRAME_INTERVAL_MS = 1000 / 30;
const MIN_POST_INTERVAL_MS = FRAME_INTERVAL_MS;
const MAX_POST_INTERVAL_MS = 1000;
const ACK_TIMEOUT_MS = 1000;
const READ_EVERY_TICKS = 96;
const MAX_TICKS_PER_LOOP = 512;
const MAX_LOOP_GAP_MS = 250;
const REPLAY_CHUNK_TICKS = 2048;
const MAX_REPLAY_TICKS = 200_000;
const FORK_CHUNK_TICKS = 1024;
const MAX_FORK_RUN_TICKS = 200_000;
const ORIGIN_STEP_BUDGET_MS = 24;
const ORIGIN_MAX_CARRY_SECONDS = 0.25;

function replayLimitNotice(untilTick: number | null, skippedCommands: number): string {
  const limit = MAX_REPLAY_TICKS.toLocaleString("en-US");
  const parts = [`Replays stop at tick ${limit}.`];
  if (untilTick !== null && untilTick > MAX_REPLAY_TICKS) {
    parts.push(`This link asked for tick ${untilTick.toLocaleString("en-US")}, so it stops early.`);
  }
  if (skippedCommands > 0) {
    parts.push(`${skippedCommands} command${skippedCommands === 1 ? "" : "s"} after that tick ${skippedCommands === 1 ? "was" : "were"} skipped.`);
  }
  return parts.join(" ");
}

function islandFallback(config: Config): Config {
  return { ...config, map: "Island", start: null, width: 96, height: 64 };
}

function initWithFallback(civ: CivModule, config: Config): Config {
  try {
    civ.init(config);
    return config;
  } catch (error) {
    if (config.map !== "Earth") throw error;
    const fallback = islandFallback(config);
    civ.init(fallback);
    return fallback;
  }
}

function previewTerrain(civ: CivModule, seed: number): TerrainView {
  civ.init({ seed, width: 256, height: 96, citizens: 40, ticks_per_year: 720, mode: "Freedom", scenario: null, firewall: 0, map: "Earth", start: null });
  return normalizeTerrain(civ.terrain());
}

function originSourceFor(civ: CivModule): OriginSource {
  if (wasmHasOrigin(civ)) return new WasmOriginSource(civ);
  return createPreviewOriginSource((seed) => previewTerrain(civ, seed));
}

export type Post = (message: WorkerToMain, transfer?: Transferable[]) => void;

export class TickLoop {
  constructor(
    private readonly post: Post,
    private readonly load: () => Promise<CivModule>,
  ) {}

  private civ: CivModule | null = null;
  private loading: Promise<CivModule> | null = null;
  private playing = false;
  private ticksPerSecond = 1;
  private origin: OriginRunner | null = null;
  private cosmos: CosmosRunner | null = null;
  private tickCarry = 0;
  private lastLoopAt = 0;
  private lastPostAt = 0;
  private postInterval = FRAME_INTERVAL_MS;
  private awaitingAck: number | null = null;
  private ticksSinceRead = 0;
  private readonly encoder = new FrameEncoder();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pendingFrame: Frame | null = null;
  private queue: Promise<void> = Promise.resolve();
  private config: Config | null = null;
  private currentTick = 0;
  private commandLog: CommandLogEntry[] = [];
  private forkSlots = new Set<ForkSlot>();
  private story: StoryRunner | null = null;
  private latestFrame: Frame | null = null;

  handle(message: MainToWorker): void {
    if (this.handleNow(message)) return;
    this.queue = this.queue
      .then(() => this.dispatch(message))
      .catch((error: unknown) => this.postError(error));
  }

  private handleNow(message: MainToWorker): boolean {
    switch (message.type) {
      case "inspect":
        this.inspect(message.id);
        return true;
      case "frameAck":
        if (this.awaitingAck !== null && message.seq >= this.awaitingAck) this.awaitingAck = null;
        if (!this.playing) this.flush(false);
        return true;
      case "pace":
        this.postInterval = Math.min(MAX_POST_INTERVAL_MS, Math.max(MIN_POST_INTERVAL_MS, Number.isFinite(message.intervalMs) ? message.intervalMs : FRAME_INTERVAL_MS));
        return true;
      case "frameResync":
        this.resync();
        return true;
      default:
        return false;
    }
  }

  private resync(): void {
    this.encoder.reset();
    this.awaitingAck = null;
    if (!this.pendingFrame && this.latestFrame) {
      this.pendingFrame = { ...this.latestFrame, events: [], tile_changes: [], contact: undefined };
    }
    this.flush(true);
  }

  private resetPosting(): void {
    this.encoder.reset();
    this.awaitingAck = null;
    this.ticksSinceRead = 0;
  }

  private async dispatch(message: MainToWorker): Promise<void> {
    switch (message.type) {
      case "init":
      case "reset":
        this.origin = null;
        await this.startWorld(message.config);
        return;
      case "originInit":
        await this.startOrigin(message.config);
        return;
      case "originSpeed":
        this.ticksPerSecond = message.ticksPerSecond;
        this.tickCarry = 0;
        this.origin?.setSpeed(message.ticksPerSecond);
        return;
      case "originInspect":
        this.origin?.inspect(message.requestId, message.x, message.y);
        return;
      case "originFields":
        this.setOriginFields(message.kind);
        return;
      case "originTree":
        this.origin?.publishTree(performance.now());
        return;
      case "play":
        this.playing = true;
        this.ensureLoop();
        return;
      case "pause":
        this.playing = false;
        if (this.origin) this.origin.publish(performance.now());
        else {
          if (this.civ && this.ticksSinceRead > 0) this.queueFrame(this.readFrame(this.civ));
          this.flush(true);
        }
        this.stopLoop();
        return;
      case "speed":
        this.ticksPerSecond = message.ticksPerSecond;
        this.tickCarry = 0;
        return;
      case "step":
        this.stepNow(message.n);
        return;
      case "command":
        this.runCommand(message.command);
        return;
      case "inspect":
      case "frameAck":
      case "pace":
      case "frameResync":
        this.handleNow(message);
        return;
      case "replay":
        this.origin = null;
        await this.replay(message.config, message.log, message.untilTick);
        return;
      case "commandLog":
        this.postCommandLog();
        return;
      case "chronicle":
        await this.postChronicle();
        return;
      case "fork":
        this.fork();
        return;
      case "forkCommand":
        this.forkCommand(message.slot, message.command);
        return;
      case "forkRun":
        await this.forkRun(message.ticks);
        return;
      case "forkDrop":
        this.forkDrop(message.slot);
        return;
      case "story":
        await this.storyMessage(message);
        return;
      case "arcs":
        this.postArcs(message.requestId);
        return;
      case "capsule":
        this.postCapsule(message.requestId);
        return;
      case "openCapsule":
        this.openCapsule(message.text, message.capsule);
        return;
      case "cosmos":
      case "cosmosStatic":
      case "enterEons":
      case "eonsSpeed":
      case "universeSummary":
        this.cosmosMessage(message);
        return;
    }
  }

  private async storyMessage(message: StoryMainToWorker): Promise<void> {
    const civ = this.civ;
    if (this.origin) {
      this.post(storyUnavailable(message, "Origin mode keeps no decision trace or genealogy."));
      return;
    }
    if (!civ || !this.config) {
      this.post(storyUnavailable(message, "Start a local world first."));
      return;
    }
    this.story ??= new StoryRunner(
      civ,
      {
        seed: () => this.config?.seed ?? 0,
        frame: () => this.latestFrame,
        inspect: (citizen) => civ.inspect(citizen),
      },
      (reply) => this.post(reply),
    );
    await this.story.handle(message);
  }

  private cosmosMessage(message: CosmosMainToWorker): void {
    if (this.origin) {
      if (message.type === "enterEons") this.post({ type: "error", message: "Origin mode has no Kardashev ladder." });
      return;
    }
    const runner = this.cosmos;
    if (!runner) {
      if (message.type === "enterEons") this.post({ type: "error", message: "Start a local world before entering Eons." });
      return;
    }
    const failure = runner.handle(message, performance.now());
    if (failure !== null) this.post({ type: "error", message: `Enter Eons failed: ${failure}` });
    else if (message.type === "enterEons" && this.playing) this.ensureLoop();
  }

  private async attachCosmos(civ: CivModule, seed: number): Promise<void> {
    this.cosmos = null;
    try {
      const source = await createCosmosSource(civ, (command) => this.applyAndRecord(civ, command));
      this.cosmos = new CosmosRunner(source, (message, transfer) => this.post(message, transfer), seed);
    } catch (error) {
      this.postError(error);
    }
  }

  private async ready(): Promise<CivModule> {
    if (this.civ) return this.civ;
    this.loading ??= this.load();
    try {
      this.civ = await this.loading;
      return this.civ;
    } catch (error) {
      this.loading = null;
      throw error;
    }
  }

  private async initWorld(config: Config): Promise<{ civ: CivModule; terrain: TerrainView }> {
    const civ = await this.ready();
    this.dropAllForks(civ);
    const effective = initWithFallback(civ, config);
    const terrain = normalizeTerrain(civ.terrain());
    this.config = effective.map === "Earth" && terrain.map !== "Earth" ? islandFallback(effective) : effective;
    await this.attachCosmos(civ, effective.seed);
    this.commandLog = [];
    this.currentTick = 0;
    this.pendingFrame = null;
    this.tickCarry = 0;
    this.story = null;
    this.latestFrame = null;
    this.resetPosting();
    return { civ, terrain };
  }

  private async startWorld(config: Config): Promise<void> {
    const { civ, terrain } = await this.initWorld(config);
    this.post({ type: "terrain", terrain });
    this.queueFrame(this.readFrame(civ));
    this.flush(true);
    if (this.playing) this.ensureLoop();
  }

  private async startOrigin(config: OriginConfig): Promise<void> {
    const civ = await this.ready();
    this.dropAllForks(civ);
    this.origin = null;
    this.cosmos = null;
    const source = originSourceFor(civ);
    source.init(config);
    const terrain = normalizeTerrain(source.terrain());
    const runner = new OriginRunner(source, (message, transfer) => this.post(message, transfer));
    runner.setSpeed(this.ticksPerSecond);
    this.origin = runner;
    this.resetPosting();
    this.config = null;
    this.story = null;
    this.latestFrame = null;
    this.commandLog = [];
    this.currentTick = 0;
    this.pendingFrame = null;
    this.tickCarry = 0;
    this.post({ type: "originReady", terrain, preview: source.preview });
    const now = performance.now();
    runner.publish(now);
    runner.publishTree(now);
    if (this.playing) this.ensureLoop();
  }

  private setOriginFields(kind: FieldKind | null): void {
    try {
      this.origin?.setFieldKind(kind, performance.now());
    } catch (error) {
      this.postError(error);
    }
  }

  private originLoop(runner: OriginRunner, elapsed: number): void {
    if (this.ticksPerSecond > 0) {
      this.tickCarry = Math.min(this.tickCarry + (elapsed * this.ticksPerSecond) / 1000, this.ticksPerSecond * ORIGIN_MAX_CARRY_SECONDS);
      const due = Math.floor(this.tickCarry);
      if (due > 0) this.tickCarry -= runner.runFor(due, ORIGIN_STEP_BUDGET_MS);
    }
    const now = performance.now();
    if (runner.frameDue(now)) runner.publish(now);
  }

  private readFrame(civ: CivModule): Frame {
    this.ticksSinceRead = 0;
    const normalized = normalizeFrame(civ.frame(), this.config?.mode ?? "Freedom");
    const frame = this.cosmos ? this.cosmos.decorate(normalized) : normalized;
    this.currentTick = frame.tick;
    this.latestFrame = frame;
    return frame;
  }

  private advanceTo(civ: CivModule, targetTick: number): void {
    let remaining = Math.min(targetTick, MAX_REPLAY_TICKS) - this.currentTick;
    while (remaining > 0) {
      const chunk = Math.min(remaining, REPLAY_CHUNK_TICKS);
      civ.step(chunk);
      remaining -= chunk;
      this.queueFrame(this.readFrame(civ));
      this.flush(false);
    }
  }

  private async replay(config: Config, log: CommandLogEntry[], untilTick: number | null): Promise<void> {
    const { civ, terrain } = await this.initWorld(config);
    this.post({ type: "terrain", terrain });
    this.queueFrame(this.readFrame(civ));
    const ordered = log
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => entry.tick <= MAX_REPLAY_TICKS)
      .sort((a, b) => a.entry.tick - b.entry.tick || a.index - b.index)
      .map(({ entry }) => entry);
    const skippedCommands = log.length - ordered.length;
    const tooFar = untilTick !== null && untilTick > MAX_REPLAY_TICKS;
    if (skippedCommands > 0 || tooFar) this.post({ type: "error", message: replayLimitNotice(untilTick, skippedCommands) });
    for (const entry of ordered) {
      this.advanceTo(civ, entry.tick);
      this.applyAndRecord(civ, entry.command);
      this.queueFrame(this.readFrame(civ));
    }
    if (untilTick !== null) this.advanceTo(civ, untilTick);
    this.flush(true);
    if (this.playing) this.ensureLoop();
  }

  private applyAndRecord(civ: CivModule, command: Command): string | null {
    const failure = civ.command(command);
    if (failure === null) this.commandLog.push({ tick: this.currentTick, command });
    return failure;
  }

  private postCommandLog(): void {
    if (!this.config) {
      this.post({ type: "error", message: "No world is running yet, so there is nothing to share." });
      return;
    }
    this.post({ type: "commandLog", config: this.config, tick: this.currentTick, log: this.commandLog.slice() });
  }

  private async postChronicle(): Promise<void> {
    const civ = await this.ready();
    this.post({ type: "chronicle", entries: civ.chronicle() });
  }

  private postArcs(requestId: number): void {
    const civ = this.civ;
    if (!civ || this.origin || !this.config) {
      this.post({ type: "arcs", requestId, story: null, error: "Start a local civilization first." });
      return;
    }
    try {
      this.post({ type: "arcs", requestId, story: civ.story(), error: null });
    } catch (error) {
      this.post({ type: "arcs", requestId, story: null, error: error instanceof Error ? error.message : String(error) });
    }
  }

  private postCapsule(requestId: number): void {
    const civ = this.civ;
    if (!civ || this.origin || !this.config) {
      this.post({ type: "capsule", requestId, text: null, error: "Start a local civilization first." });
      return;
    }
    try {
      const { text, error } = civ.capsule();
      this.post({ type: "capsule", requestId, text, error });
    } catch (error) {
      this.post({ type: "capsule", requestId, text: null, error: error instanceof Error ? error.message : String(error) });
    }
  }

  private openCapsule(text: string, capsule: Capsule | null): void {
    const civ = this.civ;
    if (!civ || this.origin || !this.config) {
      this.post({ type: "capsuleOpened", ok: false, message: "Start a local civilization before opening a capsule." });
      return;
    }
    try {
      const failure = civ.capsuleImport(text);
      if (failure !== null) {
        this.post({ type: "capsuleOpened", ok: false, message: `The capsule could not be buried: ${failure}` });
        return;
      }
      if (capsule !== null) this.commandLog.push({ tick: this.currentTick, command: { type: "OpenCapsule", capsule } });
      this.post({ type: "capsuleOpened", ok: true, message: "A time capsule from another world now lies buried somewhere in this one. Someone may dig it up." });
      this.queueFrame(this.readFrame(civ));
      if (!this.playing) this.flush(true);
    } catch (error) {
      this.post({ type: "capsuleOpened", ok: false, message: error instanceof Error ? error.message : String(error) });
    }
  }

  private forkError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.post({ type: "forkError", message });
  }

  private readSlotFrame(civ: CivModule, slot: ForkSlot): Frame {
    try {
      return normalizeFrame(civ.slotFrame(slot), this.config?.mode ?? "Freedom");
    } catch (error) {
      if (this.forkSlots.delete(slot)) this.post({ type: "forkDropped", slot });
      throw error;
    }
  }

  private fork(): void {
    const civ = this.civ;
    if (this.origin) {
      this.forkError("Origin mode has no forks yet.");
      return;
    }
    if (!civ || !this.config) {
      this.forkError("Start a local world before forking it.");
      return;
    }
    try {
      const slot = civ.fork() as ForkSlot;
      this.forkSlots.add(slot);
      this.post({ type: "forked", slot, terrain: normalizeTerrain(civ.terrain()), frame: this.readSlotFrame(civ, slot) });
    } catch (error) {
      this.forkError(error);
    }
  }

  private forkCommand(slot: ForkSlot, command: Command): void {
    const civ = this.civ;
    if (!civ || !this.forkSlots.has(slot)) {
      this.forkError(`Fork ${slot} does not exist.`);
      return;
    }
    try {
      const failure = civ.slotCommand(slot, command);
      if (failure !== null) this.forkError(`Fork ${slot}: ${command.type} failed: ${failure}`);
      this.post({ type: "forkFrame", slot, frame: this.readSlotFrame(civ, slot) });
    } catch (error) {
      this.forkError(error);
    }
  }

  private async forkRun(ticks: number): Promise<void> {
    const civ = this.civ;
    try {
      if (!civ || this.forkSlots.size === 0) throw new Error("There is no fork to run.");
      let remaining = Math.max(1, Math.min(Math.floor(ticks), MAX_FORK_RUN_TICKS));
      const pending = new Map<ForkSlot, Frame>();
      while (remaining > 0) {
        const chunk = Math.min(remaining, FORK_CHUNK_TICKS);
        for (const slot of this.forkSlots) {
          civ.slotStep(slot, chunk);
          const frame = this.readSlotFrame(civ, slot);
          const previous = pending.get(slot);
          pending.set(slot, previous ? mergeFrames(previous, frame) : frame);
        }
        remaining -= chunk;
        for (const [slot, frame] of pending) this.post({ type: "forkFrame", slot, frame });
        pending.clear();
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    } catch (error) {
      this.forkError(error);
    } finally {
      this.post({ type: "forkRunDone" });
    }
  }

  private forkDrop(slot: ForkSlot): void {
    const civ = this.civ;
    if (civ && this.forkSlots.has(slot)) {
      try {
        civ.slotDrop(slot);
      } catch (error) {
        this.forkError(error);
      }
    }
    this.forkSlots.delete(slot);
    this.post({ type: "forkDropped", slot });
  }

  private dropAllForks(civ: CivModule): void {
    for (const slot of this.forkSlots) {
      try {
        civ.slotDrop(slot);
      } catch {
        this.forkSlots.delete(slot);
      }
      this.post({ type: "forkDropped", slot });
    }
    this.forkSlots.clear();
  }

  private stepNow(n: number): void {
    const civ = this.civ;
    if (!civ) return;
    const count = Math.max(1, Math.min(Math.floor(n), 100000));
    if (this.origin) {
      this.origin.source.step(count);
      this.origin.publish(performance.now());
      return;
    }
    if (this.cosmos?.eons) {
      this.cosmos.stepTurns(count, performance.now());
      return;
    }
    civ.step(count);
    this.queueFrame(this.readFrame(civ));
    this.flush(true);
  }

  private runCommand(command: Command): void {
    const civ = this.civ;
    if (!civ) return;
    if (this.origin) {
      this.post({ type: "error", message: "Origin mode takes no commands: the cells write their own rules." });
      return;
    }
    const failure = this.applyAndRecord(civ, command);
    if (failure !== null) this.post({ type: "error", message: `${command.type} failed: ${failure}` });
    this.queueFrame(this.readFrame(civ));
    if (!this.playing) this.flush(true);
  }

  private inspect(citizenId: number): void {
    const detail = this.civ && !this.origin ? this.civ.inspect(citizenId) : null;
    this.post({ type: "inspect", detail });
  }

  private queueFrame(frame: Frame): void {
    this.pendingFrame = this.pendingFrame ? mergeFrames(this.pendingFrame, frame) : frame;
  }

  private postDue(now: number): boolean {
    if (now - this.lastPostAt < this.postInterval - 1) return false;
    return this.awaitingAck === null || now - this.lastPostAt >= ACK_TIMEOUT_MS;
  }

  private flush(force: boolean): void {
    if (!this.pendingFrame) return;
    const now = performance.now();
    if (!force && !this.postDue(now)) return;
    const { wire, transfer } = this.encoder.encode(this.pendingFrame);
    this.post({ type: "frameWire", wire }, transfer);
    this.pendingFrame = null;
    this.lastPostAt = now;
    this.awaitingAck = wire.seq;
  }

  private ensureLoop(): void {
    if (this.timer !== null || !this.civ) return;
    this.lastLoopAt = performance.now();
    this.timer = setTimeout(() => this.loop(), FRAME_INTERVAL_MS);
  }

  private stopLoop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private loop(): void {
    this.timer = null;
    const civ = this.civ;
    if (!civ || !this.playing) return;
    const now = performance.now();
    const elapsed = Math.min(now - this.lastLoopAt, MAX_LOOP_GAP_MS);
    this.lastLoopAt = now;
    if (this.origin) {
      try {
        this.originLoop(this.origin, elapsed);
      } catch (error) {
        this.playing = false;
        this.postError(error);
        return;
      }
      this.timer = setTimeout(() => this.loop(), FRAME_INTERVAL_MS);
      return;
    }
    if (this.cosmos?.eons) {
      try {
        this.cosmos.eonsLoop(elapsed, now);
      } catch (error) {
        this.playing = false;
        this.postError(error);
        return;
      }
      this.timer = setTimeout(() => this.loop(), FRAME_INTERVAL_MS);
      return;
    }
    if (this.ticksPerSecond > 0) {
      this.tickCarry += (elapsed * this.ticksPerSecond) / 1000;
      const due = Math.min(Math.floor(this.tickCarry), MAX_TICKS_PER_LOOP);
      if (due > 0) {
        this.tickCarry -= due;
        try {
          civ.step(due);
          this.ticksSinceRead += due;
          if (this.ticksSinceRead >= READ_EVERY_TICKS) this.queueFrame(this.readFrame(civ));
        } catch (error) {
          this.playing = false;
          this.postError(error);
          return;
        }
      }
    }
    try {
      if (this.ticksSinceRead > 0 && this.postDue(performance.now())) this.queueFrame(this.readFrame(civ));
    } catch (error) {
      this.playing = false;
      this.postError(error);
      return;
    }
    this.flush(false);
    try {
      this.cosmos?.earthTick(performance.now());
    } catch (error) {
      this.cosmos = null;
      this.postError(error);
    }
    this.timer = setTimeout(() => this.loop(), FRAME_INTERVAL_MS);
  }

  private postError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.post({ type: "error", message });
  }
}

import { readFileSync } from "node:fs";
import { deserialize, serialize } from "node:v8";
import { it } from "vitest";
import { eventDrama } from "../src/director/drama";
import { CivModule, listImports } from "../src/sim/civModule";
import { bannerReaction, freshDirectorMemory, rarestBannerKind, slowMotionReaction, slowMotionTrigger } from "../src/sim/directorRules";
import { tierEvents } from "../src/sim/eventTiers";
import { normalizeFrame } from "../src/sim/normalize";
import { TickLoop } from "../src/sim/tickLoop";
import * as wireModule from "../src/sim/frameWire";
import type { CivEvent, Config, Frame, MainToWorker, WorkerToMain } from "../src/sim/types";
import { useCivStore } from "../src/store";

const SEED = 42;
const WARM_YEARS = 31;
const TICKS_PER_YEAR = 720;
const AGES = 256;
const REAL_SECONDS = 10;
const VIRTUAL_SECONDS = 180;
const VIRTUAL_FPS = 30;

const config: Config = { seed: SEED, width: 256, height: 96, citizens: 40, ticks_per_year: TICKS_PER_YEAR, mode: "Freedom", scenario: null, firewall: 0, map: "Earth", start: null };

async function loadCiv(): Promise<CivModule> {
  const bytes = readFileSync(new URL("../public/civ.wasm", import.meta.url));
  const module = await WebAssembly.compile(bytes);
  const imports = listImports(module);
  const stubs: Record<string, Record<string, () => never>> = {};
  for (const entry of imports) {
    (stubs[entry.module] ??= {})[entry.name] = () => {
      throw new Error(`unexpected import ${entry.module}.${entry.name}`);
    };
  }
  const instance = await WebAssembly.instantiate(module, stubs);
  return new CivModule(instance.exports as never, imports);
}

interface Sample {
  cloned: number;
  transferred: number;
  mainMs: number;
}

function percentile(values: number[], p: number): number {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] ?? 0;
}

function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

type Wire = { seq: number; citizens: { ints: Int32Array } };

function measuredClone(message: WorkerToMain): { copy: WorkerToMain; cloned: number; transferred: number; deserializeMs: number } {
  const wire = (message as { wire?: Wire }).wire;
  if (wire === undefined) {
    const bytes = serialize(message);
    const started = performance.now();
    const copy = deserialize(bytes) as WorkerToMain;
    return { copy, cloned: bytes.length, transferred: 0, deserializeMs: performance.now() - started };
  }
  const ints = wire.citizens.ints;
  const stripped = { ...message, wire: { ...wire, citizens: { ...wire.citizens, ints: new Int32Array(0) } } };
  const bytes = serialize(stripped);
  const started = performance.now();
  const copy = deserialize(bytes) as { wire: Wire };
  copy.wire.citizens.ints = ints;
  return { copy: copy as unknown as WorkerToMain, cloned: bytes.length, transferred: ints.byteLength, deserializeMs: performance.now() - started };
}

async function realTimeRun(): Promise<{ samples: Sample[]; ticksPerSecond: number; workerBusyMsPerSecond: number; inspectMs: number[] }> {
  const civ = await loadCiv();
  let busy = 0;
  const step = civ.step.bind(civ);
  const frame = civ.frame.bind(civ);
  civ.step = (n: number) => {
    const started = performance.now();
    step(n);
    busy += performance.now() - started;
  };
  civ.frame = () => {
    const started = performance.now();
    const result = frame();
    busy += performance.now() - started;
    return result;
  };
  const decoderCtor = (wireModule as Record<string, unknown>).FrameDecoder as (new () => { decode(wire: unknown): Frame | null }) | undefined;
  const decoder = decoderCtor ? new decoderCtor() : null;
  const samples: Sample[] = [];
  const inspectSent = new Map<number, number>();
  const inspectMs: number[] = [];
  let inspectCounter = 0;
  let recording = false;
  let loop: TickLoop;
  const queue: WorkerToMain[] = [];
  let draining = false;
  const handleMain = (message: WorkerToMain) => {
    const { copy, cloned, transferred, deserializeMs } = measuredClone(message);
    const started = performance.now();
    const state = useCivStore.getState();
    const loose = copy as unknown as { type: string; frame?: Frame; wire?: Wire; terrain?: unknown; detail?: { id: number } | null };
    if (loose.type === "terrain") state.setTerrain(loose.terrain as never);
    if (loose.type === "inspect") {
      const sentAt = inspectSent.get(inspectCounter);
      if (sentAt !== undefined) inspectMs.push(performance.now() - sentAt);
    }
    let decoded: Frame | null = null;
    if (loose.type === "frame" && loose.frame) decoded = loose.frame;
    if (loose.type === "frameWire" && loose.wire && decoder) decoded = decoder.decode(loose.wire);
    if (decoded) state.applyFrame(decoded);
    const mainMs = performance.now() - started + deserializeMs;
    if (loose.type === "frameWire" && loose.wire) loop.handle({ type: "frameAck", seq: loose.wire.seq } as unknown as MainToWorker);
    if (decoded && recording) samples.push({ cloned, transferred, mainMs });
  };
  const drain = () => {
    draining = false;
    while (queue.length > 0) handleMain(queue.shift() as WorkerToMain);
  };
  loop = new TickLoop(
    (message) => {
      queue.push(message);
      if (!draining) {
        draining = true;
        setImmediate(drain);
      }
    },
    async () => civ,
  );
  const state = useCivStore.getState();
  state.resetWorld();
  state.setMode("local");
  loop.handle({ type: "init", config });
  await new Promise((resolve) => setTimeout(resolve, 200));
  loop.handle({ type: "step", n: WARM_YEARS * TICKS_PER_YEAR });
  await new Promise((resolve) => setTimeout(resolve, 200));
  useCivStore.getState().setSpeed(AGES, true);
  useCivStore.getState().setPlaying(true);
  loop.handle({ type: "speed", ticksPerSecond: AGES });
  loop.handle({ type: "play" });
  await new Promise((resolve) => setTimeout(resolve, 500));
  const startTick = useCivStore.getState().frame?.tick ?? 0;
  busy = 0;
  recording = true;
  const started = performance.now();
  const inspectTimer = setInterval(() => {
    const target = useCivStore.getState().frame?.citizens[0]?.id;
    if (target === undefined) return;
    inspectCounter += 1;
    inspectSent.set(inspectCounter, performance.now());
    loop.handle({ type: "inspect", id: target });
  }, 250);
  await new Promise((resolve) => setTimeout(resolve, REAL_SECONDS * 1000));
  clearInterval(inspectTimer);
  recording = false;
  const elapsed = (performance.now() - started) / 1000;
  const endTick = useCivStore.getState().frame?.tick ?? 0;
  loop.handle({ type: "pause" });
  await new Promise((resolve) => setTimeout(resolve, 100));
  return { samples, ticksPerSecond: (endTick - startTick) / elapsed, workerBusyMsPerSecond: busy / elapsed, inspectMs };
}

interface Policy {
  name: string;
  react(context: { now: number; speed: number; fresh: readonly CivEvent[]; banners: readonly CivEvent[] }): { speed: number; restoreAfterMs: number } | null;
}

function legacyPolicy(): Policy {
  let lastSlowMotionAt = Number.NEGATIVE_INFINITY;
  return {
    name: "before",
    react({ now, speed, fresh, banners }) {
      const motion = fresh.some((event) => event.kind === "Death" || event.kind === "Discovery" || eventDrama(event) >= 8);
      if (motion && speed >= 16 && now - lastSlowMotionAt >= 20_000) {
        lastSlowMotionAt = now;
        return { speed: 1, restoreAfterMs: 2500 };
      }
      if (banners.length > 0 && speed >= 64) return { speed: 16, restoreAfterMs: 5000 };
      return null;
    },
  };
}

function currentPolicy(): Policy {
  const memory = freshDirectorMemory();
  memory.lastUserSpeedAt = 0;
  return {
    name: "after",
    react({ now, speed, fresh, banners }) {
      const context = { mode: "local" as const, playing: true, speed, enabled: true, skipping: false, now, lastSlowAt: memory.lastSlowMotionAt, lastUserSpeedAt: memory.lastUserSpeedAt };
      if (slowMotionReaction(context, slowMotionTrigger(fresh, eventDrama)) !== null) {
        memory.lastSlowMotionAt = now;
        return { speed: 1, restoreAfterMs: 2500 };
      }
      if (banners.length === 0) return null;
      const reaction = bannerReaction({ mode: "local", playing: true, speed, following: false, now, lastManualMoveAt: 0, kind: rarestBannerKind(banners), lastAutoSlowAt: memory.lastAutoSlowAt, lastUserSpeedAt: memory.lastUserSpeedAt });
      if (reaction.slowTo === null) return null;
      memory.lastAutoSlowAt = now;
      return { speed: reaction.slowTo, restoreAfterMs: 5000 };
    },
  };
}

async function directorRun(policy: Policy): Promise<{ ticksPerSecond: number; slowdowns: number; secondsSlowed: number }> {
  const civ = await loadCiv();
  civ.init(config);
  civ.step(WARM_YEARS * TICKS_PER_YEAR);
  civ.frame();
  let speed = AGES;
  let restoreAt: number | null = null;
  let carry = 0;
  let ticks = 0;
  let slowdowns = 0;
  let slowedMs = 0;
  const frameMs = 1000 / VIRTUAL_FPS;
  for (let now = 0; now < VIRTUAL_SECONDS * 1000; now += frameMs) {
    if (restoreAt !== null && now >= restoreAt) {
      speed = AGES;
      restoreAt = null;
    }
    if (speed !== AGES) slowedMs += frameMs;
    carry += speed / VIRTUAL_FPS;
    const due = Math.floor(carry);
    if (due === 0) continue;
    carry -= due;
    civ.step(due);
    ticks += due;
    const frame = normalizeFrame(civ.frame());
    const banners = tierEvents(frame.events).filter((entry) => entry.tier === 1 && entry.event.kind !== "Escape").map((entry) => entry.event);
    const reaction = policy.react({ now, speed, fresh: frame.events, banners });
    if (reaction !== null) {
      if (speed === AGES) slowdowns += 1;
      speed = reaction.speed;
      restoreAt = now + reaction.restoreAfterMs;
    }
  }
  return { ticksPerSecond: ticks / VIRTUAL_SECONDS, slowdowns, secondsSlowed: slowedMs / 1000 };
}

it("measures the local frame pipeline at Ages", async () => {
  const run = await realTimeRun();
  const cloned = run.samples.map((sample) => sample.cloned);
  const transferred = run.samples.map((sample) => sample.transferred);
  const mainMs = run.samples.map((sample) => sample.mainMs);
  const lines = [
    `frames posted in ${REAL_SECONDS}s at Ages: ${run.samples.length}`,
    `structured-clone bytes per frame: mean ${mean(cloned).toFixed(0)}, p95 ${percentile(cloned, 0.95).toFixed(0)}`,
    `transferred typed-array bytes per frame: mean ${mean(transferred).toFixed(0)}`,
    `main-thread ms per frame (deserialize + decode + store): mean ${mean(mainMs).toFixed(3)}, p95 ${percentile(mainMs, 0.95).toFixed(3)}`,
    `ticks per wall second at Ages (loop only): ${run.ticksPerSecond.toFixed(1)}`,
    `worker wasm busy ms per wall second: ${run.workerBusyMsPerSecond.toFixed(1)}`,
    `inspect round trip ms: mean ${mean(run.inspectMs).toFixed(2)}, p95 ${percentile(run.inspectMs, 0.95).toFixed(2)} (n=${run.inspectMs.length})`,
  ];
  for (const policy of [legacyPolicy(), currentPolicy()]) {
    const result = await directorRun(policy);
    lines.push(`director ${policy.name}: ${result.ticksPerSecond.toFixed(1)} ticks per wall second over ${VIRTUAL_SECONDS}s at Ages, ${result.slowdowns} slowdowns, ${result.secondsSlowed.toFixed(1)}s slowed`);
  }
  console.log(lines.join("\n"));
});

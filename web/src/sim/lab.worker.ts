import type { EonsTournamentRequest } from "../cosmos/contract";
import { runEonsHeadless, wasmHasRunEons } from "../cosmos/headless";
import { loadCivModule, type CivModule } from "./civModule";
import { createMetricsCollector, type WorldMetrics } from "../lab/weirdness";
import { normalizeFrame } from "./normalize";
import type { Config, HeadlessResult, LabMainToWorker, LabWorkerToMain } from "./types";

const TICKS_PER_YEAR = 720;

interface LabScope {
  postMessage(message: LabWorkerToMain): void;
  onmessage: ((event: MessageEvent<LabMainToWorker>) => void) | null;
  location: { href: string };
}

const scope = self as unknown as LabScope;
let civ: Promise<CivModule> | null = null;
let queue: Promise<void> = Promise.resolve();

function ready(): Promise<CivModule> {
  civ ??= loadCivModule(scope.location.href).catch((error: unknown) => {
    civ = null;
    throw error;
  });
  return civ;
}

function runWithFallback(module: CivModule, config: Config, years: number): HeadlessResult {
  try {
    return module.runHeadless(config, years);
  } catch (error) {
    if (config.map !== "Earth") throw error;
    return module.runHeadless({ ...config, map: "Island", start: null, width: 96, height: 64 }, years);
  }
}

function yieldToEvents(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function runEonsTournament(message: EonsTournamentRequest): Promise<void> {
  const { runId, config, seeds, years, turns } = message;
  try {
    const module = await ready();
    const preview = !wasmHasRunEons(module);
    const previewModule = preview ? await import("../cosmos/preview/previewTournament") : null;
    for (let index = 0; index < seeds.length; index += 1) {
      const seed = seeds[index] as number;
      const summary = previewModule ? previewModule.previewEonsSummary(seed, index) : runEonsHeadless(module, { ...config, seed }, years, turns);
      scope.postMessage({ type: "eonsResult", runId, index, total: seeds.length, summary: { ...summary, seed }, preview });
      await yieldToEvents();
    }
    scope.postMessage({ type: "eonsDone", runId });
  } catch (error) {
    scope.postMessage({ type: "eonsError", runId, message: error instanceof Error ? error.message : String(error) });
  }
}

async function runTournament(message: Extract<LabMainToWorker, { type: "tournament" }>): Promise<void> {
  const { runId, config, seeds, years } = message;
  try {
    const module = await ready();
    for (let index = 0; index < seeds.length; index += 1) {
      const seed = seeds[index] as number;
      const result = runWithFallback(module, { ...config, seed }, years);
      scope.postMessage({ type: "result", runId, index, total: seeds.length, result: { ...result, seed } });
      await yieldToEvents();
    }
    scope.postMessage({ type: "done", runId });
  } catch (error) {
    scope.postMessage({ type: "error", runId, message: error instanceof Error ? error.message : String(error) });
  }
}

function initWithFallback(module: CivModule, config: Config): void {
  try {
    module.init(config);
  } catch (error) {
    if (config.map !== "Earth") throw error;
    module.init({ ...config, map: "Island", start: null, width: 96, height: 64 });
  }
}

function measureWorld(module: CivModule, config: Config, years: number): WorldMetrics {
  initWithFallback(module, config);
  const collector = createMetricsCollector(config.seed);
  const first = module.frame();
  collector.observe(normalizeFrame(first, config.mode), 0, first);
  for (let year = 1; year <= years; year += 1) {
    module.step(TICKS_PER_YEAR);
    const raw = module.frame();
    const frame = normalizeFrame(raw, config.mode);
    collector.observe(frame, year, raw);
    if (frame.stats.population === 0) break;
  }
  return collector.result();
}

async function runWeird(message: Extract<LabMainToWorker, { type: "weird" }>): Promise<void> {
  const { runId, config, seeds, years } = message;
  try {
    const module = await ready();
    for (let index = 0; index < seeds.length; index += 1) {
      const seed = seeds[index] as number;
      const world = measureWorld(module, { ...config, seed }, years);
      scope.postMessage({ type: "weirdResult", runId, index, total: seeds.length, world });
      await yieldToEvents();
    }
    scope.postMessage({ type: "weirdDone", runId });
  } catch (error) {
    scope.postMessage({ type: "weirdError", runId, message: error instanceof Error ? error.message : String(error) });
  }
}

function dispatch(message: LabMainToWorker): Promise<void> {
  if (message.type === "eonsTournament") return runEonsTournament(message);
  if (message.type === "weird") return runWeird(message);
  return runTournament(message);
}

scope.onmessage = (event) => {
  const message = event.data;
  queue = queue.then(() => dispatch(message));
};

import type { EonsTournamentRequest } from "../cosmos/contract";
import { runEonsHeadless, wasmHasRunEons } from "../cosmos/headless";
import { loadCivModule, type CivModule } from "./civModule";
import type { Config, HeadlessResult, LabMainToWorker, LabWorkerToMain } from "./types";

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

scope.onmessage = (event) => {
  const message = event.data;
  queue = queue.then(() => (message.type === "eonsTournament" ? runEonsTournament(message) : runTournament(message)));
};

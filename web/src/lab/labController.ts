import { cosmosController } from "../cosmos/controller";
import { useCosmosStore } from "../cosmos/store";
import { worldConfig } from "../sim/controller";
import type { LabMainToWorker, LabWorkerToMain } from "../sim/types";
import type { WorldSettings } from "../store";
import { MAX_TOURNAMENT_SEEDS, MAX_TOURNAMENT_YEARS, useLabStore } from "./labStore";

const MAX_SEED = 2 ** 32 - 1;
export const MAX_EONS_SEEDS = 32;
export const MAX_EONS_TURNS = 20_000;

let labWorker: Worker | null = null;
let runCounter = 0;

function handle(message: LabWorkerToMain): void {
  const lab = useLabStore.getState();
  switch (message.type) {
    case "result":
      lab.addResult(message.runId, message.result);
      return;
    case "done":
      lab.finishTournament(message.runId, null);
      return;
    case "error":
      lab.finishTournament(message.runId, message.message);
      return;
    case "eonsResult":
    case "eonsDone":
    case "eonsError":
      cosmosController.applyLabMessage(message);
      return;
  }
}

function ensureLabWorker(): Worker {
  if (labWorker) return labWorker;
  const created = new Worker(new URL("../sim/lab.worker.ts", import.meta.url), { type: "module", name: "civ-lab" });
  created.onmessage = (event: MessageEvent<LabWorkerToMain>) => handle(event.data);
  created.onerror = (event: ErrorEvent) => {
    const lab = useLabStore.getState();
    const reason = `Lab worker crashed: ${event.message || "unknown error"}`;
    lab.finishTournament(lab.tournament.runId, reason);
    useCosmosStore.getState().finishEonsRun(useCosmosStore.getState().eonsRun.runId, reason);
    labWorker?.terminate();
    labWorker = null;
  };
  labWorker = created;
  return created;
}

export function tournamentSeeds(firstSeed: number, count: number): number[] {
  const total = Math.max(1, Math.min(MAX_TOURNAMENT_SEEDS, Math.floor(count)));
  return Array.from({ length: total }, (_, index) => (firstSeed + index) % (MAX_SEED + 1));
}

export const lab = {
  runTournament(firstSeed: number, count: number, years: number, settings: WorldSettings): void {
    lab.cancelTournament();
    const seeds = tournamentSeeds(firstSeed, count);
    const boundedYears = Math.max(1, Math.min(MAX_TOURNAMENT_YEARS, Math.floor(years)));
    const runId = ++runCounter;
    useLabStore.getState().startTournament(runId, seeds.length, boundedYears, settings);
    const message: LabMainToWorker = {
      type: "tournament",
      runId,
      config: worldConfig(firstSeed, settings),
      seeds,
      years: boundedYears,
    };
    ensureLabWorker().postMessage(message);
  },

  runEonsTournament(firstSeed: number, count: number, years: number, turns: number, settings: WorldSettings): void {
    lab.cancelEonsTournament();
    const seeds = tournamentSeeds(firstSeed, Math.min(count, MAX_EONS_SEEDS));
    const runId = ++runCounter;
    useCosmosStore.getState().startEonsRun(runId, seeds.length);
    const message: LabMainToWorker = {
      type: "eonsTournament",
      runId,
      config: worldConfig(firstSeed, settings),
      seeds,
      years: Math.max(1, Math.min(MAX_TOURNAMENT_YEARS, Math.floor(years))),
      turns: Math.max(1, Math.min(MAX_EONS_TURNS, Math.floor(turns))),
    };
    ensureLabWorker().postMessage(message);
  },

  cancelEonsTournament(): void {
    if (!useCosmosStore.getState().eonsRun.running) return;
    labWorker?.terminate();
    labWorker = null;
    const run = useCosmosStore.getState().eonsRun;
    useCosmosStore.getState().finishEonsRun(run.runId, null);
    if (useLabStore.getState().tournament.running) useLabStore.getState().cancelTournament();
  },

  cancelTournament(): void {
    if (useCosmosStore.getState().eonsRun.running) lab.cancelEonsTournament();
    if (!useLabStore.getState().tournament.running) return;
    labWorker?.terminate();
    labWorker = null;
    useLabStore.getState().cancelTournament();
  },

  dispose(): void {
    labWorker?.terminate();
    labWorker = null;
  },
};

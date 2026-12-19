import type { CivModule } from "../sim/civModule";
import type { Config } from "../sim/types";
import { RUN_EONS_EXPORT, type UniverseSummary } from "./contract";
import { normalizeUniverseSummary } from "./normalize";

export function wasmHasRunEons(civ: Pick<CivModule, "exportedFunction">): boolean {
  return civ.exportedFunction(RUN_EONS_EXPORT) !== null;
}

export function runEonsHeadless(civ: CivModule, config: Config, years: number, turns: number): UniverseSummary {
  const call = civ.exportedFunction(RUN_EONS_EXPORT);
  if (!call) throw new Error(`This civ.wasm has no ${RUN_EONS_EXPORT}. Rebuild it from the current civ-wasm crate.`);
  const ptr = civ.withTextInput(JSON.stringify(config), (input, len) => call(input, len, years, turns));
  const text = civ.readOutputText(ptr);
  if (text.length === 0) throw new Error(`${RUN_EONS_EXPORT} returned nothing: ${civ.lastError()}`);
  return normalizeUniverseSummary(JSON.parse(text) as unknown);
}

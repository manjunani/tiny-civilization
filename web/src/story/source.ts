import type { CivModule, WasmFunction } from "../sim/civModule";
import type { CitizenDetail, Frame } from "../sim/types";
import {
  STORY_EXPORTS,
  type AlleleHistory,
  type AlleleQuery,
  type GeneOverlayEntry,
  type GenealogyQuery,
  type GenealogyView,
  type LocusView,
  type PinOutcome,
  type StoryExportName,
  type StoryRequest,
  type StoryResult,
  type TraceQuery,
  type TraceQueryResult,
  type TraceStats,
  type TraceStatsQuery,
} from "./contract";
import {
  normalizeAlleleHistory,
  normalizeGeneOverlay,
  normalizeGenealogy,
  normalizeLoci,
  normalizeTraceQueryResult,
  normalizeTraceStats,
} from "./normalize";

export interface StorySource {
  readonly preview: boolean;
  trace(query: TraceQuery): TraceQueryResult;
  stats(query: TraceStatsQuery): TraceStats;
  genealogy(query: GenealogyQuery): GenealogyView | null;
  alleles(query: AlleleQuery): AlleleHistory;
  dnaTable(): LocusView[];
  geneOverlay(locus: string): GeneOverlayEntry[] | null;
  pin(citizen: number): PinOutcome;
  unpin(citizen: number): PinOutcome;
}

export interface StoryWorld {
  seed(): number;
  frame(): Frame | null;
  inspect(citizen: number): CitizenDetail | null;
}

type StoryCivModule = Pick<CivModule, "exportedFunction" | "withTextInput" | "readOutputText" | "lastError">;

export function wasmHasStory(civ: Pick<CivModule, "exportedFunction">): boolean {
  return civ.exportedFunction("tc_trace_query") !== null && civ.exportedFunction("tc_genealogy") !== null && civ.exportedFunction("tc_alleles") !== null;
}

export class WasmStorySource implements StorySource {
  readonly preview = false;
  private readonly calls: Partial<Record<StoryExportName, WasmFunction>> = {};

  constructor(private readonly civ: StoryCivModule) {
    for (const name of STORY_EXPORTS) {
      const call = civ.exportedFunction(name);
      if (call) this.calls[name] = call;
    }
  }

  private call(name: StoryExportName): WasmFunction {
    const call = this.calls[name];
    if (!call) throw new Error(`This civ.wasm has no ${name}. Rebuild it from the current civ-wasm crate.`);
    return call;
  }

  private queryJson(name: StoryExportName, input: unknown): unknown {
    const call = this.call(name);
    const ptr = this.civ.withTextInput(JSON.stringify(input ?? {}), (inputPtr, len) => call(inputPtr, len));
    return this.output(ptr, name);
  }

  private output(ptr: number, name: string): unknown {
    const value = this.civ.readOutputText(ptr);
    if (value.length === 0) throw new Error(`${name} returned nothing: ${this.civ.lastError()}`);
    return JSON.parse(value) as unknown;
  }

  trace(query: TraceQuery): TraceQueryResult {
    return normalizeTraceQueryResult(this.queryJson("tc_trace_query", query));
  }

  stats(query: TraceStatsQuery): TraceStats {
    return normalizeTraceStats(this.queryJson("tc_trace_stats", query));
  }

  genealogy(query: GenealogyQuery): GenealogyView | null {
    return normalizeGenealogy(this.queryJson("tc_genealogy", query));
  }

  alleles(query: AlleleQuery): AlleleHistory {
    return normalizeAlleleHistory(this.queryJson("tc_alleles", query));
  }

  dnaTable(): LocusView[] {
    return normalizeLoci(this.output(this.call("tc_dna_table")(), "tc_dna_table"));
  }

  geneOverlay(locus: string): GeneOverlayEntry[] | null {
    return normalizeGeneOverlay(this.queryJson("tc_gene_overlay", { locus }));
  }

  pin(citizen: number): PinOutcome {
    const status = this.call("tc_trace_pin")(citizen);
    return status === 0 ? { ok: true, message: null } : { ok: false, message: this.civ.lastError() };
  }

  unpin(citizen: number): PinOutcome {
    const status = this.call("tc_trace_unpin")(citizen);
    return status >= 0 ? { ok: status === 1, message: null } : { ok: false, message: this.civ.lastError() };
  }
}

export function answerStoryRequest(source: StorySource, request: StoryRequest): StoryResult {
  switch (request.kind) {
    case "trace":
      return { kind: "trace", value: source.trace(request.query) };
    case "stats":
      return { kind: "stats", value: source.stats(request.query) };
    case "genealogy":
      return { kind: "genealogy", value: source.genealogy(request.query) };
    case "alleles":
      return { kind: "alleles", value: source.alleles(request.query) };
    case "dnaTable":
      return { kind: "dnaTable", value: source.dnaTable() };
    case "geneOverlay":
      return { kind: "geneOverlay", value: source.geneOverlay(request.locus) };
    case "pin":
      return { kind: "pin", value: source.pin(request.citizen) };
    case "unpin":
      return { kind: "unpin", value: source.unpin(request.citizen) };
  }
}

export async function createStorySource(civ: StoryCivModule, world: StoryWorld): Promise<StorySource> {
  if (wasmHasStory(civ)) return new WasmStorySource(civ);
  const { PreviewStorySource } = await import("./preview/previewSource");
  return new PreviewStorySource(world);
}

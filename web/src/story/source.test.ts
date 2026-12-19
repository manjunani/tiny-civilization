import { describe, expect, it } from "vitest";
import type { WasmFunction } from "../sim/civModule";
import { testCitizen, testFrame } from "./testFrames";
import { answerStoryRequest, createStorySource, WasmStorySource, wasmHasStory } from "./source";

function fakeCiv(exports: Record<string, WasmFunction>, outputs: Record<number, string>) {
  let lastInput = "";
  return {
    inputs: () => lastInput,
    civ: {
      exportedFunction: (name: string) => exports[name] ?? null,
      withTextInput: <T>(text: string, call: (ptr: number, len: number) => T): T => {
        lastInput = text;
        return call(1, text.length);
      },
      readOutputText: (ptr: number) => outputs[ptr] ?? "",
      lastError: () => "bad input",
    },
  };
}

const world = { seed: () => 7, frame: () => testFrame(100, [testCitizen(1)]), inspect: () => null };

describe("story source selection", () => {
  it("falls back to the preview when the wave 4 exports are missing", async () => {
    const { civ } = fakeCiv({}, {});
    expect(wasmHasStory(civ)).toBe(false);
    const source = await createStorySource(civ, world);
    expect(source.preview).toBe(true);
    expect(answerStoryRequest(source, { kind: "dnaTable" })).toMatchObject({ kind: "dnaTable" });
  });

  it("reads the core's JSON through the shared output buffer", async () => {
    const exports: Record<string, WasmFunction> = {
      tc_trace_query: () => 10,
      tc_genealogy: () => 11,
      tc_alleles: () => 12,
      tc_trace_pin: (citizen) => (citizen === 1 ? 0 : -1),
      tc_trace_unpin: () => 1,
      tc_dna_table: () => 13,
    };
    const fake = fakeCiv(exports, {
      10: JSON.stringify({ total: 1, offset: 0, limit: 100, records: [{ tick: 5, citizen: 1, choice: "Eat", reason: "NeedInterrupt" }] }),
      11: "null",
      12: JSON.stringify({ loci: [], years: [] }),
      13: JSON.stringify([{ locus: "MARK", group: "marker", alleles: ["Ochre", "Slate"] }]),
    });
    expect(wasmHasStory(fake.civ)).toBe(true);
    const source = await createStorySource(fake.civ, world);
    expect(source).toBeInstanceOf(WasmStorySource);
    expect(source.preview).toBe(false);
    const trace = source.trace({ citizen: 1, limit: 1 });
    expect(JSON.parse(fake.inputs())).toEqual({ citizen: 1, limit: 1 });
    expect(trace.records[0]).toMatchObject({ choice: "Eat", reason: "NeedInterrupt" });
    expect(source.genealogy({ citizen: 99 })).toBeNull();
    expect(source.dnaTable()[0]!.alleles.map((allele) => allele.name)).toEqual(["Ochre", "Slate"]);
    expect(source.pin(1)).toEqual({ ok: true, message: null });
    expect(source.pin(2)).toEqual({ ok: false, message: "bad input" });
    expect(() => source.stats({})).toThrow(/tc_trace_stats/);
    expect(() => source.geneOverlay("MARK")).toThrow(/tc_gene_overlay/);
  });
});

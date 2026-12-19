import { describe, expect, it } from "vitest";
import type { CivModule } from "../sim/civModule";
import type { Frame } from "../sim/types";
import { COSMOS_EXPORTS, type CosmosWorkerToMain } from "./contract";
import { fixtureCosmosJson, fixtureFrameAdditions } from "./fixtures";
import { PreviewCosmosSource, estimateKardashev, linksFor, previewTierAt } from "./preview/previewSource";
import { CosmosRunner } from "./runner";
import { createCosmosSource, WasmCosmosSource, wasmHasCosmos } from "./source";

function fakeCiv(exports: Record<string, (...args: number[]) => number>, outputs: string[] = []): CivModule {
  let next = "";
  return {
    exportedFunction: (name: string) => {
      const call = exports[name];
      if (!call) return null;
      return (...args: number[]) => {
        next = outputs.shift() ?? "";
        return call(...args);
      };
    },
    readOutputText: () => next,
    readOutputBytes: () => new TextEncoder().encode(next),
    withTextInput: <T>(_text: string, call: (ptr: number, len: number) => T) => call(1, 1),
    lastError: () => "boom",
  } as unknown as CivModule;
}

const frame = (overrides: Partial<Frame["stats"]> = {}): Frame =>
  ({
    tick: 720,
    day: 1,
    season: "Spring",
    year: 2,
    weather: "Clear",
    citizens: [],
    buildings: [],
    settlements: [
      { id: 1, name: "A", population: 30, x: 10, y: 10 },
      { id: 2, name: "B", population: 10, x: 14, y: 10 },
      { id: 3, name: "C", population: 5, x: 80, y: 40 },
    ],
    tile_changes: [],
    events: [],
    directives: [],
    shock: null,
    net_questions: [],
    stats: { population: 45, era: "Industrial", escape_rung: 3, ...overrides },
  }) as unknown as Frame;

describe("cosmos source selection", () => {
  it("uses the wasm exports when tc_cosmos is present", async () => {
    const exports = Object.fromEntries(COSMOS_EXPORTS.map((name) => [name, () => 8]));
    const civ = fakeCiv(exports, [JSON.stringify(fixtureCosmosJson(2))]);
    expect(wasmHasCosmos(civ)).toBe(true);
    const source = await createCosmosSource(civ, () => null);
    expect(source.preview).toBe(false);
    expect(source.cosmos().system?.sites.length).toBeGreaterThan(0);
  });

  it("falls back to the preview stand-in when the wasm has no cosmos exports", async () => {
    const civ = fakeCiv({});
    expect(wasmHasCosmos(civ)).toBe(false);
    const source = await createCosmosSource(civ, () => null);
    expect(source.preview).toBe(true);
    expect(source.cosmos().phase).toBe("Earth");
  });

  it("refuses a wasm that has only part of the exports", () => {
    expect(() => new WasmCosmosSource(fakeCiv({ tc_cosmos: () => 1 }), () => null)).toThrow(/missing tc_cosmos_static/);
  });

  it("sends Enter Eons through the command runner", () => {
    const exports = Object.fromEntries(COSMOS_EXPORTS.map((name) => [name, () => 1]));
    const seen: string[] = [];
    const source = new WasmCosmosSource(fakeCiv(exports), (command) => {
      seen.push(command.type);
      return "K is below 1.0";
    });
    expect(source.enterEons()).toBe("K is below 1.0");
    expect(seen).toEqual(["EnterEons"]);
  });
});

describe("preview stand-in", () => {
  it("estimates Earth's K from the era and keeps it under the ceiling", () => {
    const k = estimateKardashev(frame());
    expect(k.milli).toBeGreaterThanOrEqual(600);
    expect(k.milli).toBeLessThan(850);
    expect(k.sources[0]?.kind).toBe("Generator");
    expect(k.next_gate).toEqual({ name: "Singularity", progress_milli: 500 });
    expect(estimateKardashev(frame({ era: "Information", population: 5000 })).capped_by).toBeNull();
  });

  it("adds kardashev and settlement energy only when the frame lacks them", () => {
    const source = new PreviewCosmosSource();
    const decorated = source.decorateFrame(frame());
    expect(decorated.kardashev?.tier).toBe(0);
    expect(decorated.settlements.every((settlement) => settlement.energy !== undefined)).toBe(true);
    const real = { ...frame(), kardashev: (fixtureFrameAdditions() as { kardashev: Frame["kardashev"] }).kardashev };
    expect(source.decorateFrame(real)).toBe(real);
  });

  it("links each settlement to its nearest neighbour once", () => {
    const links = linksFor(frame().settlements);
    expect(links.map((link) => [link.a, link.b])).toEqual([
      [1, 2],
      [3, 2],
    ]);
  });

  it("walks through Types II to V in Eons and announces each one", () => {
    expect(previewTierAt(0)).toBe(2);
    expect(previewTierAt(699)).toBe(3);
    expect(previewTierAt(1000)).toBe(5);
    const source = new PreviewCosmosSource();
    source.decorateFrame(frame());
    source.step(50);
    expect(source.cosmos().phase).toBe("Earth");
    expect(source.enterEons()).toBeNull();
    expect(source.enterEons()).toMatch(/already/);
    const first = source.cosmos();
    expect(first.tier).toBe(2);
    expect(first.events.some((event) => event.kind === "TypeReached")).toBe(true);
    expect(source.cosmos().events).toEqual([]);
    source.step(320);
    const galaxy = source.cosmos();
    expect(galaxy.tier).toBe(3);
    expect(galaxy.kardashev.milli).toBeGreaterThan(first.kardashev.milli);
    const stars = source.frame();
    expect(stars?.turn).toBe(320);
    expect(Array.from(stars?.owner ?? []).filter((owner) => owner > 0).length).toBe(galaxy.galaxy?.stars_reached);
  });
});

describe("cosmos runner", () => {
  it("answers requests, enters Eons once and steps turns by speed", () => {
    const posted: CosmosWorkerToMain[] = [];
    const runner = new CosmosRunner(new PreviewCosmosSource(), (message) => posted.push(message), 77);
    runner.handle({ type: "cosmos" }, 0);
    expect(posted.at(-1)?.type).toBe("cosmosFrame");
    expect(posted.some((message) => message.type === "cosmos" && message.preview)).toBe(true);
    runner.handle({ type: "universeSummary" }, 0);
    const summary = posted.find((message) => message.type === "universeSummary");
    expect(summary?.type === "universeSummary" && summary.summary.seed).toBe(77);
    expect(runner.handle({ type: "enterEons" }, 0)).toBeNull();
    expect(runner.eons).toBe(true);
    expect(posted.filter((message) => message.type === "eonsEntered")).toHaveLength(1);
    expect(runner.handle({ type: "enterEons" }, 0)).toMatch(/already/);
    runner.handle({ type: "eonsSpeed", turnsPerSecond: 100 }, 0);
    runner.eonsLoop(100, 1000);
    const last = posted.filter((message) => message.type === "cosmos").at(-1);
    expect(last?.type === "cosmos" && last.cosmos.turn).toBe(10);
  });
});

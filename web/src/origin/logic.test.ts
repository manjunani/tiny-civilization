import { describe, expect, it } from "vitest";
import { bodyTraits, hueColor, spriteShape } from "./body";
import { EMPTY_SPECIES_HISTORY, mergeOriginEvents, nextSpeciesHistory, populationSeries } from "./history";
import { ancestorsOf, inventionsAlong, nodeIndex } from "./lineage";
import { mergeMilestones, milestoneKey } from "./milestones";
import { diffRules, diffSummary } from "./ruleDiff";
import { bandThickness, layoutTree, livingLineages } from "./treeLayout";
import type { OriginTree, SpeciesNode } from "./types";

function node(id: number, parent: number | null, born: number, extra: Partial<SpeciesNode> = {}): SpeciesNode {
  return { id, parent, born, extinct: null, peak: 10, name: `S${id}`, epithet: null, body: null, rules: null, population: null, ...extra };
}

function counts(pairs: [number, number][]) {
  return { species: Uint16Array.from(pairs.map((pair) => pair[0])), count: Uint32Array.from(pairs.map((pair) => pair[1])) };
}

describe("diffRules", () => {
  it("keeps common rules and marks additions and removals in order", () => {
    const lines = diffRules(["a", "b", "c"], ["a", "x", "c", "d"]);
    expect(lines).toEqual([
      { op: "same", text: "a" },
      { op: "removed", text: "b" },
      { op: "added", text: "x" },
      { op: "same", text: "c" },
      { op: "added", text: "d" },
    ]);
    expect(diffSummary(lines)).toEqual({ added: 2, removed: 1, same: 2 });
  });

  it("handles empty sides", () => {
    expect(diffRules([], ["a"])).toEqual([{ op: "added", text: "a" }]);
    expect(diffRules(["a"], [])).toEqual([{ op: "removed", text: "a" }]);
  });
});

describe("lineage", () => {
  const tree: OriginTree = {
    nodes: [node(1, null, 0, { rules: ["r1"] }), node(2, 1, 10, { rules: ["r1", "r2"] }), node(3, 2, 20, { rules: ["r2", "r3"] })],
  };

  it("walks ancestors from nearest to root", () => {
    expect(ancestorsOf(nodeIndex(tree), 3).map((entry) => entry.id)).toEqual([2, 1]);
  });

  it("lists the rules each species invented along the way", () => {
    expect(inventionsAlong(nodeIndex(tree), 3).map((entry) => [entry.species.id, entry.rules])).toEqual([
      [1, ["r1"]],
      [2, ["r2"]],
      [3, ["r3"]],
    ]);
  });

  it("stops on a cycle", () => {
    const loop: OriginTree = { nodes: [node(1, 2, 0), node(2, 1, 0)] };
    expect(ancestorsOf(nodeIndex(loop), 1).map((entry) => entry.id)).toEqual([2]);
  });
});

describe("layoutTree", () => {
  it("lays out a depth-first order with children under their parent", () => {
    const tree: OriginTree = { nodes: [node(1, null, 0), node(2, 1, 50), node(3, 1, 20), node(4, 3, 30), node(5, null, 5)] };
    const layout = layoutTree(tree, EMPTY_SPECIES_HISTORY, 100);
    expect(layout.rows.map((row) => row.node.id)).toEqual([1, 3, 4, 2, 5]);
    expect(layout.rows.map((row) => row.depth)).toEqual([0, 1, 2, 1, 0]);
    expect(layout.rows[1]?.parentLane).toBe(0);
    expect(layout.endTick).toBe(100);
  });

  it("keeps only lineages with a living descendant when asked", () => {
    const nodes = [node(1, null, 0, { extinct: 90 }), node(2, 1, 10), node(3, 1, 20, { extinct: 40 }), node(4, null, 5, { extinct: 9 })];
    expect(livingLineages(nodes).map((entry) => entry.id)).toEqual([1, 2]);
    expect(layoutTree({ nodes }, EMPTY_SPECIES_HISTORY, 100, true).rows.map((row) => row.node.id)).toEqual([1, 2]);
  });

  it("reads thickness from history samples", () => {
    let history = nextSpeciesHistory(EMPTY_SPECIES_HISTORY, 10, counts([[1, 4]]));
    history = nextSpeciesHistory(history, 20, counts([[1, 16]]));
    const layout = layoutTree({ nodes: [node(1, null, 0)] }, history, 20);
    expect(layout.rows[0]?.points).toEqual([
      { tick: 10, population: 4 },
      { tick: 20, population: 16 },
    ]);
    expect(layout.maxPopulation).toBe(16);
    expect(bandThickness(16, 16, 10)).toBe(10);
    expect(bandThickness(4, 16, 10)).toBe(5);
  });
});

describe("species history", () => {
  it("thins old samples and doubles the gap when full", () => {
    let history = EMPTY_SPECIES_HISTORY;
    for (let tick = 1; tick <= 9; tick += 1) history = nextSpeciesHistory(history, tick, counts([[1, tick]]), 4);
    expect(history.samples.length).toBeLessThanOrEqual(4);
    expect(history.samples[history.samples.length - 1]?.tick).toBe(9);
    expect(history.gap).toBeGreaterThan(0);
    expect(populationSeries(history, 1, 0, 100).every((point) => point.population === point.tick)).toBe(true);
  });

  it("restarts when time goes backwards", () => {
    const history = nextSpeciesHistory(nextSpeciesHistory(EMPTY_SPECIES_HISTORY, 50, counts([])), 10, counts([]));
    expect(history.samples.map((sample) => sample.tick)).toEqual([10]);
  });
});

describe("origin events", () => {
  it("appends only events it has not seen", () => {
    const first = mergeOriginEvents([], [{ tick: 5, kind: "OriginEvent", text: "a", species: null }]);
    const second = mergeOriginEvents(first, [
      { tick: 5, kind: "OriginEvent", text: "a", species: null },
      { tick: 6, kind: "OriginEvent", text: "b", species: null },
    ]);
    expect(second.map((event) => event.text)).toEqual(["a", "b"]);
    expect(mergeOriginEvents(second, [])).toBe(second);
  });
});

describe("milestones", () => {
  it("maps core kinds onto the nine detectors", () => {
    expect(milestoneKey("Multicellular")).toBe("multicellular");
    expect(milestoneKey("MindProxy")).toBe("mind");
    expect(milestoneKey("SocialGroups")).toBe("social");
    expect(milestoneKey("signaling")).toBe("signalling");
    expect(milestoneKey("LandColonised")).toBe("land");
    expect(milestoneKey("SexualReproduction")).toBe("sex");
    expect(milestoneKey("Unknown thing")).toBeNull();
  });

  it("keeps each milestone once, first come", () => {
    const first = mergeMilestones([], [{ kind: "Predation", tick: 10, species: 2, speciesName: null, text: "" }]);
    const second = mergeMilestones(first.list, [
      { kind: "Predation", tick: 30, species: 4, speciesName: null, text: "" },
      { kind: "Land", tick: 20, species: 3, speciesName: null, text: "" },
    ]);
    expect(second.added.map((entry) => entry.kind)).toEqual(["Land"]);
    expect(second.list.map((entry) => entry.tick)).toEqual([10, 20]);
  });
});

describe("body", () => {
  it("reads an ordered byte array and a named object the same way", () => {
    expect(bodyTraits([10, 20])).toEqual([
      { key: "size", label: "Size", value: 10 },
      { key: "pigment", label: "Pigment", value: 20 },
    ]);
    expect(bodyTraits({ eye: 300, armor: 4 })).toEqual([
      { key: "armour", label: "Armour", value: 4 },
      { key: "eye_range", label: "Eye range", value: 255 },
    ]);
  });

  it("turns body bytes into sprite features", () => {
    const body = new Uint8Array(16);
    body[7] = 255;
    body[4] = 200;
    body[8] = 200;
    const shape = spriteShape(body);
    expect(shape.spikes).toBe(12);
    expect(shape.flagella).toBe(3);
    expect(shape.eyes).toBe(2);
    expect(spriteShape(new Uint8Array(16)).spikes).toBe(0);
  });

  it("makes colours from hue bytes", () => {
    expect(hueColor(0, 1, 0.5)).toBe(0xff0000);
    expect(hueColor(128, 1, 0.5)).toBe(0x00ffff);
  });
});

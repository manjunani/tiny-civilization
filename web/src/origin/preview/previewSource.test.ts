import { describe, expect, it } from "vitest";
import type { TerrainView } from "../../sim/types";
import { decodeOriginFrame } from "../frameCodec";
import { normalizeOrganismDetail, normalizeOriginTree } from "../normalize";
import { createPreviewOriginSource } from "./previewSource";

function oceanTerrain(): TerrainView {
  const width = 256;
  const height = 96;
  return {
    width,
    height,
    tiles: Array.from({ length: width * height }, (_, index) => (index % width < 20 ? 2 : index % 7 === 0 ? 9 : 0)),
    map: "Earth",
    flags: new Array(width * height).fill(0),
    labels: [],
    lat_top: 72,
    lon0: -180,
    deg_per_tile: 1.5,
  };
}

function run(seed: number, steps: number[]) {
  const source = createPreviewOriginSource(() => oceanTerrain());
  source.init({ seed, max_organisms: 1500, mutation_rate: 0.06, start: "Ocean" });
  for (const ticks of steps) source.step(ticks);
  return source;
}

describe("preview origin source", () => {
  it("is deterministic for a seed and call sequence", () => {
    const steps = [64, 64, 200, 13, 500];
    expect(Array.from(run(7, steps).frame())).toEqual(Array.from(run(7, steps).frame()));
    expect(Array.from(run(8, steps).frame())).not.toEqual(Array.from(run(7, steps).frame()));
  });

  it("speaks the D3 frame layout and stays under the cap", () => {
    const source = run(42, Array.from({ length: 40 }, () => 100));
    const frame = decodeOriginFrame(source.frame());
    expect(frame.count).toBeGreaterThan(0);
    expect(frame.count).toBeLessThanOrEqual(1500);
    expect(frame.tail.stats.organisms).toBe(frame.count);
    expect(Math.max(...Array.from(frame.x))).toBeLessThan(1024);
    expect(Math.max(...Array.from(frame.y))).toBeLessThan(384);
  });

  it("answers inspect, tree and fields in the shapes the web expects", () => {
    const source = run(3, [300, 300]);
    const frame = decodeOriginFrame(source.frame());
    const detail = normalizeOrganismDetail(source.inspect(frame.x[0] ?? 0, frame.y[0] ?? 0));
    expect(detail?.rules.length).toBeGreaterThan(0);
    expect(detail?.body.find((trait) => trait.key === "pigment")).toBeDefined();
    const tree = normalizeOriginTree(source.tree());
    expect(tree.nodes.length).toBeGreaterThan(0);
    expect(tree.nodes[0]?.body?.length).toBe(16);
    expect(source.fields("light").length).toBe(256 * 96);
  });
});

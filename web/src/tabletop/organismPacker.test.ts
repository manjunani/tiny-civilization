import { describe, expect, it } from "vitest";
import { hueColor } from "../origin/body";
import { decodeOriginFrame, emptyColumns, encodeOriginFrame } from "../origin/frameCodec";
import { ORGANISM_FLAGS, type DecodedOriginFrame } from "../origin/types";
import { continuousToLocal, layoutFor } from "./layout";
import { bondSegments, emptyPacked, growCapacity, MIN_ORGANISM_DIAMETER_M, organismDiameter, packOrganisms } from "./organismPacker";

const layout = layoutFor(256, 96, true);
const flat = () => 0.002;

interface Organism {
  x: number;
  y: number;
  species: number;
  colony?: number;
  size?: number;
  hue?: number;
  flags?: number;
}

function tcofFrame(tick: number, organisms: readonly Organism[]): DecodedOriginFrame {
  const columns = emptyColumns(organisms.length);
  organisms.forEach((organism, index) => {
    columns.x[index] = organism.x;
    columns.y[index] = organism.y;
    columns.species[index] = organism.species;
    columns.colony[index] = organism.colony ?? 0;
    columns.size[index] = organism.size ?? 0;
    columns.hue[index] = organism.hue ?? 0;
    columns.flags[index] = organism.flags ?? 0;
    columns.energy[index] = 100;
  });
  const bytes = encodeOriginFrame({ ...columns, tick, count: organisms.length, speciesAlive: 1, tailJson: {} });
  return decodeOriginFrame(bytes);
}

function at(array: Float32Array, index: number): [number, number, number] {
  return [array[index * 3] as number, array[index * 3 + 1] as number, array[index * 3 + 2] as number];
}

describe("packOrganisms", () => {
  it("places TCOF records at their sub-lattice centres on the table", () => {
    const frame = tcofFrame(1, [{ x: 0, y: 0, species: 3, hue: 0 }, { x: 1023, y: 383, species: 4, hue: 128 }]);
    const packed = packOrganisms(emptyPacked(4), frame, frame.count, layout, flat);
    const first = continuousToLocal(layout, 0.5 / 4, 0.5 / 4);
    const last = continuousToLocal(layout, 1023.5 / 4, 383.5 / 4);
    expect(packed.count).toBe(2);
    expect(at(packed.next, 0)[0]).toBeCloseTo(first.x, 6);
    expect(at(packed.next, 0)[2]).toBeCloseTo(first.z, 6);
    expect(at(packed.next, 1)[0]).toBeCloseTo(last.x, 6);
    expect(at(packed.next, 1)[1]).toBeCloseTo(0.002, 6);
    expect(at(packed.prev, 0)).toEqual(at(packed.next, 0));
  });

  it("colours by the hue byte and sizes by the size byte", () => {
    const frame = tcofFrame(1, [{ x: 8, y: 8, species: 1, hue: 128, size: 255 }]);
    const packed = packOrganisms(emptyPacked(1), frame, frame.count, layout, flat);
    const rgb = hueColor(128, 0.78, 0.6);
    expect(packed.color[0]).toBeCloseTo(((rgb >> 16) & 0xff) / 255, 5);
    expect(packed.color[2]).toBeCloseTo((rgb & 0xff) / 255, 5);
    expect(packed.size[0]).toBeCloseTo(organismDiameter(layout, 255), 9);
    expect(organismDiameter(layout, 0)).toBeGreaterThanOrEqual(MIN_ORGANISM_DIAMETER_M);
  });

  it("blends from the last position when the same organism moves a little", () => {
    const first = tcofFrame(1, [{ x: 100, y: 100, species: 7 }]);
    const second = tcofFrame(2, [{ x: 102, y: 101, species: 7 }]);
    let packed = packOrganisms(emptyPacked(2), first, first.count, layout, flat);
    const before = at(packed.next, 0);
    packed = packOrganisms(packed, second, second.count, layout, flat);
    expect(at(packed.prev, 0)).toEqual(before);
    expect(at(packed.next, 0)[0]).toBeGreaterThan(before[0]);
  });

  it("snaps instead of sliding when the slot holds a new species or jumps far", () => {
    const first = tcofFrame(1, [{ x: 100, y: 100, species: 7 }, { x: 200, y: 200, species: 2 }]);
    const second = tcofFrame(2, [{ x: 101, y: 100, species: 9 }, { x: 600, y: 200, species: 2 }]);
    let packed = packOrganisms(emptyPacked(2), first, first.count, layout, flat);
    packed = packOrganisms(packed, second, second.count, layout, flat);
    expect(at(packed.prev, 0)).toEqual(at(packed.next, 0));
    expect(at(packed.prev, 1)).toEqual(at(packed.next, 1));
  });

  it("grows past its capacity and forgets slots that emptied", () => {
    const many = tcofFrame(1, Array.from({ length: 9 }, (_, index) => ({ x: index * 4, y: 0, species: 1 })));
    const small = emptyPacked(2);
    const grown = packOrganisms(small, many, many.count, layout, flat);
    expect(grown).not.toBe(small);
    expect(grown.capacity).toBe(growCapacity(2, 9));
    const fewer = tcofFrame(2, [{ x: 0, y: 0, species: 1 }]);
    const shrunk = packOrganisms(grown, fewer, fewer.count, layout, flat);
    expect(shrunk).toBe(grown);
    expect(shrunk.count).toBe(1);
    expect(shrunk.species[1]).toBe(-1);
  });
});

describe("bondSegments", () => {
  it("links bonded neighbours of the same colony only", () => {
    const bonded = ORGANISM_FLAGS.bonded;
    const frame = tcofFrame(1, [
      { x: 10, y: 10, species: 1, colony: 5, flags: bonded },
      { x: 12, y: 10, species: 1, colony: 5, flags: bonded },
      { x: 14, y: 10, species: 1, colony: 6, flags: bonded },
      { x: 11, y: 11, species: 1, colony: 5, flags: 0 },
      { x: 400, y: 10, species: 1, colony: 5, flags: bonded },
    ]);
    const packed = packOrganisms(emptyPacked(8), frame, frame.count, layout, flat);
    const out = new Float32Array(60);
    const segments = bondSegments(frame, frame.count, packed, layout, out);
    expect(segments).toBe(1);
    expect(out[0]).toBeCloseTo(packed.next[0] as number, 9);
    expect(out[3]).toBeCloseTo(packed.next[3] as number, 9);
  });
});

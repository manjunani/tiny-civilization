import { describe, expect, it } from "vitest";
import type { Frame } from "../../sim/types";
import { MAX_PINNED } from "../contract";
import { expressPair } from "../dna";
import { testCitizen, testDetail, testFrame } from "../testFrames";
import { PREVIEW_LOCI, inheritGenotype, founderGenotype, locusIndex } from "./genes";
import { PreviewStorySource } from "./previewSource";

const LINEAGE: Record<number, number[]> = { 5: [1, 2], 6: [1, 2], 9: [5, 7], 1: [], 2: [], 7: [] };

function makeSource(frame: Frame, seed = 42) {
  return new PreviewStorySource({
    seed: () => seed,
    frame: () => frame,
    inspect: (id) => (frame.citizens.some((citizen) => citizen.id === id) ? testDetail(id, LINEAGE[id] ?? []) : null),
  });
}

const frame = testFrame(1500, [1, 2, 5, 6, 7, 9, 12, 15].map((id) => testCitizen(id)));

describe("preview story source", () => {
  it("is deterministic for the same seed and frame", () => {
    const first = makeSource(frame).trace({ limit: 50 });
    const second = makeSource(frame).trace({ limit: 50 });
    expect(first).toEqual(second);
    expect(first.records.length).toBeGreaterThan(0);
  });

  it("filters, orders newest first and pages", () => {
    const source = makeSource(frame);
    const all = source.trace({ citizen: 5, limit: 500 });
    expect(all.records.every((record) => record.citizen === 5)).toBe(true);
    for (let index = 1; index < all.records.length; index += 1) {
      expect(all.records[index - 1]!.tick).toBeGreaterThanOrEqual(all.records[index]!.tick);
    }
    const page = source.trace({ citizen: 5, offset: 3, limit: 4 });
    expect(page.records).toEqual(all.records.slice(3, 7));
    expect(page.total).toBe(all.total);
    const oldest = source.trace({ citizen: 5, oldest_first: true, limit: 1 });
    expect(oldest.records[0]!.tick).toBe(all.records[all.records.length - 1]!.tick);
    const switches = source.trace({ citizen: 5, switches_only: true, limit: 500 });
    expect(switches.records.every((record) => record.flags.switch)).toBe(true);
    const windowed = source.trace({ citizen: 5, from: 1400, to: 1450, limit: 500 });
    expect(windowed.records.every((record) => record.tick >= 1400 && record.tick <= 1450)).toBe(true);
  });

  it("samples one in eight unless pinned, and caps pins at eight", () => {
    const source = makeSource(frame);
    const full = source.trace({ citizen: 9, limit: 500 }).total;
    const sampledBefore = source.trace({ limit: 500 }).records.filter((record) => record.citizen === 9).length;
    expect(sampledBefore).toBeLessThan(full);
    expect(source.pin(9).ok).toBe(true);
    const sampledAfter = source.trace({ limit: 500, oldest_first: true }).total;
    expect(sampledAfter).toBeGreaterThan(sampledBefore);
    expect(source.pin(999).ok).toBe(false);
    const many = testFrame(100, Array.from({ length: 12 }, (_, index) => testCitizen(index + 100)));
    const crowded = makeSource(many);
    for (let index = 0; index < MAX_PINNED; index += 1) expect(crowded.pin(index + 100).ok).toBe(true);
    expect(crowded.pin(110).ok).toBe(false);
    expect(crowded.unpin(100).ok).toBe(true);
    expect(crowded.pin(110).ok).toBe(true);
  });

  it("computes stats whose shares sum to one", () => {
    const stats = makeSource(frame).stats({ bucket: "Day" });
    expect(stats.total.decisions).toBeGreaterThan(0);
    const sum = Object.values(stats.total.choice_share).reduce((total, share) => total + share, 0);
    expect(sum).toBeCloseTo(1, 6);
    expect(stats.windows.length).toBeGreaterThan(1);
    expect(stats.bucket_days).toBe(1);
    expect(stats.total.flip_flop_rate).toBeLessThanOrEqual(stats.total.switch_rate);
  });

  it("inherits one allele from each parent", () => {
    const source = makeSource(frame);
    const view = source.genealogy({ citizen: 9, up: 2, down: 0 })!;
    const child = view.people.find((person) => person.id === 9)!;
    const mother = view.people.find((person) => person.id === 5)!;
    const father = view.people.find((person) => person.id === 7)!;
    expect(child.parents).toEqual([5, 7]);
    expect(view.people.find((person) => person.id === 1)?.generation).toBe(-2);
    let mutated = 0;
    child.dna.forEach((pair, locus) => {
      const fromMother = mother.dna[locus]!.includes(pair[0]);
      const fromFather = father.dna[locus]!.includes(pair[1]);
      if (!fromMother || !fromFather) mutated += 1;
    });
    expect(mutated).toBeLessThanOrEqual(2);
  });

  it("finds descendants and marks carriers", () => {
    const source = makeSource(frame);
    const locus = PREVIEW_LOCI[locusIndex("WONDER")]!;
    const view = source.genealogy({ citizen: 1, up: 0, down: 2, carrier: { locus: "wonder", allele: locus.alleles[0]!.name } })!;
    const ids = view.people.map((person) => person.id).sort((a, b) => a - b);
    expect(ids).toEqual([1, 5, 6, 9]);
    for (const person of view.people) {
      const pair = person.dna[locusIndex("WONDER")]!;
      expect(person.carrier).toBe(pair[0] === 0 || pair[1] === 0);
    }
    expect(source.genealogy({ citizen: 999 })).toBeNull();
  });

  it("gives allele rows that sum to one and an overlay per living citizen", () => {
    const source = makeSource(frame);
    const history = source.alleles({});
    expect(history.years.length).toBe(3);
    for (const year of history.years) {
      for (const row of year.frequencies) expect(row.reduce((total, share) => total + share, 0)).toBeCloseTo(1, 6);
    }
    const overlay = source.geneOverlay("MARK")!;
    expect(overlay.map((entry) => entry.id)).toEqual(frame.citizens.map((citizen) => citizen.id));
    const mark = PREVIEW_LOCI[locusIndex("MARK")]!;
    for (const entry of overlay) expect(entry.allele).toBe(expressPair(mark, entry.pair).allele);
    expect(source.geneOverlay("NOPE")).toBeNull();
  });

  it("keeps genotypes stable across seeds only when the seed matches", () => {
    expect(founderGenotype(1, 5)).toEqual(founderGenotype(1, 5));
    expect(founderGenotype(1, 5)).not.toEqual(founderGenotype(2, 5));
    const child = inheritGenotype(3, 9, founderGenotype(3, 1), founderGenotype(3, 2));
    expect(child).toHaveLength(16);
  });
});

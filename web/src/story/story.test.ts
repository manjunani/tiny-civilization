import { describe, expect, it } from "vitest";
import { mergeFrames } from "../sim/merge";
import { normalizeFrame } from "../sim/normalize";
import type { Frame } from "../sim/types";
import { boxHasSpoken, mergeContact } from "./contact";
import type { ContactMessage, TraceRecord } from "./contract";
import { dnaEntriesFromPairs, expressPair } from "./dna";
import {
  normalizeAlleleHistory,
  normalizeDnaEntries,
  normalizeGeneOverlay,
  normalizeGenealogy,
  normalizeLoci,
  normalizeTraceQueryResult,
  normalizeTraceStats,
} from "./normalize";
import { PREVIEW_LOCI } from "./preview/genes";
import { contentHeight, indexAt, pageCovers, pageFor, rowTop, visibleRange, type RowLayout } from "./virtual";
import { whyLine } from "./why";

const RECORD = {
  tick: 2875,
  citizen: 12,
  name: "Karo",
  settlement: 3,
  choice: "Work",
  reason: "Rescore",
  goal: "Gather",
  options: [
    { choice: "Work", score: 71 },
    { choice: "Socialise", score: 52 },
    { choice: "Wander", score: 5 },
  ],
  hunger: 31,
  energy: 64,
  warmth: 100,
  flags: { hunger_alarm: false, tired_alarm: false, cold_alarm: false, night: false, adult: true, carrying_food: true, switch: true, flip_flop: false },
  target: { x: 140, y: 51 },
};

function message(id: number, replies: ContactMessage["replies"] = []): ContactMessage {
  return { id, tick: id * 24, day: id, route: "Handshake", settlement: 3, from: "Ashford", text: `day ${id}`, first_page: null, replies };
}

describe("story normalizers", () => {
  it("reads the interface's trace query shape", () => {
    const result = normalizeTraceQueryResult({ total: 731, offset: 0, limit: 100, records: [RECORD, { junk: true }] });
    expect(result.total).toBe(731);
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({ citizen: 12, choice: "Work", goal: "Gather", target: { x: 140, y: 51 } });
    expect(result.records[0]!.options[1]).toEqual({ choice: "Socialise", score: 52 });
  });

  it("tolerates tagged enums, tuple options and missing fields", () => {
    const result = normalizeTraceQueryResult({ records: [{ tick: 4, citizen: 2, choice: { type: "Rest" }, options: [["Rest", 9]], target: [3, 4] }] });
    const record = result.records[0]!;
    expect(record.choice).toBe("Rest");
    expect(record.reason).toBe("Rescore");
    expect(record.options).toEqual([{ choice: "Rest", score: 9 }]);
    expect(record.target).toEqual({ x: 3, y: 4 });
    expect(result.total).toBe(1);
  });

  it("reads stats with null plan length", () => {
    const stats = normalizeTraceStats({
      bucket_days: 7,
      pinned: [12],
      total: { start_tick: 0, end_tick: 28800, decisions: 51234, choice_share: { Work: 0.41 }, reason_mix: { Rescore: 0.55 }, plan_length_hours: null, switch_rate: 0.48, flip_flop_rate: 0.04 },
      windows: [{ start_tick: 0, end_tick: 168, decisions: 912 }],
    });
    expect(stats.total.plan_length_hours).toBeNull();
    expect(stats.windows[0]!.choice_share).toEqual({});
    expect(stats.pinned).toEqual([12]);
  });

  it("reads loci, dna, genealogy, alleles and overlays", () => {
    const loci = normalizeLoci([{ locus: "bond", group: "Personality", acts_on: "sociability", alleles: [{ index: 3, name: "Kindred", effect: 0.97, rank: 0, rare_recessive: true }, { index: 0, name: "Warm", effect: 0.72, rank: 2 }] }]);
    expect(loci[0]!.locus).toBe("BOND");
    expect(loci[0]!.group).toBe("personality");
    expect(loci[0]!.alleles.map((allele) => allele.index)).toEqual([0, 3]);
    expect(normalizeDnaEntries([{ locus: "BOND", alleles: ["Warm", "Aloof"], pair: [0, 2], expressed: "Warm", value: 0.72 }])![0]!.pair).toEqual([0, 2]);
    expect(normalizeDnaEntries([])).toBeNull();
    const genealogy = normalizeGenealogy({ root: 57, people: [{ id: 57, name: "Karo", died: null, parents: [12, 19], dna: [[0, 2]], generation: 0, carrier: true }] });
    expect(genealogy!.people[0]).toMatchObject({ alive: true, carrier: true, dna: [[0, 2]] });
    expect(normalizeGenealogy(null)).toBeNull();
    const history = normalizeAlleleHistory({ years: [{ year: 2, frequencies: [[0.5, 0.5]] }, { year: 0, population: 40, frequencies: [[1, 0]] }] });
    expect(history.years.map((year) => year.year)).toEqual([0, 2]);
    expect(normalizeGeneOverlay([{ id: 12, allele: 1, pair: [1, 3], value: 1 }])).toEqual([{ id: 12, allele: 1, pair: [1, 3], value: 1 }]);
    expect(normalizeGeneOverlay(null)).toBeNull();
  });

  it("carries wave 4 frame fields through normalizeFrame", () => {
    const frame = normalizeFrame({
      tick: 10,
      stats: { escape_route: "Breakout", machine: { stage: "SelfImproving", capability: 2.41, alignment: 0.56, aligned: true } },
      settlements: [{ id: 3, name: "Ashford", known: ["Tools"], progress: [{ tech: "Pottery", fraction: 0.42, leader: 17 }] }],
      contact: [{ id: 4, tick: 26508, day: 1104, route: "Handshake", from: "Ashford", text: "Is anyone there?", first_page: "We hear you." }],
    } as unknown as Frame);
    expect(frame.stats.escape_route).toBe("Breakout");
    expect(frame.stats.machine).toMatchObject({ stage: "SelfImproving", aligned: true, singularity_tick: null });
    expect(frame.settlements[0]!.known).toEqual(["Tools"]);
    expect(frame.settlements[0]!.progress).toEqual([{ tech: "Pottery", fraction: 0.42, leader: 17 }]);
    expect(frame.contact![0]).toMatchObject({ id: 4, first_page: "We hear you.", replies: [] });
    const older = normalizeFrame({ tick: 1 } as unknown as Frame);
    expect(older.stats.escape_route).toBeNull();
    expect(older.contact).toBeUndefined();
  });
});

describe("contact messages", () => {
  it("merges by id, keeps replies and caps", () => {
    const merged = mergeContact([message(1, [{ agent_id: 3, name: "Wren", tick: 30, text: "We hear you" }]), message(2)], [message(1), message(3)]);
    expect(merged.map((entry) => entry.id)).toEqual([1, 2, 3]);
    expect(merged[0]!.replies).toHaveLength(1);
    const capped = mergeContact([], Array.from({ length: 10 }, (_, index) => message(index)), 4);
    expect(capped.map((entry) => entry.id)).toEqual([6, 7, 8, 9]);
    expect(boxHasSpoken(null, 0)).toBe(false);
    expect(boxHasSpoken("Handshake", 0)).toBe(true);
    expect(boxHasSpoken(null, 2)).toBe(true);
  });

  it("survives frame merging in the worker", () => {
    const base = normalizeFrame({ tick: 1 } as unknown as Frame);
    const first = { ...base, contact: [message(1)] };
    const second = { ...base, tick: 2, contact: [message(2)] };
    expect(mergeFrames(first, second).contact!.map((entry) => entry.id)).toEqual([1, 2]);
    expect(mergeFrames(base, base).contact).toBeUndefined();
  });
});

describe("why line", () => {
  it("explains a hungry walk to the storehouse", () => {
    const record: TraceRecord = {
      ...RECORD,
      choice: "WithdrawFood",
      reason: "NeedInterrupt",
      goal: null,
      options: [],
      flags: { ...RECORD.flags, hunger_alarm: true, carrying_food: false },
    } as TraceRecord;
    expect(whyLine(record)).toBe("Going to the storehouse: hungry, carrying nothing");
  });

  it("names the runner-up when it re-scored", () => {
    expect(whyLine(RECORD as TraceRecord)).toBe("Working (gather): weighed it over visiting friends");
    expect(whyLine(null)).toBeNull();
  });
});

describe("dominance", () => {
  const bond = PREVIEW_LOCI[0]!;
  it("expresses the higher rank, averages equal ranks", () => {
    expect(expressPair(bond, [0, 3])).toMatchObject({ allele: 0, name: "Warm" });
    expect(expressPair(bond, [3, 3])).toMatchObject({ allele: 3, name: "Kindred" });
    const tie = expressPair(bond, [2, 1]);
    expect(tie.name).toBe("Aloof/Steady");
    expect(tie.value).toBeCloseTo((0.3 + 0.5) / 2, 6);
    expect(dnaEntriesFromPairs(PREVIEW_LOCI, [[0, 3]])).toHaveLength(1);
  });
});

describe("virtual rows", () => {
  const layout: RowLayout = { total: 100, rowHeight: 30, expandedIndex: 10, expandedExtra: 90 };
  it("places rows around an expanded one", () => {
    expect(rowTop(layout, 10)).toBe(300);
    expect(rowTop(layout, 11)).toBe(420);
    expect(contentHeight(layout)).toBe(3090);
    expect(indexAt(layout, 350)).toBe(10);
    expect(indexAt(layout, 420)).toBe(11);
    expect(indexAt(layout, 99999)).toBe(99);
  });

  it("covers the viewport with overscan and pages around it", () => {
    const range = visibleRange({ ...layout, expandedIndex: null }, 600, 300, 5);
    expect(range).toEqual({ start: 15, end: 35 });
    const page = pageFor(range, 120, 500);
    expect(page.offset).toBeLessThanOrEqual(15);
    expect(page.offset + page.limit).toBeGreaterThanOrEqual(35);
    expect(pageCovers({ offset: page.offset, records: new Array(page.limit), total: 100 }, range)).toBe(true);
    expect(pageCovers({ offset: 40, records: new Array(10), total: 100 }, range)).toBe(false);
    expect(visibleRange({ ...layout, total: 0 }, 0, 300, 5)).toEqual({ start: 0, end: 0 });
  });
});

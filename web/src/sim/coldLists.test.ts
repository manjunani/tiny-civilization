import { describe, expect, it } from "vitest";
import { mergeColdFrames, readColdLists, resolveColdLists, type ColdState } from "./coldLists";
import { fillFrameDelta } from "./frameDelta";
import { mergeFrames } from "./merge";
import { normalizeFrame } from "./normalize";
import type { Frame } from "./types";

const rivalry = (a: number, b: number) => ({ a, b, score: -60, since_year: 2, cause: "land" });
const grave = (citizen: number) => ({ citizen, name: `C${citizen}`, x: 1, y: 1, died_year: 3 });

function frame(tick: number, extra: Record<string, unknown> = {}): Frame {
  return normalizeFrame({ tick, settlements: [], ...extra } as unknown as Frame);
}

function resolveAll(frames: Frame[]): { frame: Frame; state: ColdState | null } {
  let state: ColdState | null = null;
  let last = frames[0] as Frame;
  for (const entry of frames) {
    const resolved = resolveColdLists(state, entry);
    state = resolved.state;
    last = resolved.frame;
  }
  return { frame: last, state };
}

describe("reading cold lists", () => {
  it("treats a frame without versions as full, so a missing list is empty", () => {
    const read = readColdLists({ tick: 1, rivalries: [rivalry(1, 2)] });
    expect(read.meta.split).toBe(false);
    expect(read.meta.sent).toContain("graves");
    expect(read.lists.rivalries).toHaveLength(1);
  });

  it("finds lists under cold, in version wrappers and with per-list versions", () => {
    const read = readColdLists({ tick: 1, cold: { rivalries: [rivalry(1, 2)], versions: { rivalries: 3, graves: 7 } }, graves: { version: 8, items: [grave(4)] } });
    expect(read.meta.split).toBe(true);
    expect(read.meta.sent.sort()).toEqual(["graves", "rivalries"]);
    expect(read.meta.versions).toMatchObject({ rivalries: 3, graves: 8 });
    expect(read.lists.graves[0]?.citizen).toBe(4);
  });

  it("treats a first frame as full even when it carries versions", () => {
    expect(readColdLists({ tick: 1, first: true, versions: { graves: 2 } }).meta.split).toBe(false);
  });
});

describe("merging cold lists by version", () => {
  it("keeps the last lists while hot frames leave them out", () => {
    const { frame: resolved } = resolveAll([
      frame(1, { versions: { rivalries: 1, graves: 1 }, rivalries: [rivalry(1, 2)], graves: [grave(9)] }),
      frame(2, { versions: { rivalries: 1, graves: 1 } }),
      frame(3, { versions: { rivalries: 1, graves: 1 } }),
    ]);
    expect(resolved.rivalries).toHaveLength(1);
    expect(resolved.graves?.[0]?.citizen).toBe(9);
  });

  it("takes a list with a newer version and ignores a stale one", () => {
    const { frame: newer } = resolveAll([
      frame(1, { versions: { rivalries: 4 }, rivalries: [rivalry(1, 2)] }),
      frame(2, { versions: { rivalries: 5 }, rivalries: [rivalry(1, 2), rivalry(3, 4)] }),
    ]);
    expect(newer.rivalries).toHaveLength(2);
    const { frame: stale } = resolveAll([
      frame(1, { versions: { rivalries: 5 }, rivalries: [rivalry(1, 2), rivalry(3, 4)] }),
      frame(2, { versions: { rivalries: 4 }, rivalries: [rivalry(9, 8)] }),
    ]);
    expect(stale.rivalries?.map((entry) => entry.a)).toEqual([1, 3]);
  });

  it("empties a list whose version moved on without the list, and accepts it when it arrives", () => {
    const { frame: emptied, state } = resolveAll([
      frame(1, { versions: { rivalries: 2 }, rivalries: [rivalry(1, 2)] }),
      frame(2, { versions: { rivalries: 3 } }),
    ]);
    expect(emptied.rivalries).toEqual([]);
    const later = resolveColdLists(state, frame(3, { versions: { rivalries: 3 }, rivalries: [rivalry(5, 6)] }));
    expect(later.frame.rivalries?.[0]?.a).toBe(5);
  });

  it("lets a full frame replace everything, even with older lists absent", () => {
    const { frame: full } = resolveAll([frame(1, { versions: { graves: 9 }, graves: [grave(1)] }), frame(2, { graves: [grave(2)] })]);
    expect(full.graves?.map((entry) => entry.citizen)).toEqual([2]);
    const { frame: cleared } = resolveAll([frame(1, { versions: { graves: 9 }, graves: [grave(1)] }), frame(2, {})]);
    expect(cleared.graves).toEqual([]);
  });

  it("starts from a hot frame without inventing versions it never saw lists for", () => {
    const first = resolveColdLists(null, frame(1, { versions: { graves: 4 } }));
    expect(first.frame.graves).toEqual([]);
    expect(first.state.versions.graves).toBeUndefined();
    const next = resolveColdLists(first.state, frame(2, { versions: { graves: 4 }, graves: [grave(7)] }));
    expect(next.frame.graves?.[0]?.citizen).toBe(7);
  });

  it("carries an earlier cold update through playback coalescing", () => {
    const older = frame(1, { versions: { graves: 2 }, graves: [grave(3)] });
    const newer = frame(2, { versions: { graves: 2 } });
    const merged = mergeFrames(older, newer);
    expect(merged.graves?.[0]?.citizen).toBe(3);
    expect(merged.cold?.sent).toContain("graves");
    const moved = mergeColdFrames(older, frame(3, { versions: { graves: 3 } }));
    expect(moved.graves).toBeUndefined();
  });

  it("does not let the delta filler resurrect an old cold list", () => {
    const previous = { tick: 1, citizens: [{ id: 1 }], rivalries: [rivalry(1, 2)], versions: { rivalries: 1 } };
    const filled = fillFrameDelta(previous, { tick: 2, versions: { rivalries: 2 } });
    expect(filled.citizens).toEqual([{ id: 1 }]);
    expect(filled.rivalries).toBeUndefined();
  });
});

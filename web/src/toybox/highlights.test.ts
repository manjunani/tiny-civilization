import { describe, expect, it } from "vitest";
import type { CivEvent } from "../sim/types";
import {
  buildTimeline,
  cameraAt,
  CUT_MS,
  framePick,
  highlightScore,
  OUTRO_MS,
  pickHighlights,
  REEL_MS,
  reelWindow,
  segmentAt,
  TITLE_MS,
  wrappedDelta,
  type CameraPlan,
} from "./highlights";

function event(id: number, tick: number, kind: string, x = 10, y = 10, citizens: number[] = []): CivEvent {
  return { id, tick, kind: kind as CivEvent["kind"], text: `${kind} ${id}`, citizens, x, y };
}

describe("highlight selection", () => {
  it("scores with the director weights and ignores calm or unlocated events", () => {
    expect(highlightScore(event(1, 0, "Season"))).toBe(0);
    expect(highlightScore(event(2, 0, "Death"))).toBeGreaterThan(highlightScore(event(3, 0, "Birth")));
    const picked = pickHighlights([event(1, 10, "Season"), event(2, 20, "Death", 0, 0), event(3, 30, "Birth")], { fromTick: 0, toTick: 100 });
    expect(picked.map((entry) => entry.event.id)).toEqual([3]);
  });

  it("keeps only the window, drops near-duplicates in time and space, and returns chronological order", () => {
    const events = [
      event(1, 5, "Escape", 50, 50),
      event(2, 1000, "Famine", 10, 10),
      event(3, 1010, "Famine", 11, 11),
      event(4, 1500, "Schism", 80, 20),
      event(5, 3000, "Raid", 10, 10),
    ];
    const picked = pickHighlights(events, { fromTick: 500, toTick: 4000 }, 6);
    expect(picked.map((entry) => entry.event.id)).toEqual([2, 4, 5]);
  });

  it("prefers variety by penalising a kind already picked", () => {
    const events = [event(1, 0, "Death", 0.5, 1), event(2, 400, "Death", 40, 1), event(3, 800, "Death", 80, 1), event(4, 1200, "Discovery", 120, 1)];
    const picked = pickHighlights(events, { fromTick: 0, toTick: 2000 }, 3);
    const kinds = picked.map((entry) => entry.event.kind);
    expect(kinds.filter((kind) => kind === "Death")).toHaveLength(2);
    expect(kinds).toContain("Discovery");
  });

  it("wraps distance across the seam of a wrapping world", () => {
    expect(wrappedDelta(250, 5, 256)).toBe(11);
    expect(wrappedDelta(5, 250, 256)).toBe(-11);
    expect(wrappedDelta(5, 250, null)).toBe(245);
    const seam = pickHighlights([event(1, 0, "Famine", 255, 5), event(2, 10, "Famine", 1, 5)], { fromTick: 0, toTick: 100 }, 6, 256);
    expect(seam).toHaveLength(1);
  });

  it("caps the count and the window length", () => {
    const events = Array.from({ length: 20 }, (_, index) => event(index + 1, index * 400, "Discovery", index * 20, 5));
    expect(pickHighlights(events, { fromTick: 0, toTick: 1e9 }, 4)).toHaveLength(4);
    const window = reelWindow(events, 7200, 10, 720);
    expect(window).toEqual({ fromTick: 0, toTick: 7200, coveredFromTick: 0 });
    expect(reelWindow([], 72_000, 500, 720).fromTick).toBe(72_000 - 50 * 720);
  });
});

describe("reel timeline", () => {
  it("fills exactly thirty seconds with a title, one segment per moment and an outro", () => {
    const timeline = buildTimeline(5);
    expect(timeline[0]).toEqual({ kind: "title", start: 0, end: TITLE_MS });
    expect(timeline.filter((segment) => segment.kind === "moment")).toHaveLength(5);
    expect(timeline[timeline.length - 1]).toEqual({ kind: "outro", start: REEL_MS - OUTRO_MS, end: REEL_MS });
    for (let index = 1; index < timeline.length; index += 1) expect(timeline[index]?.start).toBeCloseTo(timeline[index - 1]?.end ?? -1, 6);
    expect(buildTimeline(0).map((segment) => segment.kind)).toEqual(["title", "outro"]);
  });

  it("finds the segment and local progress for any time, clamping past the end", () => {
    const timeline = buildTimeline(2);
    expect(segmentAt(timeline, 0).segment.kind).toBe("title");
    const middle = segmentAt(timeline, TITLE_MS + 10);
    expect(middle.segment).toMatchObject({ kind: "moment", index: 0 });
    expect(middle.local).toBe(10);
    const after = segmentAt(timeline, REEL_MS + 5000);
    expect(after.segment.kind).toBe("outro");
    expect(after.progress).toBe(1);
  });

  it("cuts from the overview to each target with an eased move and lands on it", () => {
    const timeline = buildTimeline(2);
    const plan: CameraPlan = {
      overview: { x: 128, y: 48, tilePx: 4 },
      targets: [
        { x: 250, y: 10, tilePx: 20 },
        { x: 6, y: 30, tilePx: 20 },
      ],
      worldWidth: 256,
    };
    expect(cameraAt(timeline, 0, plan)).toMatchObject({ x: 128, y: 48 });
    const landed = cameraAt(timeline, TITLE_MS + CUT_MS + 1, plan);
    expect(landed.x).toBeCloseTo(250, 3);
    expect(landed.tilePx).toBeGreaterThanOrEqual(20);
    const second = timeline[2] as { start: number };
    const crossing = cameraAt(timeline, second.start + CUT_MS / 2, plan);
    expect(crossing.x < 6 || crossing.x > 250).toBe(true);
    const dip = cameraAt(timeline, second.start + CUT_MS / 2, plan);
    expect(dip.tilePx).toBeLessThan(20);
    const end = cameraAt(timeline, REEL_MS, plan);
    expect(end.x).toBeCloseTo(128, 3);
    expect(end.tilePx).toBeCloseTo(4, 3);
  });

  it("picks neighbouring snapshot frames to interpolate between", () => {
    expect(framePick(1, 0.7)).toEqual({ a: 0, b: 0, f: 0 });
    expect(framePick(5, 0)).toEqual({ a: 0, b: 1, f: 0 });
    expect(framePick(5, 1)).toEqual({ a: 4, b: 4, f: 0 });
    const middle = framePick(5, 0.5);
    expect(middle.a).toBe(2);
    expect(middle.f).toBeCloseTo(0, 6);
  });
});

import { describe, expect, it } from "vitest";
import type { EarthLine } from "./earthAssets";
import { bucketZoom, clipPolyline, fillRing, riverKind, strokePieces, strokeScreenPx, wrapOffsets, zoomBucket } from "./earthVectors";

const RECT = { left: 0, top: 0, right: 256, bottom: 96 };

function rounded(points: Float32Array): number[] {
  return Array.from(points, (value) => Math.round(value * 1000) / 1000);
}

describe("polyline clipping", () => {
  it("keeps a ring that lies inside the map closed and whole", () => {
    const ring = Float32Array.from([10, 10, 20, 10, 20, 20, 10, 20]);
    const pieces = clipPolyline(ring, true, RECT);
    expect(pieces).toHaveLength(1);
    expect(pieces[0]!.closed).toBe(true);
    expect(rounded(pieces[0]!.points)).toEqual([10, 10, 20, 10, 20, 20, 10, 20]);
  });

  it("cuts lines at the map edge without inventing an edge stroke", () => {
    const line = Float32Array.from([10, -10, 10, 10, 30, 10]);
    const pieces = clipPolyline(line, false, RECT);
    expect(pieces).toHaveLength(1);
    expect(rounded(pieces[0]!.points)).toEqual([10, 0, 10, 10, 30, 10]);
    expect(pieces[0]!.closed).toBe(false);
  });

  it("drops lines entirely outside the map", () => {
    expect(clipPolyline(Float32Array.from([10, -10, 30, -5]), false, RECT)).toEqual([]);
    expect(clipPolyline(Float32Array.from([1, 1]), false, RECT)).toEqual([]);
  });

  it("joins the pieces of a clipped ring that starts inside", () => {
    const ring = Float32Array.from([10, 10, 10, -10, 20, -10, 20, 10]);
    const pieces = clipPolyline(ring, true, RECT);
    expect(pieces).toHaveLength(1);
    expect(pieces[0]!.closed).toBe(false);
    expect(rounded(pieces[0]!.points)).toEqual([20, 0, 20, 10, 10, 10, 10, 0]);
  });
});

describe("wrap at the seam", () => {
  it("draws only the copies that reach the map", () => {
    expect(wrapOffsets(10, 20, 256)).toEqual([0]);
    expect(wrapOffsets(250, 262, 256)).toEqual([-256, 0]);
    expect(wrapOffsets(-4, 3, 256)).toEqual([0, 256]);
  });

  it("splits a ring that crosses the seam into two pieces on either edge", () => {
    const line: EarthLine = { closed: true, rank: 0, runs: [Float32Array.from([250, 10, 262, 10, 262, 20, 250, 20])] };
    const pieces = strokePieces(line, 256, 96);
    const xs = pieces.flatMap((piece) => Array.from(piece.points).filter((_, index) => index % 2 === 0));
    expect(Math.min(...xs)).toBeCloseTo(0, 6);
    expect(Math.max(...xs)).toBeCloseTo(256, 6);
    expect(xs.every((x) => x >= 0 && x <= 256)).toBe(true);
    expect(pieces.some((piece) => rounded(piece.points).includes(6))).toBe(true);
    expect(pieces.some((piece) => rounded(piece.points).includes(250))).toBe(true);
    expect(pieces.every((piece) => !piece.closed)).toBe(true);
  });

  it("strokes the runs of a ring split at the antimeridian as open lines but fills them as one ring", () => {
    const line: EarthLine = {
      closed: true,
      rank: 0,
      runs: [Float32Array.from([149.3, 10, 140, 12, 149.3, 14]), Float32Array.from([149.3, 14, 149.3, 10])],
    };
    const pieces = strokePieces(line, 256, 96);
    expect(pieces).toHaveLength(2);
    expect(pieces.every((piece) => !piece.closed)).toBe(true);
    expect(rounded(fillRing(line))).toEqual([149.3, 10, 140, 12, 149.3, 14, 149.3, 14, 149.3, 10]);
  });
});

describe("stroke widths", () => {
  it("buckets zoom in half octaves", () => {
    expect(zoomBucket(1)).toBe(0);
    expect(zoomBucket(2)).toBe(2);
    expect(zoomBucket(1.4)).toBe(1);
    expect(zoomBucket(0.5)).toBe(-2);
    expect(bucketZoom(zoomBucket(4))).toBe(4);
    expect(Number.isFinite(zoomBucket(0))).toBe(true);
  });

  it("keeps coastlines thin from far to near and rivers ranked by size", () => {
    expect(strokeScreenPx("coast", 2)).toBeCloseTo(0.8, 9);
    expect(strokeScreenPx("coast", 112)).toBeCloseTo(1.8, 9);
    expect(strokeScreenPx("coast", 16)).toBeGreaterThan(strokeScreenPx("coast", 8));
    expect(strokeScreenPx("river1", 16)).toBeGreaterThan(strokeScreenPx("river2", 16));
    expect(strokeScreenPx("river2", 16)).toBeGreaterThan(strokeScreenPx("river3", 16));
    expect([riverKind(1), riverKind(2), riverKind(3)]).toEqual(["river1", "river2", "river3"]);
  });
});

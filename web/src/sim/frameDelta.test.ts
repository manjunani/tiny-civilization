import { describe, expect, it } from "vitest";
import { fillFrameDelta, isFrameMessageType } from "./frameDelta";

describe("frame deltas", () => {
  it("keeps the last known world for keys a delta leaves out", () => {
    const full = { tick: 10, citizens: [{ id: 1 }], settlements: [{ id: 2 }], events: [{ id: 5 }], tile_changes: [{ x: 1 }] };
    const delta = { tick: 12, events: [{ id: 6 }] };
    expect(fillFrameDelta(full, delta)).toEqual({ tick: 12, citizens: [{ id: 1 }], settlements: [{ id: 2 }], events: [{ id: 6 }] });
  });

  it("passes full frames through unchanged", () => {
    const full = { tick: 20, citizens: [], events: [] };
    expect(fillFrameDelta({ tick: 10, citizens: [{ id: 1 }] }, full)).toEqual(full);
    expect(fillFrameDelta(null, full)).toBe(full);
  });

  it("does not stitch across a world restart", () => {
    const restart = { tick: 1, events: [] };
    expect(fillFrameDelta({ tick: 900, citizens: [{ id: 1 }] }, restart)).toBe(restart);
  });

  it("accepts frame and delta message types", () => {
    expect(isFrameMessageType("frame")).toBe(true);
    expect(isFrameMessageType("delta")).toBe(true);
    expect(isFrameMessageType("terrain")).toBe(false);
  });
});

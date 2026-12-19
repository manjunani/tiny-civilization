import { describe, expect, it } from "vitest";
import { drawerFocusOffset, laneView, remainingAfterPause, tickerMode } from "./lane";

const toasts = [1, 2, 3];

describe("notification lane", () => {
  it("shows only the banner while one is up", () => {
    expect(laneView({ bannerShowing: true, speed: 16, playing: true, toasts })).toEqual({ kind: "banner" });
    expect(laneView({ bannerShowing: true, speed: 256, playing: true, toasts })).toEqual({ kind: "banner" });
  });

  it("keeps at most two toasts, newest last", () => {
    expect(laneView({ bannerShowing: false, speed: 16, playing: true, toasts })).toEqual({ kind: "toasts", items: [2, 3] });
  });

  it("turns into a one-line ticker at Years and Ages", () => {
    expect(laneView({ bannerShowing: false, speed: 64, playing: true, toasts })).toEqual({ kind: "ticker", item: 3 });
    expect(laneView({ bannerShowing: false, speed: 256, playing: true, toasts })).toEqual({ kind: "ticker", item: 3 });
    expect(tickerMode(16, true)).toBe(false);
    expect(tickerMode(256, false)).toBe(false);
  });

  it("is empty with nothing to say", () => {
    expect(laneView({ bannerShowing: false, speed: 16, playing: true, toasts: [] })).toEqual({ kind: "empty" });
  });

  it("keeps the unspent time when a toast is hovered", () => {
    expect(remainingAfterPause(6000, 1000, 3500)).toBe(3500);
    expect(remainingAfterPause(6000, 1000, 9000)).toBe(0);
  });
});

describe("Go with an open drawer", () => {
  it("centres the target in the map area left of the drawer", () => {
    expect(drawerFocusOffset({ width: 1440, height: 900 }, true)).toEqual({ x: -176, y: 0 });
  });

  it("lifts the target above the bottom sheet on narrow screens", () => {
    expect(drawerFocusOffset({ width: 800, height: 600 }, true)).toEqual({ x: 0, y: -156 });
  });

  it("does not offset when no drawer is open", () => {
    expect(drawerFocusOffset({ width: 1440, height: 900 }, false)).toEqual({ x: 0, y: 0 });
  });
});

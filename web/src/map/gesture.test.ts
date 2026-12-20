import { describe, expect, it } from "vitest";
import { applyPinch, pickRadiusFor, pinchStep } from "./gesture";

describe("touch pinch", () => {
  it("zooms by the change in finger spread around their midpoint", () => {
    const step = pinchStep({ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 50, y: 100 }, { x: 250, y: 100 });
    expect(step).toEqual({ factor: 2, centerX: 150, centerY: 100, panX: 0, panY: 0 });
    const camera = applyPinch({ x: 0, y: 0, zoom: 1 }, step, 0.5, 8);
    expect(camera).toEqual({ zoom: 2, x: -150, y: -100 });
  });

  it("pans with a two-finger drag", () => {
    const step = pinchStep({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 20, y: 30 }, { x: 120, y: 30 });
    expect(step.factor).toBe(1);
    expect(applyPinch({ x: 5, y: 5, zoom: 1 }, step, 0.5, 8)).toEqual({ zoom: 1, x: 25, y: 35 });
  });

  it("clamps zoom and ignores collapsed fingers", () => {
    expect(applyPinch({ x: 0, y: 0, zoom: 4 }, { factor: 10, centerX: 0, centerY: 0, panX: 0, panY: 0 }, 0.5, 8).zoom).toBe(8);
    expect(pinchStep({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 }, { x: 90, y: 0 }).factor).toBe(1);
  });

  it("widens the tap target for fingers", () => {
    expect(pickRadiusFor("touch", 14)).toBe(22);
    expect(pickRadiusFor("mouse", 14)).toBe(14);
  });
});

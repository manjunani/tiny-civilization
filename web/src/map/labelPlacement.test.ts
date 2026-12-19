import { describe, expect, it } from "vitest";
import { placeLabels, type LabelCandidate } from "./labelPlacement";

const VIEW = { left: 0, top: 0, right: 800, bottom: 600 };

function candidate(key: string, x: number, y: number, priority: number, slide = false, width = 80): LabelCandidate<string> {
  return { key, x, y, width, height: 14, anchorY: 0.5, priority, slide };
}

describe("label placement", () => {
  it("drops the lower priority label when two overlap", () => {
    const placed = placeLabels([candidate("Sahara", 400, 300, 3000), candidate("AFRICA", 410, 304, 4000)], VIEW);
    expect(placed.map((entry) => entry.key)).toEqual(["AFRICA"]);
  });

  it("keeps labels that do not touch", () => {
    const placed = placeLabels([candidate("A", 100, 100, 1), candidate("B", 300, 100, 1)], VIEW);
    expect(placed).toHaveLength(2);
  });

  it("slides an ocean label inside the edge instead of cutting it", () => {
    const [placed] = placeLabels([candidate("PACIFIC", 10, 300, 5000, true, 120)], VIEW);
    expect(placed?.x).toBeGreaterThanOrEqual(60);
  });

  it("hides a fixed label that would be cut off", () => {
    expect(placeLabels([candidate("Ironford", 790, 300, 10000, false, 60)], VIEW)).toEqual([]);
  });

  it("skips anchors outside the view", () => {
    expect(placeLabels([candidate("Far", -50, 300, 5000, true)], VIEW)).toEqual([]);
  });

  it("respects reserved HUD areas", () => {
    const placed = placeLabels([candidate("Under the pill", 400, 30, 5000)], VIEW, 3, [{ left: 300, top: 0, right: 500, bottom: 60 }]);
    expect(placed).toEqual([]);
  });
});

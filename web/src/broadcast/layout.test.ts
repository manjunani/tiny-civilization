import { describe, expect, it } from "vitest";
import { captureLayout, dimBars, insideRect, ladderView, overlayLayout, reelRegions, safeFrame, scaleLayout, type Rect } from "./layout";

const WIDE = { width: 1600, height: 900 };

function within(inner: Rect, outer: Rect): boolean {
  return inner.x >= outer.x - 0.01 && inner.y >= outer.y - 0.01 && inner.x + inner.width <= outer.x + outer.width + 0.01 && inner.y + inner.height <= outer.y + outer.height + 0.01;
}

describe("safe frame", () => {
  it("is a centred 9:16 rect inside the view with margins", () => {
    const safe = safeFrame(WIDE);
    expect(safe.width / safe.height).toBeCloseTo(9 / 16, 5);
    expect(safe.y).toBeGreaterThan(0);
    expect(safe.x + safe.width / 2).toBeCloseTo(WIDE.width / 2, 5);
    expect(safe.y + safe.height).toBeLessThan(WIDE.height);
  });

  it("fits a tall narrow view by width", () => {
    const safe = safeFrame({ width: 300, height: 1200 });
    expect(safe.width).toBeLessThanOrEqual(300);
    expect(safe.width / safe.height).toBeCloseTo(9 / 16, 5);
  });

  it("dims the four bars around it", () => {
    const safe = safeFrame(WIDE);
    const bars = dimBars(WIDE, safe);
    const area = bars.reduce((total, bar) => total + bar.width * bar.height, 0);
    expect(area + safe.width * safe.height).toBeCloseTo(WIDE.width * WIDE.height, 0);
  });
});

describe("overlay presets", () => {
  it("16:9 has every broadcast region on screen and the ticker clear of the minimap", () => {
    const layout = overlayLayout("16:9", WIDE);
    const view = { x: 0, y: 0, width: WIDE.width, height: WIDE.height };
    for (const rect of [layout.topBar, layout.ladder, layout.ticker, layout.bug, layout.minimap, layout.exit, layout.lowerThird, layout.bigCaption]) {
      expect(rect).not.toBeNull();
      expect(within(rect as Rect, view)).toBe(true);
    }
    expect((layout.ticker as Rect).x + (layout.ticker as Rect).width).toBeLessThan((layout.minimap as Rect).x);
    expect(layout.lowerThird.y + layout.lowerThird.height).toBeLessThanOrEqual((layout.ticker as Rect).y);
    expect(layout.plates).toBe(true);
    expect(layout.safe).toBeNull();
  });

  it("9:16 reflows the overlay inside the safe frame with no minimap", () => {
    const layout = overlayLayout("9:16", WIDE);
    const safe = layout.safe as Rect;
    expect(safe).not.toBeNull();
    for (const rect of [layout.topBar, layout.ladder, layout.ticker, layout.bug, layout.lowerThird, layout.bigCaption]) {
      expect(within(rect as Rect, safe)).toBe(true);
    }
    expect(layout.minimap).toBeNull();
    expect((layout.topBar as Rect).y).toBeLessThan((layout.ticker as Rect).y);
  });

  it("clean keeps only captions and the exit", () => {
    const layout = overlayLayout("clean", WIDE);
    expect([layout.topBar, layout.ladder, layout.ticker, layout.bug, layout.minimap, layout.safe]).toEqual([null, null, null, null, null, null]);
    expect(layout.exit).not.toBeNull();
    expect(layout.plates).toBe(false);
  });

  it("off has no exit and keeps the lower third above the normal HUD", () => {
    const layout = overlayLayout("off", WIDE);
    expect(layout.exit).toBeNull();
    expect(layout.lowerThird.y + layout.lowerThird.height).toBeLessThanOrEqual(WIDE.height - 100);
  });

  it("survives a zero-size view", () => {
    const layout = overlayLayout("16:9", { width: 0, height: 0 });
    expect(Number.isFinite(layout.unit)).toBe(true);
  });
});

describe("capture layouts", () => {
  it("scales the screen layout to the output for full frames", () => {
    const layout = captureLayout("16:9", { width: 3200, height: 1800 }, false, WIDE);
    const screen = overlayLayout("16:9", WIDE);
    expect((layout.topBar as Rect).width).toBeCloseTo((screen.topBar as Rect).width * 2, 5);
    expect(scaleLayout(screen, 2).unit).toBeCloseTo(screen.unit * 2, 5);
  });

  it("uses the whole vertical output as the reel frame", () => {
    const output = { width: 1080, height: 1920 };
    const layout = captureLayout("9:16", output, true, WIDE);
    const regions = reelRegions({ x: 0, y: 0, width: 1080, height: 1920 });
    expect(layout.safe).toBeNull();
    expect(layout.topBar).toEqual(regions.topBar);
    expect(captureLayout("clean", output, true, WIDE).ticker).toBeNull();
  });
});

describe("ladder view", () => {
  const names = [
    { rung: 1, name: "Literacy" },
    { rung: 2, name: "Surplus" },
  ];
  it("names the reached and next rungs", () => {
    expect(ladderView(1, names).label).toBe("Escape Ladder 1/6: Literacy, next Surplus");
    expect(ladderView(0, names).label).toBe("Escape Ladder 0/6: next Literacy");
    expect(ladderView(9, names).rung).toBe(6);
    expect(ladderView(3, names).fraction).toBeCloseTo(0.5, 5);
  });

  it("checks points against an optional rect", () => {
    expect(insideRect({ x: 5, y: 5 }, null)).toBe(true);
    expect(insideRect({ x: 5, y: 5 }, { x: 10, y: 0, width: 5, height: 5 })).toBe(false);
  });
});

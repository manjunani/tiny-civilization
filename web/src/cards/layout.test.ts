import { describe, expect, it } from "vitest";
import type { CardContent } from "./cardData";
import { CARD_ACCENTS, CARD_SIZES, footerText, layoutCard, wrapText, type Measure } from "./layout";

const measure: Measure = (text, font) => {
  const size = Number(/(\d+)px/.exec(font)?.[1] ?? 10);
  return text.length * size * 0.5;
};

const content = (overrides: Partial<CardContent>): CardContent => ({
  kind: "citizen",
  overline: "Citizen",
  title: "Golu",
  subtitle: "34, leader of Thornmoor",
  quote: "“Sado took my patch of berries”",
  facts: [{ label: "Best friend", value: "Nin" }],
  lines: ["Remembered in year 2"],
  year: 5,
  ...overrides,
});

describe("card layout", () => {
  it("wraps words to the width and clamps with an ellipsis", () => {
    expect(wrapText("one two three four", "10px x", 45, measure, 4)).toEqual(["one two", "three", "four"]);
    const clamped = wrapText("one two three four five six", "10px x", 45, measure, 2);
    expect(clamped).toHaveLength(2);
    expect(clamped[1]?.endsWith("…")).toBe(true);
    expect(measure(clamped[1] ?? "", "10px x")).toBeLessThanOrEqual(45);
    expect(wrapText("supercalifragilistic", "10px x", 40, measure, 1)[0]?.endsWith("…")).toBe(true);
    expect(wrapText("anything", "10px x", 40, measure, 0)).toEqual([]);
    expect(wrapText("   ", "10px x", 40, measure, 3)).toEqual([]);
  });

  it("sizes both formats and keeps every run inside the card", () => {
    for (const format of ["4:5", "9:16"] as const) {
      const layout = layoutCard(content({ lines: Array.from({ length: 60 }, (_, index) => `Line ${index} of a long chronicle that goes on`) }), format, measure, { seed: 42, year: 5 });
      expect(layout.width).toBe(CARD_SIZES[format].width);
      expect(layout.height).toBe(CARD_SIZES[format].height);
      for (const run of layout.texts) {
        expect(run.y).toBeLessThanOrEqual(layout.height - 40);
        expect(run.x + measure(run.text, run.font)).toBeLessThanOrEqual(layout.width - 40);
      }
      const footer = layout.texts[layout.texts.length - 1];
      expect(footer?.text).toBe("Tiny Civilization · seed 42 · Year 5");
      const bodies = layout.texts.filter((run) => run !== footer && run.text.startsWith("Line"));
      expect(Math.max(...bodies.map((run) => run.y))).toBeLessThan(footer?.y ?? 0);
    }
  });

  it("gives the vertical card more room than the feed card", () => {
    const tall = layoutCard(content({ lines: Array.from({ length: 60 }, () => "A line") }), "9:16", measure, { seed: null, year: 1 });
    const square = layoutCard(content({ lines: Array.from({ length: 60 }, () => "A line") }), "4:5", measure, { seed: null, year: 1 });
    expect(tall.texts.length).toBeGreaterThan(square.texts.length);
  });

  it("colours by kind and writes the footer", () => {
    expect(layoutCard(content({ kind: "era" }), "4:5", measure, { seed: 1, year: 1 }).accent).toBe(CARD_ACCENTS.era);
    expect(new Set(Object.values(CARD_ACCENTS)).size).toBe(5);
    expect(footerText({ seed: null, year: 0 })).toBe("Tiny Civilization · Year 1");
  });
});

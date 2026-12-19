import { describe, expect, it } from "vitest";
import { chronicleDate, chronicleFileName, chronicleToMarkdown, escapeMarkdown, type ChronicleMeta } from "./chronicle";
import type { ChronicleEntry } from "./types";

const meta: ChronicleMeta = { seed: 42, mode: "Freedom", scenario: null, ticksPerYear: 720, source: "local" };

function entry(tick: number, era: string, title: string, text = ""): ChronicleEntry {
  return { tick, era, title, text };
}

describe("chronicleToMarkdown", () => {
  it("groups entries by era in tick order with dates", () => {
    const markdown = chronicleToMarkdown(
      [
        entry(800, "Agrarian", "Agrarian era", "Farms spread"),
        entry(10, "Stone", "Ashford founded", "Three houses by the river"),
        entry(30, "Stone", "Year summary"),
      ],
      meta,
    );
    expect(markdown).toContain("# Tiny Civilization chronicle");
    expect(markdown).toContain("Seed 42 · Freedom mode · local world.");
    const stone = markdown.indexOf("## Stone era");
    const agrarian = markdown.indexOf("## Agrarian era");
    expect(stone).toBeGreaterThan(0);
    expect(agrarian).toBeGreaterThan(stone);
    expect(markdown).toContain("- **Year 1, day 1** (tick 10) **Ashford founded**: Three houses by the river");
    expect(markdown).toContain("- **Year 1, day 2** (tick 30) **Year summary**\n");
    expect(markdown).toContain("- **Year 2, day 4** (tick 800) **Agrarian era**: Farms spread");
  });

  it("escapes markdown and strips control characters from sim text", () => {
    expect(escapeMarkdown("a*b_c\n# [x]\u0007")).toBe("a\\*b\\_c \\# \\[x\\]");
  });

  it("says when the chronicle is empty", () => {
    expect(chronicleToMarkdown([], { ...meta, seed: null, source: "live" })).toContain("The chronicle is empty");
  });

  it("names the file after the seed or the source", () => {
    expect(chronicleFileName(meta)).toBe("tiny-civilization-chronicle-seed-42.md");
    expect(chronicleFileName({ seed: null, source: "live" })).toBe("tiny-civilization-chronicle-live.md");
  });

  it("computes year and day from ticks", () => {
    expect(chronicleDate(0, 720)).toBe("Year 1, day 1");
    expect(chronicleDate(719, 720)).toBe("Year 1, day 30");
    expect(chronicleDate(720, 720)).toBe("Year 2, day 1");
  });
});

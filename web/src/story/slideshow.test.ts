import { describe, expect, it } from "vitest";
import type { ChronicleEntry } from "../sim/types";
import { arcSlides, buildSlides, chunkCount, showEnded, showProgress, slideAt, slideProgress, slideStart, SLIDESHOW_MS } from "./slideshow";

const entry = (year: number, text: string): ChronicleEntry => ({ tick: (year - 1) * 720 + 5, era: "Stone", title: "Founding", text });

describe("recap slideshow", () => {
  it("opens with the recap and follows with 2 to 4 arc slides", () => {
    const chronicle = Array.from({ length: 14 }, (_, index) => entry(index + 1, `Thing ${index + 1}.`));
    const slides = buildSlides({ title: "Previously on Thornmoor", lines: ["a", "b"] }, chronicle);
    expect(slides[0]).toMatchObject({ heading: "Previously on Thornmoor", lines: ["a", "b"] });
    expect(slides.length).toBe(5);
    expect(slides[1]?.heading).toBe("Years 3 to 5");
    expect(slides[4]?.lines).toEqual(["Thing 12.", "Thing 13.", "Thing 14."]);
  });

  it("splits a short chronicle into at least two slides when it can", () => {
    expect(chunkCount(0)).toBe(0);
    expect(chunkCount(1)).toBe(1);
    expect(chunkCount(2)).toBe(2);
    expect(chunkCount(3)).toBe(2);
    expect(chunkCount(7)).toBe(3);
    expect(chunkCount(40)).toBe(4);
    const slides = arcSlides([entry(2, "One."), entry(4, ""), entry(9, "Three.")]);
    expect(slides.map((slide) => slide.heading)).toEqual(["Years 2 to 4", "Year 9"]);
    expect(slides[0]?.lines).toEqual(["One.", "Founding"]);
    expect(buildSlides({ title: "T", lines: [] }, []).length).toBe(1);
  });

  it("advances over fifteen seconds", () => {
    expect(SLIDESHOW_MS).toBe(15_000);
    expect(slideAt(0, 5)).toBe(0);
    expect(slideAt(2999, 5)).toBe(0);
    expect(slideAt(3000, 5)).toBe(1);
    expect(slideAt(20_000, 5)).toBe(4);
    expect(slideProgress(1500, 5)).toBeCloseTo(0.5);
    expect(slideStart(2, 5)).toBe(6000);
    expect(showProgress(7500)).toBe(0.5);
    expect(showEnded(14_999)).toBe(false);
    expect(showEnded(15_000)).toBe(true);
  });
});

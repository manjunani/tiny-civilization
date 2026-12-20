import { describe, expect, it } from "vitest";
import { CURATED_GALLERY, galleryFile, MAX_GALLERY_ENTRIES, mergeGallery, parseGallery } from "./gallery";

describe("seed gallery", () => {
  it("ships a curated list with hooks and valid settings", () => {
    expect(CURATED_GALLERY.length).toBeGreaterThanOrEqual(10);
    for (const entry of CURATED_GALLERY) {
      expect(entry.hook.length).toBeGreaterThan(0);
      expect(entry.title.length).toBeGreaterThan(0);
      expect(Number.isInteger(entry.seed)).toBe(true);
    }
    expect(new Set(CURATED_GALLERY.map((entry) => entry.key)).size).toBe(CURATED_GALLERY.length);
    const nile = CURATED_GALLERY.find((entry) => entry.seed === 42);
    expect(nile?.settings).toMatchObject({ map: "Earth", start: "Nile", mode: "Freedom" });
  });

  it("round-trips a personal gallery through its file", () => {
    const mine = CURATED_GALLERY.slice(0, 3);
    const parsed = parseGallery(JSON.parse(JSON.stringify(galleryFile(mine))));
    expect(parsed.map((entry) => entry.key)).toEqual(mine.map((entry) => entry.key));
    expect(parsed.map((entry) => entry.hook)).toEqual(mine.map((entry) => entry.hook));
  });

  it("drops bad entries, clamps settings and cleans text from an untrusted file", () => {
    const parsed = parseGallery({
      format: "tiny-civilization-gallery",
      version: 1,
      entries: [
        { seed: -1, hook: "negative" },
        { seed: 1.5 },
        { seed: 2 ** 33 },
        "junk",
        { seed: 9, map: "Mars", mode: "Chaos", citizens: 9999, title: "<b>bold</b>\u0007", hook: "x".repeat(500) },
        { seed: 9, map: "Mars", mode: "Chaos", citizens: 9999 },
        { seed: 10, map: "Earth", cradle: "Atlantis", mode: "Directive", scenario: "Pandemic" },
      ],
    });
    expect(parsed).toHaveLength(2);
    const first = parsed[0];
    expect(first?.settings).toMatchObject({ map: "Island", mode: "Freedom", citizens: 50 });
    expect(first?.title).toBe("<b>bold</b>");
    expect(first?.hook.length).toBeLessThanOrEqual(140);
    expect(parsed[1]?.settings).toMatchObject({ map: "Earth", start: null, mode: "Directive", scenario: "Pandemic" });
  });

  it("refuses files that are not galleries or are too long", () => {
    expect(() => parseGallery({ format: "tiny-civilization-exhibit", version: 1 })).toThrow();
    expect(() => parseGallery({ format: "tiny-civilization-gallery", version: 1 })).toThrow(/no list/);
    expect(() => parseGallery({ format: "tiny-civilization-gallery", version: 1, entries: Array.from({ length: MAX_GALLERY_ENTRIES + 1 }, (_, seed) => ({ seed })) })).toThrow(/more than/);
  });

  it("merges without duplicates and stops at the cap", () => {
    const merged = mergeGallery(CURATED_GALLERY.slice(0, 2), CURATED_GALLERY.slice(1, 4));
    expect(merged).toHaveLength(4);
  });

  it("stamps seeds with the simulation version they were picked on", () => {
    expect(CURATED_GALLERY.every((entry) => entry.simVersion === "5")).toBe(true);
    const mine = parseGallery({ format: "tiny-civilization-gallery", version: 1, entries: [{ seed: 3, sim: 4 }, { seed: 4 }, { seed: 5, sim: "v 5!" }] });
    expect(mine.map((entry) => entry.simVersion)).toEqual(["4", null, null]);
    const again = parseGallery(JSON.parse(JSON.stringify(galleryFile(mine))));
    expect(again.map((entry) => entry.simVersion)).toEqual(["4", null, null]);
  });
});

import { describe, expect, test } from "vitest";
import type { CivEvent } from "../sim/types";
import { annalRows, arcCards, eraBands, normalizeWorldStory, STORY_CAPS, textParts, type StoryPlaces } from "./story";

const places: StoryPlaces = {
  events: [{ id: 51, tick: 1500, kind: "Famine", text: "Larkbrook starved", citizens: [], x: 30, y: 12 } as CivEvent, { id: 52, tick: 1600, kind: "Reading", text: "Mira read", citizens: [7], x: 0, y: 0 } as CivEvent],
  citizens: [{ id: 7, x: 11, y: 9, name: "Mira" }],
  settlements: [{ id: 2, x: 40, y: 20, name: "Larkbrook" }],
  houses: [{ id: 5, settlement: 2, name: "House of Wren" }],
};

function arc(id: number, patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    kind: "Life",
    title: `Arc ${id}`,
    status: "Closed",
    began_year: 2,
    ended_year: 6,
    entities: [{ kind: "Citizen", id: 7 }],
    chapters: [{ year: 3, event: 0, text: "A chapter" }],
    summary: "A summary",
    ...patch,
  };
}

describe("story arcs model", () => {
  test("orders open arcs first, then by their latest chapter", () => {
    const story = normalizeWorldStory({
      arcs: [
        arc(1, { chapters: [{ year: 9, event: 0, text: "late" }] }),
        arc(2, { status: "Open", chapters: [{ year: 2, event: 0, text: "early" }] }),
        arc(3, { chapters: [{ year: 4, event: 0, text: "middle" }], ended_year: 4 }),
      ],
      annals: [],
      eras: [],
    })!;
    const cards = arcCards(story, places);
    expect(cards.map((card) => card.id)).toEqual([2, 1, 3]);
    expect(cards[0]?.open).toBe(true);
    expect(cards[0]?.years).toBe("Year 2 to now");
    expect(cards[2]?.years).toBe("Years 2 to 4");
  });

  test("caps arcs and chapters and keeps callbacks", () => {
    const chapters = Array.from({ length: 30 }, (_, index) => ({ year: index, event: 0, text: `Chapter ${index}`, callback: index === 1 ? "Remember Year 3: they met at the well" : undefined }));
    const story = normalizeWorldStory({ arcs: Array.from({ length: 40 }, (_, index) => arc(index + 1, { chapters })) })!;
    expect(story.arcs).toHaveLength(STORY_CAPS.arcs);
    const card = arcCards(story, places)[0]!;
    expect(card.chapters).toHaveLength(STORY_CAPS.chapters);
    expect(card.chapters[1]?.callback).toBe("Remember Year 3: they met at the well");
    expect(card.chapters[0]?.callback).toBeNull();
  });

  test("resolves jump targets from events, citizens, settlements and houses", () => {
    const story = normalizeWorldStory({
      arcs: [
        arc(1, { chapters: [{ year: 3, event: 51, text: "The famine" }, { year: 4, event: 52, text: "The reading" }, { year: 5, event: 99, text: "Gone event" }] }),
        arc(2, { entities: [{ kind: "Settlement", id: 2 }] }),
        arc(3, { entities: [{ kind: "House", id: 5 }] }),
        arc(4, { entities: [{ kind: "Citizen", id: 404 }, { kind: "Settlement", id: 77 }] }),
      ],
    })!;
    const byId = new Map(arcCards(story, places).map((card) => [card.id, card]));
    const first = byId.get(1)!;
    expect(first.chapters[0]?.target).toEqual({ x: 30, y: 12, citizen: null, label: "where it happened" });
    expect(first.chapters[1]?.target).toEqual({ x: 11, y: 9, citizen: 7, label: "Mira" });
    expect(first.chapters[2]?.target).toEqual({ x: 11, y: 9, citizen: 7, label: "Mira" });
    expect(byId.get(2)?.target).toEqual({ x: 40, y: 20, citizen: null, label: "Larkbrook" });
    expect(byId.get(3)?.target).toEqual({ x: 40, y: 20, citizen: null, label: "House of Wren of Larkbrook" });
    expect(byId.get(4)?.target).toBeNull();
    expect(byId.get(4)?.chapters[0]?.target).toBeNull();
  });

  test("drops malformed entries and control characters", () => {
    expect(normalizeWorldStory(null)).toBeNull();
    expect(normalizeWorldStory([1, 2])).toBeNull();
    const story = normalizeWorldStory({
      arcs: [arc(1, { kind: "Saga" }), arc(2, { title: "" }), "nope", arc(3, { title: "Rise\u202e of\u0000 Wren", chapters: [{ year: 1, text: "" }, { year: 2, event: -4, text: "ok" }], entities: [{ kind: "Dragon", id: 1 }] })],
      annals: [{ year: 2, population: 30, settlements: 1, lines: ["a", 5, "b", "c", "d", "e"] }, { lines: ["no year"] }],
      eras: [{ era: "Stone", from_year: 1 }, { era: "", from_year: 3 }],
    })!;
    expect(story.arcs.map((entry) => entry.id)).toEqual([3]);
    expect(story.arcs[0]?.title).toBe("Rise of Wren");
    expect(story.arcs[0]?.chapters).toEqual([{ year: 2, event: 0, text: "ok", callback: null }]);
    expect(story.arcs[0]?.entities).toEqual([]);
    expect(story.annals).toHaveLength(1);
    expect(story.annals[0]?.lines).toEqual(["a", "b", "c", "d"]);
    expect(story.eras).toHaveLength(1);
  });

  test("splits quoted words for rendering", () => {
    expect(textParts('At the festival, Mira read from the diary of Wren: "The river rose at dawn"')).toEqual([
      { text: "At the festival, Mira read from the diary of Wren: ", quoted: false },
      { text: "The river rose at dawn", quoted: true },
    ]);
    expect(textParts("plain")).toEqual([{ text: "plain", quoted: false }]);
  });

  test("lists annals newest first and sizes era bands", () => {
    const story = normalizeWorldStory({
      annals: [{ year: 1, population: 30, settlements: 1, lines: ["x"] }, { year: 3, population: 1, settlements: 2, lines: [] }],
      eras: [{ era: "Agrarian", from_year: 5 }, { era: "Stone", from_year: 1, to_year: 5 }],
    })!;
    expect(annalRows(story).map((row) => row.heading)).toEqual(["Year 3 · 1 person · 2 settlements", "Year 1 · 30 people · 1 settlement"]);
    const bands = eraBands(story, 9);
    expect(bands.map((band) => [band.era, band.from, band.to, band.current])).toEqual([
      ["Stone", 1, 5, false],
      ["Agrarian", 5, 9, true],
    ]);
    expect(bands[0]?.share).toBeCloseTo(0.5);
  });
});

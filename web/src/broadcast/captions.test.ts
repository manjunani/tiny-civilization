import { describe, expect, it } from "vitest";
import type { CivEvent } from "../sim/types";
import { advanceCaptions, CAPTION_MS, captionFor, captionRule, captionsFromEvents, EMPTY_QUEUE, enqueueCaptions, MAX_QUEUE } from "./captions";

function event(id: number, kind: string, text = `${kind} ${id}`): CivEvent {
  return { id, tick: id, kind: kind as CivEvent["kind"], text, citizens: [], x: 1, y: 1 };
}

describe("caption rules", () => {
  it("covers births, deaths, discoveries and rungs", () => {
    expect(captionFor(event(1, "Birth"))?.tone).toBe("birth");
    expect(captionFor(event(2, "Death"))?.tone).toBe("death");
    expect(captionFor(event(3, "Discovery"))?.tone).toBe("discovery");
    expect(captionFor(event(4, "RungReached"))?.tone).toBe("rung");
  });

  it("reads unknown kinds by name and skips noise", () => {
    expect(captionRule("TabooFamine")?.tone).toBe("death");
    expect(captionRule("WonderBuilt")?.title).toBe("Wonder built");
    expect(captionRule("Season")).toBeNull();
    expect(captionRule("Sneezed")).toBeNull();
  });

  it("uses the event's own words, clipped", () => {
    const long = "x ".repeat(200);
    expect(captionFor(event(5, "Death", "Ana died of hunger at 34"))?.text).toBe("Ana died of hunger at 34");
    expect((captionFor(event(6, "Death", long))?.text.length ?? 0) <= 140).toBe(true);
    expect(captionFor(event(7, "Death", "  "))).toBeNull();
  });
});

describe("caption queue", () => {
  it("shows one at a time for about 3.5 s", () => {
    let state = enqueueCaptions(EMPTY_QUEUE, captionsFromEvents([event(1, "Death"), event(2, "Discovery")]), 0);
    expect(state.current).not.toBeNull();
    expect(state.queue).toHaveLength(1);
    state = advanceCaptions(state, CAPTION_MS - 1);
    expect(state.current?.key).toBe("event:1");
    state = advanceCaptions(state, CAPTION_MS);
    expect(state.current?.key).toBe("event:2");
    state = advanceCaptions(state, CAPTION_MS * 2 + 1);
    expect(state.current).toBeNull();
  });

  it("de-duplicates by event id and text", () => {
    const first = enqueueCaptions(EMPTY_QUEUE, captionsFromEvents([event(1, "Death", "same")]), 0);
    const again = enqueueCaptions(first, captionsFromEvents([event(1, "Death", "same"), event(9, "Death", "same")]), 10);
    expect(again.queue).toHaveLength(0);
  });

  it("drops births when busy and keeps the queue short by priority", () => {
    let state = enqueueCaptions(EMPTY_QUEUE, captionsFromEvents([event(1, "Death")]), 0);
    state = enqueueCaptions(state, captionsFromEvents([event(2, "Birth")]), 10);
    expect(state.queue).toHaveLength(0);
    const many = Array.from({ length: 8 }, (_, index) => event(10 + index, index % 2 === 0 ? "Discovery" : "RungReached"));
    state = enqueueCaptions(state, captionsFromEvents(many), 20);
    expect(state.queue.length).toBeLessThanOrEqual(MAX_QUEUE);
    expect(state.queue.every((entry) => entry.tone === "rung")).toBe(true);
  });
});

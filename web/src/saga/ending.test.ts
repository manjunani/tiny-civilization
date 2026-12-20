import { describe, expect, test } from "vitest";
import type { CivEvent, Ending } from "../sim/types";
import { capsuleWords, endingFor, endingKindOf, epitaphOf, newMoments, otherEndings, useCeremonyStore } from "./ending";

const event = (patch: Partial<CivEvent>): CivEvent => ({ id: 1, tick: 100, kind: "Ending", text: "", citizens: [], x: 3, y: 4, ...patch });
const archive = event({ id: 7, tick: 900, text: "Ending: Archive. In Larkbrook they sealed the archive. Their epitaph: Here lived the people who wrote things down" });

describe("ending ceremony moments", () => {
  test("reads the ending kind and epitaph from the event", () => {
    expect(endingKindOf(archive)).toBe("Archive");
    expect(endingKindOf(event({ text: "Ending: Doom." }))).toBeNull();
    expect(epitaphOf(archive)).toBe("Here lived the people who wrote things down");
  });

  test("opens one ceremony per ending kind and one capsule moment per world", () => {
    const found = event({ id: 9, kind: "CapsuleFound", text: "Ka dug up a jar. Inside: \"Here lived Ashford\"" });
    const moments = newMoments([archive, event({ id: 8, kind: "Death" }), archive, found], new Set());
    expect(moments.map((moment) => [moment.kind, moment.key])).toEqual([
      ["ending", "ending:Archive"],
      ["capsule", "capsule"],
    ]);
    expect(newMoments([archive], new Set(["ending:Archive"]))).toEqual([]);
    const store = useCeremonyStore.getState();
    store.reset();
    store.push([archive]);
    store.push([archive]);
    expect(useCeremonyStore.getState().queue).toHaveLength(1);
    useCeremonyStore.getState().dismiss();
    expect(useCeremonyStore.getState().queue).toHaveLength(0);
  });

  test("matches the frame's ending by tick, then by kind", () => {
    const endings: Ending[] = [
      { kind: "Uplink", title: "Ending: Uplink", year: 40, tick: 28000, ceremony: "", epitaph: "a" },
      { kind: "Archive", title: "Ending: Archive", year: 87, tick: 62000, ceremony: "", epitaph: "b" },
    ];
    expect(endingFor(archive, endings)?.kind).toBe("Archive");
    expect(endingFor(event({ tick: 28000, text: "x" }), endings)?.kind).toBe("Uplink");
    expect(endingFor(event({ text: "x" }), endings)).toBeNull();
    expect(otherEndings(endings[1]!, endings).map((entry) => entry.kind)).toEqual(["Uplink"]);
  });

  test("takes the capsule's words from the site, else the event", () => {
    const found = event({ kind: "CapsuleFound", text: "Ka dug up a jar. Inside: \"Here lived Ashford\"" });
    expect(capsuleWords(found, null)).toEqual({ epitaph: "Here lived Ashford", places: [], fromYear: null });
    const site = { x: 1, y: 1, buried_year: 2, found: true, found_year: 5, finder: 3, from_year: 87, ending: "Archive" as const, epitaph: "Site words", places: ["Ashford"] };
    expect(capsuleWords(found, site)).toEqual({ epitaph: "Site words", places: ["Ashford"], fromYear: 87 });
  });
});

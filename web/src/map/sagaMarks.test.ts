import { describe, expect, test } from "vitest";
import type { Frame, Settlement, Writing } from "../sim/types";
import { letterPlaces, sagaMarks, sagaSignature } from "./sagaMarks";

const settlements = [{ id: 1, name: "Larkbrook", x: 10, y: 12 } as Settlement, { id: 2, name: "Pinedale", x: 40, y: 8 } as Settlement];

function writing(patch: Partial<Writing>): Writing {
  return { id: 1, kind: "Diary", author: 5, author_name: "Wren", year: 3, place: 1, to: null, text: "", delivered: false, read_at: [], ...patch };
}

describe("saga map marks", () => {
  test("places institutions on their building, councils and quills on settlements, and the dig site", () => {
    const frame = {
      buildings: [{ id: 77, kind: "Institution", x: 11, y: 13, settlement: 1 }],
      settlements,
      institutions: [
        { id: 1, kind: "School", name: "School of Wren", founder: 5, founder_name: "Wren", settlement: 1, x: 0, y: 0, founded_year: 4, followers: 6, skill: "Teaching", doctrine: [], building: 77 },
      ],
      councils: [{ settlement: 2, members: [5, 6] }],
      writings: [writing({}), writing({ id: 2, place: 1 }), writing({ id: 3, kind: "Letter", place: 2 })],
      capsule: { x: 3, y: 4, buried_year: 2, found: false, found_year: null, finder: null, from_year: null, ending: null, epitaph: null, places: [] },
    } as unknown as Frame;
    const marks = sagaMarks(frame);
    expect(marks.institutions).toEqual([{ id: 1, kind: "School", name: "School of Wren", x: 11, y: 13 }]);
    expect(marks.councils).toEqual([{ x: 40, y: 8 }]);
    expect(marks.quills).toEqual([{ x: 10, y: 12 }]);
    expect(marks.capsule).toEqual({ x: 3, y: 4, found: false });
    const found = sagaMarks({ ...frame, capsule: { ...frame.capsule!, found: true } });
    expect(sagaSignature(found)).not.toBe(sagaSignature(marks));
  });

  test("finds settlements with letters waiting on the road", () => {
    const places = letterPlaces([writing({ kind: "Letter", place: 2 }), writing({ kind: "Letter", place: 1, delivered: true }), writing({ place: 1 })]);
    expect([...places]).toEqual([2]);
  });
});

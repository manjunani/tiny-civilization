import { describe, expect, test } from "vitest";
import { CAPSULE_MAX_BYTES, capsuleCanonical, capsuleCommandSafe, capsuleFileName, capsuleSummary, fnv1a64, parseCapsuleText, readCapsuleFile } from "./capsule";
import type { Capsule } from "../sim/types";

function sealed(patch: Partial<Capsule> = {}): Capsule {
  const capsule: Capsule = {
    v: 1,
    seed: 42,
    year: 87,
    ending: "Archive",
    epitaph: "Here lived the people of Ashford, who wrote things down.",
    people: ["Wren", "Golu"],
    places: ["Ashford"],
    techs: ["Tools", "Writing"],
    faith: "The river faith",
    motto: null,
    check: "",
    ...patch,
  };
  return { ...capsule, check: fnv1a64(capsuleCanonical(capsule)) };
}

describe("time capsule import", () => {
  test("accepts a sealed capsule", () => {
    const read = parseCapsuleText(JSON.stringify(sealed()));
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.capsule.places).toEqual(["Ashford"]);
      expect(capsuleCommandSafe(read)).toBe(true);
      expect(capsuleSummary(read.capsule).title).toBe("A world that ended by Archive in Year 87");
    }
  });

  test("hashes with 64-bit FNV-1a like the core", () => {
    expect(fnv1a64("")).toBe("cbf29ce484222325");
    expect(fnv1a64("a")).toBe("af63dc4c8601ec8c");
  });

  test("keeps a seed beyond 2^53 exact from the file text", () => {
    const capsule = sealed();
    const seedText = "18446744073709551000";
    const check = fnv1a64(capsuleCanonical({ ...capsule, seed: 0 }, seedText));
    const text = JSON.stringify({ ...capsule, check }).replace('"seed":42', `"seed":${seedText}`);
    const read = parseCapsuleText(text);
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.seedText).toBe(seedText);
      expect(capsuleCommandSafe(read)).toBe(false);
    }
  });

  test("refuses a tampered capsule", () => {
    const capsule = sealed();
    const read = parseCapsuleText(JSON.stringify({ ...capsule, epitaph: "Here lived someone else." }));
    expect(read).toEqual({ ok: false, error: expect.stringContaining("changed or damaged") });
  });

  test("refuses files that are too big, not JSON or the wrong shape", () => {
    expect(parseCapsuleText("x".repeat(CAPSULE_MAX_BYTES + 1))).toEqual({ ok: false, error: expect.stringContaining("at most 4096 bytes") });
    expect(parseCapsuleText("{nope")).toEqual({ ok: false, error: expect.stringContaining("not JSON") });
    expect(parseCapsuleText("[]")).toEqual({ ok: false, error: expect.stringContaining("no object") });
    expect(parseCapsuleText(JSON.stringify({ ...sealed(), script: "alert(1)" }))).toEqual({ ok: false, error: expect.stringContaining("script") });
    const { check: _check, ...unsealed } = sealed();
    expect(parseCapsuleText(JSON.stringify(unsealed))).toEqual({ ok: false, error: expect.stringContaining("lacks check") });
    expect(parseCapsuleText(JSON.stringify({ ...sealed(), v: 2 }))).toEqual({ ok: false, error: expect.stringContaining("version") });
  });

  test("refuses markup, control characters and unknown values", () => {
    expect(parseCapsuleText(JSON.stringify(sealed({ epitaph: "<img src=x onerror=alert(1)>" })))).toEqual({ ok: false, error: expect.stringContaining("markup") });
    expect(parseCapsuleText(JSON.stringify(sealed({ people: ["Wren\u202e"] })))).toEqual({ ok: false, error: expect.stringContaining("people") });
    expect(parseCapsuleText(JSON.stringify(sealed({ ending: "Doom" as Capsule["ending"] })))).toEqual({ ok: false, error: expect.stringContaining("ending") });
    expect(parseCapsuleText(JSON.stringify(sealed({ techs: ["Tools", "Tools"] })))).toEqual({ ok: false, error: expect.stringContaining("each once") });
    expect(parseCapsuleText(JSON.stringify(sealed({ places: Array.from({ length: 9 }, (_, i) => `Place ${i}`) })))).toEqual({ ok: false, error: expect.stringContaining("places") });
  });

  test("checks the file size before reading it", async () => {
    const big = new Blob(["x".repeat(CAPSULE_MAX_BYTES + 10)]);
    expect(await readCapsuleFile(big)).toEqual({ ok: false, error: expect.stringContaining("at most") });
    const good = new Blob([JSON.stringify(sealed())]);
    expect((await readCapsuleFile(good)).ok).toBe(true);
  });

  test("names the download after the seed and year", () => {
    expect(capsuleFileName(42, 87)).toBe("capsule-42-y87.json");
    expect(capsuleFileName("4/2", 3.7)).toBe("capsule-42-y3.json");
  });
});

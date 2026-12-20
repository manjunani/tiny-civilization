import { describe, expect, test } from "vitest";
import {
  approximateMeasure,
  decodePassportToken,
  PASSPORT_STAMP_CAP,
  PASSPORT_TOKEN_MAX,
  passportCardLayout,
  passportFileName,
  passportFromWorld,
  parseStrangerText,
  wrapText,
  type PassportModel,
} from "./passport";

function base64Url(text: string): string {
  const binary = Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join("");
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function token(payload: unknown, raw?: string): string {
  const text = raw ?? JSON.stringify(payload);
  return `${base64Url(text)}.c2lnbmF0dXJl`;
}

const valid = {
  v: 1,
  name: "Wren",
  lives: [
    { seed: 42, years: 31, occupation: "Farmer", friends: ["Golu", "Mira"], ending: "died of old age in Year 40" },
    { seed: 7, years: 12, occupation: "Scholar", friends: [], ending: "left in Year 15" },
  ],
  titles: ["teacher", "trusted oracle"],
};

describe("passport token", () => {
  test("decodes a valid token without verifying it", () => {
    const read = decodePassportToken(`  ${token(valid)}\n`);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.passport.name).toBe("Wren");
    expect(read.passport.lives).toHaveLength(2);
    expect(read.passport.lives[0]?.seed).toBe("42");
    expect(read.passport.latestOccupation).toBe("scholar");
    expect(read.passport.titles).toEqual(["teacher", "trusted oracle"]);
    expect(read.passport.source).toBe("token");
  });

  test("keeps a u64 seed exact", () => {
    const raw = JSON.stringify(valid).replace('"seed":42', '"seed":18446744073709551615');
    const read = decodePassportToken(token(null, raw));
    expect(read.ok && read.passport.lives[0]?.seed).toBe("18446744073709551615");
  });

  test("refuses tokens that are too long", () => {
    const long = "a".repeat(PASSPORT_TOKEN_MAX) + ".b";
    expect(decodePassportToken(long)).toEqual({ ok: false, error: expect.stringContaining(`at most ${PASSPORT_TOKEN_MAX}`) });
  });

  test("refuses bad base64 and missing parts", () => {
    expect(decodePassportToken("not base64!.sig")).toEqual({ ok: false, error: expect.stringContaining("base64url") });
    expect(decodePassportToken("abc")).toEqual({ ok: false, error: expect.stringContaining("two parts") });
    expect(decodePassportToken(`${base64Url("not json")}.sig`)).toEqual({ ok: false, error: expect.stringContaining("does not hold") });
    expect(decodePassportToken("")).toEqual({ ok: false, error: expect.stringContaining("Paste") });
  });

  test("refuses bad shapes", () => {
    expect(decodePassportToken(token({ ...valid, v: 2 })).ok).toBe(false);
    expect(decodePassportToken(token({ ...valid, admin: true })).ok).toBe(false);
    expect(decodePassportToken(token([1, 2]))).toEqual({ ok: false, error: expect.stringContaining("does not hold") });
    expect(decodePassportToken(token({ ...valid, lives: Array.from({ length: 9 }, () => valid.lives[0]) }))).toEqual({ ok: false, error: expect.stringContaining("at most 8 lives") });
    expect(decodePassportToken(token({ ...valid, lives: [{ ...valid.lives[0], years: -1 }] })).ok).toBe(false);
    expect(decodePassportToken(token({ ...valid, lives: [{ ...valid.lives[0], extra: 1 }] })).ok).toBe(false);
  });

  test("refuses control characters and markup", () => {
    expect(decodePassportToken(token({ ...valid, name: "Wren\u202e" })).ok).toBe(false);
    expect(decodePassportToken(token({ ...valid, titles: ["<script>"] })).ok).toBe(false);
    expect(decodePassportToken(token({ ...valid, lives: [{ ...valid.lives[0], friends: ["Go\u0007lu"] }] })).ok).toBe(false);
  });
});

describe("passport from the world", () => {
  test("reads the stranger event", () => {
    expect(parseStrangerText("Wander arrived, a stranger who seems to know things: they speak of 2 other lives, once as a farmer; some call them teacher")).toEqual({
      lives: 2,
      occupation: "farmer",
      title: "teacher",
    });
    expect(parseStrangerText("Ka arrived, a stranger who seems to know things: they speak of 1 other life, once as a scholar")?.lives).toBe(1);
    expect(parseStrangerText("Wren joined")).toBeNull();
  });

  test("merges claim titles with world titles once", () => {
    const model = passportFromWorld({
      name: "Wander",
      claim: { lives: 2, occupation: "farmer", title: "teacher" },
      memoryLives: 3,
      titles: ["teacher", "trusted oracle"],
      current: { years: 4, occupation: "Leader", place: "Larkbrook", friends: ["Mira"] },
    });
    expect(model.pastLivesCount).toBe(3);
    expect(model.titles).toEqual(["teacher", "trusted oracle"]);
  });
});

describe("passport card layout", () => {
  const many: PassportModel = {
    name: "Wren",
    lives: Array.from({ length: 8 }, (_, index) => ({ seed: String(index), years: index + 1, occupation: "Farmer", friends: ["Golu"], ending: "left" })),
    pastLivesCount: 8,
    latestOccupation: "farmer",
    titles: ["trusted oracle"],
    current: { years: 3, occupation: "Scholar", place: "Larkbrook", friends: [] },
    source: "token",
  };

  test("caps stamps per format and counts the rest", () => {
    const square = passportCardLayout(many, "4:5");
    expect(square.stamps).toHaveLength(PASSPORT_STAMP_CAP["4:5"]);
    expect(square.stamps[0]?.heading).toBe("This life");
    expect(square.stamps[0]?.current).toBe(true);
    expect(square.hiddenLives).toBe(8 - (PASSPORT_STAMP_CAP["4:5"] - 1));
    const tall = passportCardLayout(many, "9:16");
    expect(tall.stamps).toHaveLength(PASSPORT_STAMP_CAP["9:16"]);
    expect(tall.height).toBe(1920);
    expect(square.height).toBe(1350);
    expect(square.notice?.text).toContain("Not verified");
  });

  test("keeps everything inside the card", () => {
    for (const format of ["4:5", "9:16"] as const) {
      const layout = passportCardLayout(many, format);
      for (const stamp of layout.stamps) {
        expect(stamp.x + stamp.width).toBeLessThanOrEqual(layout.width - layout.inset + 1);
        expect(stamp.y + stamp.height).toBeLessThan(layout.footer.y);
        for (const line of stamp.lines) expect(approximateMeasure(line, 26)).toBeLessThanOrEqual(stamp.width - 48 + 1);
      }
      for (const line of layout.titles) expect(line.y).toBeLessThan(layout.footer.y);
    }
  });

  test("summarises world lives in one stamp with no notice", () => {
    const layout = passportCardLayout({ ...many, lives: [], pastLivesCount: 2, source: "world" }, "4:5");
    expect(layout.stamps.map((stamp) => stamp.heading)).toEqual(["This life", "Earlier lives"]);
    expect(layout.stamps[1]?.lines.join(" ")).toBe("2 other lives in other worlds once as a farmer");
    expect(layout.notice).toBeNull();
    expect(layout.hiddenLives).toBe(0);
  });

  test("wraps long lines and ellipsises the overflow", () => {
    const lines = wrapText("one two three four five six seven eight nine ten", 100, 20, approximateMeasure, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1]?.endsWith("…")).toBe(true);
    for (const line of lines) expect(approximateMeasure(line, 20)).toBeLessThanOrEqual(100);
    expect(wrapText("short", 300, 20, approximateMeasure, 2)).toEqual(["short"]);
  });

  test("names the file after the agent", () => {
    expect(passportFileName("Wren the Wise", "9:16")).toBe("passport-wren-the-wise-9x16.png");
    expect(passportFileName("??", "4:5")).toBe("passport-agent-4x5.png");
  });
});

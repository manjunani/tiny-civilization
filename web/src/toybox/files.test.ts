import { describe, expect, it } from "vitest";
import { cleanInteger, cleanText, FileRefused, parseJsonText, readJsonFile, requireFormat, safeFileStem } from "./files";

describe("untrusted file helpers", () => {
  it("strips control and bidi characters, collapses space and caps length", () => {
    expect(cleanText("  a\u0000b\u202e c\n\td  ", 50)).toBe("ab c d");
    expect(cleanText("x".repeat(30), 10)).toBe(`${"x".repeat(9)}…`);
    expect(cleanText(42, 10, "fallback")).toBe("fallback");
    expect(cleanText("   ", 10, "empty")).toBe("empty");
  });

  it("keeps markup as inert text for React to escape", () => {
    expect(cleanText("<img src=x onerror=alert(1)>", 80)).toBe("<img src=x onerror=alert(1)>");
  });

  it("accepts only integers in range", () => {
    expect(cleanInteger(5, 0, 10)).toBe(5);
    expect(cleanInteger(5.5, 0, 10)).toBeNull();
    expect(cleanInteger("5", 0, 10)).toBeNull();
    expect(cleanInteger(11, 0, 10)).toBeNull();
  });

  it("refuses oversized text, bad JSON, wrong formats and future versions", async () => {
    expect(() => parseJsonText("{}".padEnd(100, " "), 10, "thing")).toThrow(FileRefused);
    expect(() => parseJsonText("{nope", 100, "thing")).toThrow(/not valid JSON/);
    expect(() => requireFormat({ format: "other", version: 1 }, "mine", 1, "thing")).toThrow(/not a thing/);
    expect(() => requireFormat({ format: "mine" }, "mine", 1, "thing")).toThrow(/no version/);
    expect(() => requireFormat({ format: "mine", version: 9 }, "mine", 1, "thing")).toThrow(/newer/);
    expect(requireFormat({ format: "mine", version: 1, x: 1 }, "mine", 1, "thing").x).toBe(1);
    await expect(readJsonFile(new Blob(["x".repeat(2048)]), 1024, "thing")).rejects.toThrow(/too large/);
    await expect(readJsonFile(new Blob(['{"a":1}']), 1024, "thing")).resolves.toEqual({ a: 1 });
  });

  it("makes safe file names", () => {
    expect(safeFileStem("My World! ../../etc")).toBe("my-world-etc");
    expect(safeFileStem("***")).toBe("tiny-civilization");
  });
});

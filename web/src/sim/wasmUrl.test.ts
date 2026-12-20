import { describe, expect, it } from "vitest";
import { CIV_WASM_HASH, versionedPath, wasmUrl } from "./civModule";

describe("versioned asset URLs", () => {
  it("adds the content hash as a query so the file can be cached for good", () => {
    expect(versionedPath("/civ.wasm", "abc123")).toBe("/civ.wasm?v=abc123");
    expect(versionedPath("/civ.wasm", "")).toBe("/civ.wasm");
  });

  it("points the loader at the hashed civ.wasm", () => {
    const url = new URL(wasmUrl("https://example.test/app/"));
    expect(url.pathname.endsWith("civ.wasm")).toBe(true);
    expect(url.searchParams.get("v") ?? "").toBe(CIV_WASM_HASH);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { importWithRetry } from "./importWithRetry";
import { isChunkLoadError, useNewVersionStore } from "./newVersion";

beforeEach(() => useNewVersionStore.setState({ available: false, dismissed: false }));

describe("a lazy chunk that is gone after a deploy", () => {
  it("recognises the browsers' chunk failure messages", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://x/assets/Lab-1a2b.js"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new TypeError("error loading dynamically imported module"))).toBe(true);
    expect(isChunkLoadError(new Error("Unable to preload CSS for /assets/a.css"))).toBe(true);
    expect(isChunkLoadError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it("offers a reload once the retry also fails", async () => {
    const gone = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module: /assets/Story-9f.js"));
    await expect(importWithRetry(gone, 1, 0)).rejects.toThrow(/dynamically imported/);
    expect(useNewVersionStore.getState()).toMatchObject({ available: true, dismissed: false });
  });

  it("stays quiet for other failures and for a retry that works", async () => {
    await expect(importWithRetry(() => Promise.reject(new Error("bad module code")), 1, 0)).rejects.toThrow("bad module code");
    let calls = 0;
    const flaky = () => (calls++ === 0 ? Promise.reject(new TypeError("Importing a module script failed.")) : Promise.resolve("ok"));
    await expect(importWithRetry(flaky, 1, 0)).resolves.toBe("ok");
    expect(useNewVersionStore.getState().available).toBe(false);
  });

  it("stays put off once dismissed instead of nagging", () => {
    useNewVersionStore.getState().offer();
    useNewVersionStore.getState().dismiss();
    useNewVersionStore.getState().offer();
    expect(useNewVersionStore.getState()).toMatchObject({ available: true, dismissed: true });
  });
});

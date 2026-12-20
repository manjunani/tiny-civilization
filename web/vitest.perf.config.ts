import { defineConfig } from "vitest/config";

export default defineConfig({
  define: { __CIV_WASM_BYTES__: "0" },
  test: {
    include: ["perf/**/*.perf.ts"],
    testTimeout: 600_000,
    hookTimeout: 600_000,
    pool: "forks",
  },
});

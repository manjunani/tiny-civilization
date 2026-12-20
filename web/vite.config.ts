import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { headerPolicyDrift, metaContentSecurityPolicy } from "./src/security/csp";

function contentSecurityPolicyMeta(serverUrl: string | undefined): Plugin {
  return {
    name: "civ-content-security-policy",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: metaContentSecurityPolicy(serverUrl) },
        injectTo: "head-prepend",
      },
    ],
  };
}

function contentSecurityPolicyHeader(serverUrl: string | undefined): Plugin {
  return {
    name: "civ-content-security-policy-header",
    apply: "build",
    buildStart() {
      const vercelConfig: unknown = JSON.parse(readFileSync(new URL("./vercel.json", import.meta.url), "utf8"));
      const drift = headerPolicyDrift(vercelConfig, serverUrl);
      if (drift !== null) this.error(drift);
    },
  };
}

function civWasmBytes(): number {
  try {
    return statSync(new URL("./public/civ.wasm", import.meta.url)).size;
  } catch {
    return 0;
  }
}

function contentHash(files: readonly string[]): string {
  const hash = createHash("sha256");
  let found = false;
  for (const file of files) {
    try {
      hash.update(readFileSync(new URL(file, import.meta.url)));
      found = true;
    } catch {
      hash.update(file);
    }
  }
  return found ? hash.digest("hex").slice(0, 16) : "";
}

function civWasmPreload(wasmHash: string): Plugin {
  let base = "/";
  return {
    name: "civ-wasm-preload",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: () =>
      wasmHash.length === 0
        ? []
        : [
            {
              tag: "link",
              attrs: { rel: "preload", href: `${base}civ.wasm?v=${wasmHash}`, as: "fetch", type: "application/wasm", crossorigin: "anonymous" },
              injectTo: "head",
            },
          ],
  };
}

export default defineConfig(({ mode }) => {
  const wasmHash = contentHash(["./public/civ.wasm"]);
  const earthHash = contentHash(["./public/earth/earth-elevation.bin", "./public/earth/earth-vectors.bin"]);
  const env = loadEnv(mode, ".", "VITE_");
  return {
    plugins: [react(), contentSecurityPolicyMeta(env.VITE_CIV_SERVER_URL), contentSecurityPolicyHeader(env.VITE_CIV_SERVER_URL), civWasmPreload(wasmHash)],
    define: {
      __CIV_WASM_BYTES__: JSON.stringify(civWasmBytes()),
      __CIV_WASM_HASH__: JSON.stringify(wasmHash),
      __EARTH_ASSETS_HASH__: JSON.stringify(earthHash),
    },
    assetsInclude: ["**/*.bin"],
    worker: { format: "es" },
    server: { port: 5173 },
    build: {
      target: "es2022",
      chunkSizeWarningLimit: 700,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: "react", test: /node_modules[\\/](?:\.pnpm[\\/][^\\/]+[\\/]node_modules[\\/])?(?:react|react-dom|scheduler|zustand)[\\/]/, priority: 20, entriesAware: true },
              { name: "pixi", test: /node_modules[\\/](?:\.pnpm[\\/][^\\/]+[\\/]node_modules[\\/])?(?:pixi\.js|earcut|eventemitter3|colord|tiny-lru|parse-svg-path|@pixi)[\\/]/, priority: 10, entriesAware: true },
            ],
          },
        },
      },
    },
  };
});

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

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "VITE_");
  return {
    plugins: [react(), contentSecurityPolicyMeta(env.VITE_CIV_SERVER_URL), contentSecurityPolicyHeader(env.VITE_CIV_SERVER_URL)],
    define: { __CIV_WASM_BYTES__: JSON.stringify(civWasmBytes()) },
    assetsInclude: ["**/*.bin"],
    worker: { format: "es" },
    server: { port: 5173 },
    build: { target: "es2022", chunkSizeWarningLimit: 1200 },
  };
});

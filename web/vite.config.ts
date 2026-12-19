import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { metaContentSecurityPolicy } from "./src/security/csp";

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

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "VITE_");
  return {
    plugins: [react(), contentSecurityPolicyMeta(env.VITE_CIV_SERVER_URL)],
    assetsInclude: ["**/*.bin"],
    worker: { format: "es" },
    server: { port: 5173 },
    build: { target: "es2022", chunkSizeWarningLimit: 1200 },
  };
});

import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { useNewVersionStore } from "./ui/newVersion";
import { parseLaunchSearch } from "./sim/deepLink";
import { LIVE_SERVER } from "./sim/liveServer";
import { prefetchCivWasm } from "./sim/wasmPrefetch";
import { useCivStore } from "./store";
import "./styles.css";

const WASM_PROGRESS_MS = 100;
let wasmProgressAt = 0;
if (!(parseLaunchSearch(window.location.search).live && LIVE_SERVER.available)) {
  prefetchCivWasm(window.location.href, (loaded, total) => {
    const now = Date.now();
    if (loaded < total && now - wasmProgressAt < WASM_PROGRESS_MS) return;
    wasmProgressAt = now;
    useCivStore.getState().setWasmProgress(loaded, total);
  });
}

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Missing #root element");

window.addEventListener("vite:preloadError", () => useNewVersionStore.getState().offer());

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

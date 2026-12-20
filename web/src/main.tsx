import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { useNewVersionStore } from "./ui/newVersion";
import "./styles.css";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Missing #root element");

window.addEventListener("vite:preloadError", () => useNewVersionStore.getState().offer());

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

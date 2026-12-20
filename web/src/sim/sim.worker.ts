import { loadCivModule, type CivModule } from "./civModule";
import { TickLoop } from "./tickLoop";
import type { MainToWorker, WorkerToMain } from "./types";

interface WorkerScope {
  postMessage(message: WorkerToMain, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<MainToWorker>) => void) | null;
  location: { href: string };
}

const scope = self as unknown as WorkerScope;
const PROGRESS_POST_MS = 100;

function progressPoster(): (loaded: number, total: number) => void {
  let lastAt = 0;
  return (loaded, total) => {
    const now = Date.now();
    if (loaded < total && now - lastAt < PROGRESS_POST_MS) return;
    lastAt = now;
    scope.postMessage({ type: "wasmProgress", loaded, total });
  };
}

let provideBytes: (bytes: ArrayBuffer | null) => void = () => undefined;
const providedBytes = new Promise<ArrayBuffer | null>((resolve) => {
  provideBytes = resolve;
});

async function loadWithSealCheck(): Promise<CivModule> {
  const bytes = await providedBytes;
  return loadCivModule(scope.location.href, (imports) => scope.postMessage({ type: "sealCheck", imports }), progressPoster(), bytes);
}

const tickLoop = new TickLoop((message, transfer) => scope.postMessage(message, transfer ?? []), loadWithSealCheck);
scope.onmessage = (event) => {
  if (event.data.type === "wasmBytes") {
    provideBytes(event.data.bytes);
    return;
  }
  tickLoop.handle(event.data);
};

import { countedResponse, hasWasmMagic, wasmUrl, type WasmProgress } from "./civModule";

let prefetch: Promise<ArrayBuffer | null> | null = null;

export function prefetchCivWasm(locationHref: string, onProgress?: WasmProgress): void {
  prefetch ??= fetch(wasmUrl(locationHref), { credentials: "same-origin" })
    .then(async (response) => {
      if (!response.ok) return null;
      const bytes = await countedResponse(response, onProgress).arrayBuffer();
      return hasWasmMagic(bytes) ? bytes : null;
    })
    .catch(() => null);
}

export function takeCivWasm(): Promise<ArrayBuffer | null> {
  const taken = prefetch ?? Promise.resolve(null);
  prefetch = Promise.resolve(null);
  return taken;
}

import { create } from "zustand";

const CHUNK_FAILURE = /dynamically imported module|importing a module script failed|error loading dynamically imported|unable to preload css|chunkloaderror|loading chunk \S+ failed/i;

export function isChunkLoadError(error: unknown): boolean {
  if (error instanceof Error) return CHUNK_FAILURE.test(`${error.name} ${error.message}`);
  return typeof error === "string" && CHUNK_FAILURE.test(error);
}

interface NewVersionStore {
  available: boolean;
  dismissed: boolean;
  offer(): void;
  dismiss(): void;
}

export const useNewVersionStore = create<NewVersionStore>()((set) => ({
  available: false,
  dismissed: false,
  offer: () => set((state) => (state.available ? state : { available: true, dismissed: false })),
  dismiss: () => set({ dismissed: true }),
}));

export function noteImportFailure(error: unknown): void {
  if (isChunkLoadError(error)) useNewVersionStore.getState().offer();
}

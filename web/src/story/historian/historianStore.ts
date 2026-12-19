import { create } from "zustand";
import { HistorianClient, type HistorianUsage } from "./client";
import { historianKeyring } from "./keyring";
import type { HistorianMode } from "./models";

export const historian = new HistorianClient({ keyring: historianKeyring });

export interface HistorianEntry {
  id: number;
  mode: HistorianMode;
  question: string;
  text: string;
  model: string;
  usage: HistorianUsage;
  refused: boolean;
  truncated: boolean;
}

interface HistorianState {
  hasKey: boolean;
  busy: boolean;
  used: number;
  error: string | null;
  entries: HistorianEntry[];
  agentSpeech: boolean | null;
  exactCount: { signature: string; tokens: number } | null;
  setHasKey(hasKey: boolean): void;
  setBusy(busy: boolean): void;
  setUsed(used: number): void;
  setError(error: string | null): void;
  addEntry(entry: Omit<HistorianEntry, "id">): void;
  clearEntries(): void;
  setAgentSpeech(on: boolean): void;
  setExactCount(count: { signature: string; tokens: number } | null): void;
}

let entryCounter = 0;
const MAX_ENTRIES = 12;

export const useHistorianStore = create<HistorianState>()((set) => ({
  hasKey: false,
  busy: false,
  used: 0,
  error: null,
  entries: [],
  agentSpeech: null,
  exactCount: null,
  setHasKey: (hasKey) => set({ hasKey }),
  setBusy: (busy) => set({ busy }),
  setUsed: (used) => set({ used }),
  setError: (error) => set({ error }),
  addEntry: (entry) => set((state) => ({ entries: [{ ...entry, id: ++entryCounter }, ...state.entries].slice(0, MAX_ENTRIES) })),
  clearEntries: () => set({ entries: [] }),
  setAgentSpeech: (agentSpeech) => set({ agentSpeech }),
  setExactCount: (exactCount) => set({ exactCount }),
}));

export function forgetHistorianKey(): void {
  historianKeyring.forget();
  useHistorianStore.getState().setHasKey(false);
  useHistorianStore.getState().setExactCount(null);
}

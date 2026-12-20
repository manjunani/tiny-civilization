import { create } from "zustand";

const MAX_DISMISSED = 64;

interface CeremonyStore {
  dismissed: number[];
  pinned: number | null;
  dismiss(id: number): void;
  pin(id: number): void;
  reset(): void;
}

export const useCeremonyStore = create<CeremonyStore>()((set) => ({
  dismissed: [],
  pinned: null,
  dismiss: (id) =>
    set((state) => ({
      dismissed: state.dismissed.includes(id) ? state.dismissed : [...state.dismissed, id].slice(-MAX_DISMISSED),
      pinned: state.pinned === id ? null : state.pinned,
    })),
  pin: (id) => set((state) => ({ pinned: id, dismissed: state.dismissed.filter((entry) => entry !== id) })),
  reset: () => set({ dismissed: [], pinned: null }),
}));

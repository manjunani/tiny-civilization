import { create } from "zustand";
import type { Unlock } from "./achievements";
import type { DailyChallenge, DailyProgress } from "./daily";
import type { Exhibit } from "./exhibit";
import type { GalleryEntry } from "./gallery";

export type ReelPhase = "idle" | "preparing" | "simulating" | "recording" | "done" | "error";
export type ToyboxTab = "reel" | "gallery" | "daily" | "badges" | "museum";

export interface ReelState {
  phase: ReelPhase;
  fraction: number;
  message: string | null;
  canvas: HTMLCanvasElement | null;
}

export interface DailyRun {
  challenge: DailyChallenge;
  progress: DailyProgress;
}

interface ToyboxState {
  tab: ToyboxTab;
  reelYears: number;
  reel: ReelState;
  gallery: GalleryEntry[];
  unlocks: Unlock[];
  exhibit: Exhibit | null;
  daily: DailyRun | null;

  setTab(tab: ToyboxTab): void;
  setReelYears(years: number): void;
  setReel(update: Partial<ReelState>): void;
  setGallery(entries: GalleryEntry[]): void;
  setUnlocks(unlocks: Unlock[]): void;
  openExhibit(exhibit: Exhibit | null): void;
  setDaily(run: DailyRun | null): void;
}

export const DEFAULT_REEL_YEARS = 10;

export const IDLE_REEL: ReelState = { phase: "idle", fraction: 0, message: null, canvas: null };

export const useToyboxStore = create<ToyboxState>()((set) => ({
  tab: "reel",
  reelYears: DEFAULT_REEL_YEARS,
  reel: IDLE_REEL,
  gallery: [],
  unlocks: [],
  exhibit: null,
  daily: null,

  setTab: (tab) => set({ tab }),
  setReelYears: (reelYears) => set({ reelYears }),
  setReel: (update) => set((state) => ({ reel: { ...state.reel, ...update } })),
  setGallery: (gallery) => set({ gallery }),
  setUnlocks: (unlocks) => set({ unlocks }),
  openExhibit: (exhibit) => set({ exhibit }),
  setDaily: (daily) => set({ daily }),
}));

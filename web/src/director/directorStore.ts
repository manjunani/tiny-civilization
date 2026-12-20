import { create } from "zustand";

export type OverlayPreset = "off" | "16:9" | "9:16" | "clean";
export type DirectorPhase = "idle" | "glide" | "hold" | "return" | "manual";

export interface LowerThird {
  title: string;
  text: string;
  kind: string;
  x: number | null;
  y: number | null;
  nonce: number;
}

export interface Recording {
  startedAt: number;
  seconds: number;
}

export interface DirectorState {
  directorOn: boolean;
  phase: DirectorPhase;
  caption: LowerThird | null;
  bigCaptions: boolean;
  overlay: OverlayPreset;
  slowMotion: boolean;
  skipping: boolean;
  recording: Recording | null;
  soundOn: boolean;
  target: { x: number; y: number } | null;

  setDirectorOn(on: boolean): void;
  setPhase(phase: DirectorPhase): void;
  showCaption(caption: Omit<LowerThird, "nonce">): void;
  clearCaption(): void;
  setBigCaptions(on: boolean): void;
  setOverlay(preset: OverlayPreset): void;
  setSlowMotion(on: boolean): void;
  setSkipping(on: boolean): void;
  setRecording(recording: Recording | null): void;
  setSoundOn(on: boolean): void;
  setTarget(target: { x: number; y: number } | null): void;
}

let captionCounter = 0;

export const useDirectorStore = create<DirectorState>()((set) => ({
  directorOn: false,
  phase: "idle",
  caption: null,
  bigCaptions: false,
  overlay: "off",
  slowMotion: true,
  skipping: false,
  recording: null,
  soundOn: false,
  target: null,

  setDirectorOn: (directorOn) => set(directorOn ? { directorOn } : { directorOn, phase: "idle", target: null }),
  setPhase: (phase) => set({ phase }),
  showCaption: (caption) => set({ caption: { ...caption, nonce: ++captionCounter } }),
  clearCaption: () => set({ caption: null }),
  setBigCaptions: (bigCaptions) => set({ bigCaptions }),
  setOverlay: (overlay) => set(overlay === "9:16" ? { overlay, bigCaptions: true } : { overlay }),
  setSlowMotion: (slowMotion) => set({ slowMotion }),
  setSkipping: (skipping) => set({ skipping }),
  setRecording: (recording) => set({ recording }),
  setSoundOn: (soundOn) => set({ soundOn }),
  setTarget: (target) => set({ target }),
}));

export function directorDriving(): boolean {
  return useDirectorStore.getState().directorOn;
}

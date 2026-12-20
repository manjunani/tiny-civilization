import { startSound, type SoundHandle } from "../audio/engine";
import { useDirectorStore } from "../director/directorStore";

let handle: SoundHandle | null = null;
let volume = 0.6;

export function setSound(on: boolean): void {
  useDirectorStore.getState().setSoundOn(on);
  if (!on) {
    handle?.dispose();
    handle = null;
    return;
  }
  if (handle) return;
  handle = startSound();
  handle.setVolume(volume);
}

export function setSoundVolume(value: number): void {
  volume = Math.max(0, Math.min(1, value));
  handle?.setVolume(volume);
}

export function soundVolume(): number {
  return volume;
}

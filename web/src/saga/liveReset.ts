import { useCeremonyStore as useNetCeremonyStore } from "./ceremonyStore";
import { useCeremonyStore as useEndingCeremonyStore } from "./ending";
import { usePollStore } from "./pollStore";

export function resetLiveMoments(): void {
  usePollStore.getState().reset();
  useNetCeremonyStore.getState().reset();
  useEndingCeremonyStore.getState().reset();
}

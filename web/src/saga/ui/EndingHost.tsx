import { lazy, Suspense, useEffect } from "react";
import { useCivStore } from "../../store";
import { importWithRetry } from "../../ui/importWithRetry";
import { useCeremonyStore } from "../ending";

const EndingCeremony = lazy(() => importWithRetry(() => import("./EndingCeremony")).then((module) => ({ default: module.EndingCeremony })));

function useCeremonyWatch(): void {
  useEffect(
    () =>
      useCivStore.subscribe((state, previous) => {
        if (state.frame === null && previous.frame !== null) {
          useCeremonyStore.getState().reset();
          return;
        }
        if (state.fresh !== previous.fresh && state.fresh.events.length > 0 && !state.origin.active) {
          useCeremonyStore.getState().push(state.fresh.events);
        }
      }),
    [],
  );
}

export function EndingHost() {
  useCeremonyWatch();
  const moment = useCeremonyStore((state) => state.queue[0] ?? null);
  const blocked = useCivStore((state) => state.escapeMoment !== null || state.titleOpen || state.labOpen || state.storyOpen || state.tabletopOpen);
  if (moment === null || blocked) return null;
  return (
    <Suspense fallback={null}>
      <EndingCeremony moment={moment} />
    </Suspense>
  );
}

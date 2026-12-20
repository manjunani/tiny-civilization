import { lazy, Suspense, useEffect } from "react";
import { useDirectorStore } from "../director/directorStore";
import { useCivStore } from "../store";
import { importWithRetry } from "../ui/importWithRetry";

const BroadcastLayer = lazy(() => importWithRetry(() => import("../broadcast/BroadcastLayer")));

function useLiveDefault(): void {
  useEffect(
    () =>
      useCivStore.subscribe((state, previous) => {
        if (state.mode === previous.mode) return;
        useDirectorStore.getState().setDirectorOn(state.mode === "live");
      }),
    [],
  );
}

function useDirectorRuntime(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    let stop: (() => void) | null = null;
    let cancelled = false;
    importWithRetry(() => import("../director/runtime"))
      .then((module) => {
        if (!cancelled) stop = module.startDirectorRuntime();
      })
      .catch((error: unknown) => {
        useDirectorStore.getState().setDirectorOn(false);
        useCivStore.getState().pushNotice(`The director could not start: ${error instanceof Error ? error.message : String(error)}`);
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [on]);
}

export function StageHost({ visible }: { visible: boolean }) {
  useLiveDefault();
  const directorOn = useDirectorStore((state) => state.directorOn);
  const overlay = useDirectorStore((state) => state.overlay);
  const bigCaptions = useDirectorStore((state) => state.bigCaptions);
  const skipping = useDirectorStore((state) => state.skipping);
  const recording = useDirectorStore((state) => state.recording !== null);
  const following = useCivStore((state) => state.following && state.selectedId !== null);
  const originActive = useCivStore((state) => state.origin.active);
  useDirectorRuntime(directorOn || skipping);
  const wanted = visible && !originActive && (directorOn || overlay !== "off" || bigCaptions || following || recording);
  if (!wanted) return null;
  return (
    <Suspense fallback={null}>
      <BroadcastLayer />
    </Suspense>
  );
}

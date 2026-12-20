import { lazy, Suspense } from "react";
import { useCivStore } from "../store";
import { importWithRetry } from "../ui/importWithRetry";

const StudioPanel = lazy(() => importWithRetry(() => import("./StudioPanel")));
const SpotlightPanel = lazy(() => importWithRetry(() => import("../spotlight/SpotlightPanel")));
const MemorialPanel = lazy(() => importWithRetry(() => import("../memorial/MemorialPanel")));
const ToyboxPanel = lazy(() => importWithRetry(() => import("../toybox/ToyboxPanel")));

const LOADING_LABELS = { studio: "the studio", lives: "lives to watch", memorial: "the memorial", toybox: "the toybox" } as const;

const close = () => useCivStore.getState().setHudPanel(null);

function Loading({ label }: { label: string }) {
  return (
    <div className="hud-popover glass" role="status">
      <p className="hint">Opening {label}…</p>
    </div>
  );
}

export function PanelHost() {
  const panel = useCivStore((state) => state.hudPanel);
  if (panel !== "studio" && panel !== "lives" && panel !== "memorial" && panel !== "toybox") return null;
  return (
    <Suspense fallback={<Loading label={LOADING_LABELS[panel]} />}>
      {panel === "studio" && <StudioPanel onClose={close} />}
      {panel === "lives" && <SpotlightPanel onClose={close} />}
      {panel === "memorial" && <MemorialPanel onClose={close} />}
      {panel === "toybox" && <ToyboxPanel onClose={close} />}
    </Suspense>
  );
}

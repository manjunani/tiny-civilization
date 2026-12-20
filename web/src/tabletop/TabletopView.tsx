import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScaleSwitcher } from "../cosmos/hud/ScaleSwitcher";
import { useCosmos, useKardashev, usePreview } from "../cosmos/hooks";
import { canEnterEons } from "../cosmos/kardashev";
import { useCivStore } from "../store";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { detentForState, dialDetents, dialModeFor } from "./dialDetents";
import { SpeedDial } from "./SpeedDial";
import { FlatPreview, type FlatPreviewStatus } from "./flatPreview";
import { MAX_WORLD_SCALE, MIN_WORLD_SCALE } from "./scene/diorama";
import { TabletopPanels } from "./TabletopPanels";
import { runDetent, storeActions, storeSource } from "./source";
import { emulatorRequested, xrSupport } from "./xr/support";
import type { XrHandle } from "./xr/session";
import "./tabletop.css";
import { importWithRetry } from "../ui/importWithRetry";

const LOD_WORDS = { far: "Overview", mid: "Table view", near: "Leaning in" } as const;
const EONS_NOTE = "Eons freezes Earth into a summary. There is no way back to the hourly map.";

async function probeXr(): Promise<boolean> {
  if (import.meta.env.DEV && emulatorRequested(window.location.search)) {
    const { installEmulator } = await import("./xr/emulator");
    await installEmulator();
  }
  return xrSupport();
}

function useSelectionLine(): string | null {
  const origin = useCivStore((state) => state.origin.active);
  const selectedId = useCivStore((state) => state.selectedId);
  const name = useCivStore((state) => (state.selectedId === null ? null : (state.citizenNames[state.selectedId] ?? null)));
  const occupation = useCivStore((state) => state.frame?.citizens.find((citizen) => citizen.id === state.selectedId)?.occupation ?? null);
  const organism = useCivStore((state) => state.origin.detail);
  const organismPending = useCivStore((state) => state.origin.selection !== null);
  if (origin) {
    if (organism) return `${organism.speciesName ?? `Species ${organism.species}`} · generation ${organism.generation}`;
    return organismPending ? "Looking at that cell…" : null;
  }
  if (selectedId === null) return null;
  return [name ?? `Citizen ${selectedId}`, occupation].filter(Boolean).join(" · ");
}

function useDial() {
  const origin = useCivStore((state) => state.origin.active);
  const playing = useCivStore((state) => state.playing);
  const speed = useCivStore((state) => (state.origin.active ? state.origin.speed : state.speed));
  const local = useCivStore((state) => state.mode === "local");
  const eons = useCosmos((state) => state.view?.phase === "Eons") && !origin;
  const eonsSpeed = useCosmos((state) => state.eonsSpeed);
  const kardashev = useKardashev();
  const preview = usePreview();
  const eonsReady = !origin && !eons && local && canEnterEons(origin ? null : kardashev, preview);
  const detents = dialDetents(dialModeFor({ origin, eons, eonsReady }));
  const index = detentForState(detents, eons ? eonsSpeed : speed, playing);
  return { detents, index, live: !local };
}

export default function TabletopView() {
  const hostRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<FlatPreview | null>(null);
  const xrRef = useRef<XrHandle | null>(null);
  const source = useMemo(() => storeSource(), []);
  const actions = useMemo(() => storeActions(), []);
  const [status, setStatus] = useState<FlatPreviewStatus | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [xrReady, setXrReady] = useState(false);
  const [inXr, setInXr] = useState(false);
  const [panelsOpen, setPanelsOpen] = useState(() => typeof window === "undefined" || window.innerWidth >= 900);
  const [confirmIndex, setConfirmIndex] = useState<number | null>(null);
  const terrain = useCivStore((state) => state.terrain);
  const terrainReady = terrain !== null;
  const origin = useCivStore((state) => state.origin.active);
  const following = useCivStore((state) => state.following);
  const selectedId = useCivStore((state) => state.selectedId);
  const selection = useSelectionLine();
  const dial = useDial();
  const shownIndex = confirmIndex ?? dial.index;

  const close = useCallback(() => {
    void xrRef.current?.end();
    useCivStore.getState().setTabletopOpen(false);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !terrain) return;
    setFailed(null);
    let preview: FlatPreview | null = null;
    try {
      preview = FlatPreview.create(host, source, actions, setStatus);
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error));
      return;
    }
    if (!preview) return;
    previewRef.current = preview;
    preview.start();
    return () => {
      preview?.dispose();
      previewRef.current = null;
    };
  }, [terrain, source, actions]);

  useEffect(() => {
    let cancelled = false;
    probeXr()
      .then((supported) => {
        if (!cancelled) setXrReady(supported);
      })
      .catch(() => {
        if (!cancelled) setXrReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || inXr || confirmIndex !== null) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close, inXr, confirmIndex]);

  useEffect(() => {
    if (confirmIndex !== null && !dial.detents[confirmIndex]?.confirm) setConfirmIndex(null);
  }, [dial.detents, confirmIndex]);

  useEffect(
    () => () => {
      void xrRef.current?.end();
    },
    [],
  );

  const enterXr = () => {
    const preview = previewRef.current;
    preview?.stop();
    setInXr(true);
    importWithRetry(() => import("./xr/session"))
      .then(({ startTabletopXR }) =>
        startTabletopXR(source, actions, {
          onEnd: () => {
            xrRef.current = null;
            setInXr(false);
            previewRef.current?.start();
          },
        }),
      )
      .then((handle) => {
        xrRef.current = handle;
      })
      .catch((error: unknown) => {
        setInXr(false);
        previewRef.current?.start();
        useCivStore.getState().pushNotice(`Could not start the headset view: ${error instanceof Error ? error.message : String(error)}`);
      });
  };

  const changeSpeed = (index: number) => {
    const detent = dial.detents[index];
    if (!detent) return;
    if (detent.confirm) {
      setConfirmIndex(index);
      return;
    }
    setConfirmIndex(null);
    runDetent(actions, detent);
  };

  const confirmDetent = () => {
    const detent = confirmIndex === null ? undefined : dial.detents[confirmIndex];
    setConfirmIndex(null);
    if (detent) runDetent(actions, detent);
  };

  const scaleBy = (factor: number) => {
    const preview = previewRef.current;
    if (!preview) return;
    preview.setWorldScale(Math.min(MAX_WORLD_SCALE, Math.max(MIN_WORLD_SCALE, preview.worldScale * factor)));
  };

  return (
    <div className="tabletop" role="dialog" aria-modal="true" aria-label="3D tabletop" data-panels={panelsOpen}>
      <div ref={hostRef} className="tabletop__stage" />
      <div className="tabletop__top glass">
        <span className="tabletop__title">3D tabletop</span>
        {status && <span className="tabletop__lod">{LOD_WORDS[status.lod]}</span>}
        <span className="tabletop__spacer" />
        <button type="button" className="tabletop__chip" aria-pressed={panelsOpen} onClick={() => setPanelsOpen((open) => !open)}>
          Panels
        </button>
        {xrReady && (
          <button type="button" className="tabletop__xr" onClick={enterXr} disabled={inXr || !terrainReady}>
            {inXr ? "In the headset" : "Put it on the table"}
          </button>
        )}
        <button type="button" className="hud-icon-btn" onClick={close} title="Back to the map (Esc)">
          <Icon name="close" size={18} />
          <span className="visually-hidden">Back to the map</span>
        </button>
      </div>
      {failed && (
        <p className="tabletop__notice glass" role="alert">
          The 3D view could not start: {failed}
        </p>
      )}
      {!terrainReady && <p className="tabletop__notice glass">Growing a world…</p>}
      {!origin && (
        <div className="tabletop__scale-tiers">
          <ScaleSwitcher />
        </div>
      )}
      {panelsOpen && <TabletopPanels source={source} note={confirmIndex !== null ? EONS_NOTE : null} />}
      <div className="tabletop__bottom">
        <div className="tabletop__info glass">
          <span className="tabletop__selection">{selection ?? (origin ? "Click a cell to look at it" : "Click a citizen to look at them")}</span>
          {!origin && selectedId !== null && (
            <button
              type="button"
              className="tabletop__chip"
              aria-pressed={following}
              onClick={() => (following ? useCivStore.getState().setFollowing(false) : actions.follow(selectedId))}
            >
              {following ? "Following" : "Follow"}
            </button>
          )}
          <span className="tabletop__hint">Drag to walk around · scroll to lean in · shift-drag slides the world · ctrl-scroll grows it</span>
        </div>
        <div className="tabletop__scale glass" role="group" aria-label="World scale">
          <button type="button" className="hud-icon-btn" onClick={() => scaleBy(1 / 1.5)} title="Shrink the world">
            −
          </button>
          <span className="mono">{(status?.scale ?? 1).toFixed(1)}×</span>
          <button type="button" className="hud-icon-btn" onClick={() => scaleBy(1.5)} title="Grow the world">
            +
          </button>
        </div>
        <SpeedDial detents={dial.detents} index={shownIndex} disabled={dial.live} onChange={changeSpeed} />
      </div>
      <Dialog open={confirmIndex !== null} title="Enter Eons?" description={EONS_NOTE} onClose={() => setConfirmIndex(null)}>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={() => setConfirmIndex(null)}>
            Stay on Earth
          </button>
          <button type="button" className="btn btn--primary" onClick={confirmDetent}>
            Enter Eons
          </button>
        </div>
      </Dialog>
    </div>
  );
}

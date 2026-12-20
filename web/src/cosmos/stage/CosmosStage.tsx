import { lazy, Suspense, useEffect, useRef } from "react";
import { useCivStore } from "../../store";
import { STAR_STATE_FLAGS } from "../contract";
import { cosmosController } from "../controller";
import { lastHeardText, starClassName } from "../format";
import { useCosmos } from "../hooks";
import { isHostedView, type HostedView } from "../scale";
import type { CosmosSceneHost } from "../scene/host";
import { useCosmosStore } from "../store";
import "../cosmos.css";
import { importWithRetry } from "../../ui/importWithRetry";

const UniverseTimeline = lazy(() => importWithRetry(() => import("../views/UniverseTimeline")));
const MultiverseGrid = lazy(() => importWithRetry(() => import("../views/MultiverseGrid")));

function hostedNow(): HostedView | null {
  const civ = useCivStore.getState();
  const cosmos = useCosmosStore.getState();
  if (civ.labOpen || civ.storyOpen || civ.tabletopOpen || civ.mode !== "local" || cosmos.view === null) return null;
  return isHostedView(cosmos.scale.view) ? cosmos.scale.view : null;
}

function StarTooltip() {
  const hover = useCosmos((state) => state.hoverStar);
  const stars = useCosmos((state) => state.stars);
  const frame = useCosmos((state) => state.frame);
  const owners = useCosmos((state) => state.view?.galaxy?.owners ?? null);
  const turnYears = useCosmos((state) => state.view?.turn_years ?? 1000);
  if (!hover || !stars || hover.star >= stars.count) return null;
  const owner = frame?.owner[hover.star] ?? 0;
  const front = owners?.find((entry) => entry.owner === owner) ?? null;
  const flags = frame?.flags[hover.star] ?? 0;
  const bucket = frame?.lastHeard[hover.star] ?? 255;
  return (
    <div className="cosmos-tooltip glass" style={{ left: hover.x + 14, top: hover.y + 14 }} role="status">
      <strong>{starClassName(stars.starClass[hover.star] ?? 255)}</strong>
      <span>{front ? front.name : owner > 0 ? `Front ${owner}` : "Unclaimed"}</span>
      {owner > 0 && <span className="mono">Development {Math.round(((frame?.development[hover.star] ?? 0) / 255) * 100)}%</span>}
      {(flags & STAR_STATE_FLAGS.front) !== 0 && <span className="cosmos-tooltip__bad">A front line</span>}
      <span>{lastHeardText(bucket, turnYears > 0 ? turnYears : 1000)}</span>
    </div>
  );
}

export function CosmosStage() {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<CosmosSceneHost | null>(null);
  const view = useCosmos((state) => state.scale.view);
  const hasView = useCosmos((state) => state.view !== null);
  const covered = useCivStore((state) => state.labOpen || state.storyOpen || state.tabletopOpen || state.mode !== "local");
  const hosted = !covered && hasView && isHostedView(view) ? view : null;

  useEffect(() => {
    const element = hostRef.current;
    if (!element || hosted === null || sceneRef.current) return;
    let cancelled = false;
    importWithRetry(() => import("../scene/host"))
      .then(({ CosmosSceneHost }) => CosmosSceneHost.create(element))
      .then((created) => {
        if (cancelled) {
          created.destroy();
          return;
        }
        sceneRef.current = created;
        created.show(hostedNow());
      })
      .catch((error: unknown) => {
        useCivStore.getState().pushNotice(`The cosmos renderer failed to start: ${error instanceof Error ? error.message : String(error)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [hosted]);

  useEffect(() => {
    sceneRef.current?.show(hosted);
    if (hosted !== null) cosmosController.ensureStatics(hosted);
  }, [hosted]);

  useEffect(
    () => () => {
      sceneRef.current?.destroy();
      sceneRef.current = null;
    },
    [],
  );

  const domView = !covered && hasView && (view === "universe" || view === "multiverse") ? view : null;
  return (
    <>
      <div ref={hostRef} className="cosmos-host" data-view={hosted ?? "none"} data-covers={hosted === "system" || hosted === "galaxy"} />
      {hosted === "galaxy" && <StarTooltip />}
      {domView && (
        <div className="cosmos-page">
          <Suspense fallback={<p className="cosmos-page__loading">Drawing the long view…</p>}>{domView === "universe" ? <UniverseTimeline /> : <MultiverseGrid />}</Suspense>
        </div>
      )}
    </>
  );
}

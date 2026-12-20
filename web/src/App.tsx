import { lazy, Suspense, useEffect } from "react";
import { cosmosController, eonsSpeedForKey } from "./cosmos/controller";
import { KardashevBar } from "./cosmos/hud/KardashevBar";
import { ScaleSwitcher } from "./cosmos/hud/ScaleSwitcher";
import { CosmosStage } from "./cosmos/stage/CosmosStage";
import { inEons } from "./cosmos/store";
import { AgentRoster } from "./hud/AgentRoster";
import { HudHiddenHint } from "./hud/HudHiddenHint";
import { HudSection } from "./hud/HudSection";
import { PresenceTheatre } from "./hud/PresenceTheatre";
import { RecapCard } from "./hud/RecapCard";
import { SagaLiveDock } from "./saga/ui/NetCeremonyDock";
import { SubtitleStrip } from "./hud/SubtitleStrip";
import { startGuide } from "./hud/TitleScreen";
import { Banner } from "./hud/Banner";
import { BottomBar } from "./hud/BottomBar";
import { CitizenDrawer, Drawer, SettlementCard } from "./hud/Drawer";
import { GuideCoach } from "./hud/GuideCoach";
import { Ladder } from "./hud/Ladder";
import { LogSheet } from "./hud/LogSheet";
import { Minimap } from "./hud/Minimap";
import { TimePill } from "./hud/TimePill";
import { TitleScreen } from "./hud/TitleScreen";
import { Toasts } from "./hud/Toasts";
import { TopLeft, TopRight } from "./hud/TopCorners";
import { lab } from "./lab/labController";
import { MapView } from "./map/MapView";
import { NEAR_TILE_PX } from "./map/geo";
import { lastManualMove, mapApi } from "./map/mapApi";
import { sim } from "./sim/controller";
import { startDirector } from "./sim/director";
import { parseLaunchSearch } from "./sim/deepLink";
import { LIVE_SERVER } from "./sim/liveServer";
import { parseReplayFragment } from "./sim/replay";
import { speedForKey } from "./sim/time";
import { useCivStore } from "./store";
import { GeneOverlayDriver } from "./story/ui/GeneOverlay";
import { isDialogOpen } from "./ui/Dialog";
import { FatalError, LoadingVeil } from "./ui/MapOverlays";
import { originSpeedForKey } from "./origin/slice";
import { EscapeMoment } from "./ui/Moments";
import { EndingHost } from "./saga/ui/EndingHost";
import { ScenarioBrief } from "./saga/ui/ScenarioBrief";
import { PanelBoundary, PanelLoading } from "./ui/PanelBoundary";
import { importWithRetry } from "./ui/importWithRetry";
import { preloadable, preloadWhenIdle } from "./ui/preloadable";
import { NewVersionPrompt } from "./ui/NewVersionPrompt";
import { useDirectorStore } from "./director/directorStore";
import { StageHost } from "./studio/StageHost";
import { useToyboxStore } from "./toybox/toyboxStore";

const KEY_PAN_PX = 72;
const AUTO_FRAME_QUIET_MS = 8000;
const SETTLEMENT_TILE_PX = NEAR_TILE_PX + 2;
const TabletopView = lazy(() => importWithRetry(() => import("./tabletop/TabletopView")));
const StoryWorkspace = lazy(() => importWithRetry(() => import("./story/ui/StoryWorkspace")).then((module) => ({ default: module.StoryWorkspace })));
const ExhibitViewer = lazy(() => importWithRetry(() => import("./toybox/ExhibitViewer")));
const closeStory = () => useCivStore.getState().setStoryOpen(false);
const OriginHud = preloadable(() => import("./origin/hud/OriginHud").then((module) => module.OriginHud));
const LabWorkspace = preloadable(() => import("./lab/LabWorkspace").then((module) => module.LabWorkspace));
const NewWorldDialog = preloadable(() => import("./ui/NewWorldDialog").then((module) => module.NewWorldDialog));

function usePreloadAfterFirstFrame(): void {
  useEffect(() => {
    if (useCivStore.getState().frame !== null) {
      preloadWhenIdle(CitizenDrawer, SettlementCard, NewWorldDialog);
      return;
    }
    const unsubscribe = useCivStore.subscribe((state) => {
      if (state.frame === null) return;
      unsubscribe();
      preloadWhenIdle(CitizenDrawer, SettlementCard, NewWorldDialog);
    });
    return unsubscribe;
  }, []);
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function handleOriginEscape(): void {
  const state = useCivStore.getState();
  if (state.hudPanel) state.setHudPanel(null);
  else if (state.origin.panel) state.setOriginPanel(null);
  else if (state.origin.drawer === "species" && state.origin.selection) state.focusSpecies(null);
  else if (state.origin.selection) sim.clearOrganism();
  else if (state.origin.speciesFocus !== null) state.focusSpecies(null);
}

function handleEscape(): void {
  const state = useCivStore.getState();
  if (state.tabletopOpen) {
    state.setTabletopOpen(false);
    return;
  }
  if (state.origin.active) {
    handleOriginEscape();
    return;
  }
  const director = useDirectorStore.getState();
  if (director.overlay !== "off") {
    director.setOverlay("off");
    return;
  }
  if (state.tool) state.setTool(null);
  else if (state.hudPanel) state.setHudPanel(null);
  else if (state.logOpen) state.setLogOpen(false);
  else if (state.selectedId !== null) sim.select(null);
  else if (state.selectedSettlement !== null) state.selectSettlement(null);
  else if (state.guideStep) state.finishGuide();
}

function useKeyboardShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (isDialogOpen()) return;
      const state = useCivStore.getState();
      if (state.storyOpen) {
        if (event.key === "Escape") {
          closeStory();
          event.preventDefault();
        }
        return;
      }
      if (state.labOpen || state.escapeMoment) return;
      if (event.key === "Escape") {
        handleEscape();
        return;
      }
      if (state.titleOpen || state.tabletopOpen) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (key === "h") {
        state.setHudHidden(!state.hudHidden);
        event.preventDefault();
        return;
      }
      switch (key) {
        case "ArrowLeft":
        case "a":
          mapApi.panBy(KEY_PAN_PX, 0);
          break;
        case "ArrowRight":
        case "d":
          mapApi.panBy(-KEY_PAN_PX, 0);
          break;
        case "ArrowUp":
        case "w":
          mapApi.panBy(0, KEY_PAN_PX);
          break;
        case "ArrowDown":
        case "s":
          mapApi.panBy(0, -KEY_PAN_PX);
          break;
        case "+":
        case "=":
          mapApi.zoomBy(1.25);
          break;
        case "-":
        case "_":
          mapApi.zoomBy(0.8);
          break;
        case "0":
          mapApi.fitWorld(true);
          break;
        case "f":
          if (state.selectedId === null) return;
          state.setFollowing(!state.following);
          break;
        case "l":
          if (state.origin.active) state.toggleOriginPanel("log");
          else state.setLogOpen(!state.logOpen);
          break;
        case " ":
          if (state.mode !== "local" || event.target instanceof HTMLButtonElement) return;
          sim.togglePlay();
          break;
        case ".":
          if (state.mode !== "local") return;
          sim.step(1);
          break;
        default: {
          if (state.mode !== "local") return;
          if (inEons()) {
            const eonsSpeed = eonsSpeedForKey(key);
            if (eonsSpeed === null) return;
            cosmosController.setEonsSpeed(eonsSpeed);
            if (!state.playing) sim.play();
            break;
          }
          if (state.origin.active) {
            const originSpeed = originSpeedForKey(key);
            if (originSpeed === null) return;
            sim.setOriginSpeed(originSpeed);
            break;
          }
          const speed = speedForKey(key);
          if (speed === null) return;
          sim.setSpeed(speed);
        }
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

function useBoot(): void {
  useEffect(() => {
    let replay = null;
    try {
      replay = parseReplayFragment(window.location.hash);
    } catch (error) {
      useCivStore.getState().pushNotice(error instanceof Error ? error.message : String(error));
    }
    const stopDirector = startDirector();
    let stopToybox: (() => void) | null = null;
    let disposed = false;
    importWithRetry(() => import("./toybox/runtime"))
      .then((module) => {
        if (!disposed) stopToybox = module.startToybox();
      })
      .catch((error: unknown) => {
        useCivStore.getState().pushNotice(`Badges and the reel buffer could not start: ${error instanceof Error ? error.message : String(error)}`, "calm");
      });
    const launch = parseLaunchSearch(window.location.search);
    if (replay) {
      sim.startReplay(replay);
    } else if (launch.live && LIVE_SERVER.available) {
      useCivStore.getState().setPendingCitizen(launch.citizen);
      sim.startLive(LIVE_SERVER.defaultUrl);
    } else if (launch.world) {
      sim.startLocal(launch.world.seed, launch.world.settings);
      sim.play();
      startGuide();
    } else {
      if (launch.live) useCivStore.getState().pushNotice("This build has no live server, so the link opens a world of your own.", "calm");
      useCivStore.getState().setTitleOpen(true);
      sim.startLocal();
    }
    return () => {
      disposed = true;
      stopToybox?.();
      stopDirector();
      sim.dispose();
      lab.dispose();
    };
  }, []);
}

function useAutoFrameFirstSettlement(): void {
  useEffect(
    () =>
      useCivStore.subscribe((state, previous) => {
        if (state.autoFramed || state.frame === previous.frame || !state.frame) return;
        if (state.titleOpen || state.origin.active || state.frame.settlements.length === 0) return;
        state.setAutoFramed(true);
        if (state.following || state.selectedId !== null || performance.now() - lastManualMove() < AUTO_FRAME_QUIET_MS) return;
        const first = state.frame.settlements.reduce((best, entry) => (entry.population > best.population ? entry : best));
        state.focusOn(first.x, first.y, true, { x: 0, y: 0 }, SETTLEMENT_TILE_PX);
      }),
    [],
  );
}

function Hud() {
  const mode = useCivStore((state) => state.mode);
  const hasSelection = useCivStore((state) => state.selectedId !== null || state.selectedSettlement !== null);
  return (
    <div className="hud" data-drawer={hasSelection} data-mode={mode}>
      <TopLeft />
      <div className="top-center">
        <TimePill />
      </div>
      <TopRight />
      <HudSection section="ladder" label="Ladder" className="left-rail">
        <KardashevBar />
        <Ladder />
        <ScenarioBrief />
      </HudSection>
      <ScaleSwitcher />
      {mode === "live" && !hasSelection && (
        <HudSection section="roster" label="Agents" className="roster-dock">
          <AgentRoster />
        </HudSection>
      )}
      <Drawer />
      <Banner />
      <PresenceTheatre />
      <RecapCard />
      <SagaLiveDock />
      <div className="bottom-stack">
        <Toasts />
      </div>
      <SubtitleStrip />
      <BottomBar />
      <HudSection section="minimap" label="Map" className="minimap-dock">
        <Minimap />
      </HudSection>
      <GuideCoach />
      <LogSheet />
      <GeneOverlayDriver />
    </div>
  );
}

export function App() {
  useKeyboardShortcuts();
  useBoot();
  useAutoFrameFirstSettlement();
  usePreloadAfterFirstFrame();
  const newWorldOpen = useCivStore((state) => state.newWorldOpen);
  const escaping = useCivStore((state) => state.escapeMoment !== null);
  const labOpen = useCivStore((state) => state.labOpen);
  const storyOpen = useCivStore((state) => state.storyOpen);
  const titleOpen = useCivStore((state) => state.titleOpen);
  const originActive = useCivStore((state) => state.origin.active);
  const tabletopOpen = useCivStore((state) => state.tabletopOpen);
  const hudHidden = useCivStore((state) => state.hudHidden);
  const broadcasting = useDirectorStore((state) => state.overlay !== "off");
  const exhibitOpen = useToyboxStore((state) => state.exhibit !== null);
  const hudAllowed = !labOpen && !storyOpen && !titleOpen && !tabletopOpen;
  const normalHud = hudAllowed && !hudHidden && (originActive || !broadcasting);
  return (
    <>
      <div className="app" inert={escaping}>
        <main className="stage" aria-label="World map" aria-hidden={labOpen || storyOpen || tabletopOpen}>
          <MapView />
          {!originActive && <CosmosStage />}
          <LoadingVeil />
          <FatalError />
        </main>
        {normalHud && (originActive ? (
          <Suspense fallback={null}>
            <OriginHud />
          </Suspense>
        ) : (
          <Hud />
        ))}
        <StageHost visible={hudAllowed && (!hudHidden || broadcasting)} />
        {hudAllowed && hudHidden && !broadcasting && <HudHiddenHint />}
        {labOpen && (
          <Suspense fallback={<div className="tabletop-loading">Opening the lab…</div>}>
            <LabWorkspace />
          </Suspense>
        )}
        {storyOpen && (
          <PanelBoundary title="Story & Analysis" onClose={closeStory}>
            <Suspense fallback={<PanelLoading title="Story & Analysis" onClose={closeStory} />}>
              <StoryWorkspace />
            </Suspense>
          </PanelBoundary>
        )}
        <TitleScreen />
        {newWorldOpen && (
          <Suspense fallback={null}>
            <NewWorldDialog />
          </Suspense>
        )}
        {exhibitOpen && (
          <Suspense fallback={<div className="tabletop-loading">Opening the exhibit…</div>}>
            <ExhibitViewer />
          </Suspense>
        )}
        {tabletopOpen && (
          <Suspense fallback={<div className="tabletop-loading">Setting the table…</div>}>
            <TabletopView />
          </Suspense>
        )}
      </div>
      <EscapeMoment />
      <EndingHost />
      <NewVersionPrompt />
    </>
  );
}

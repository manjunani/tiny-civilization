import { lazy, Suspense, useEffect } from "react";
import { cosmosController, eonsSpeedForKey } from "./cosmos/controller";
import { KardashevBar } from "./cosmos/hud/KardashevBar";
import { ScaleSwitcher } from "./cosmos/hud/ScaleSwitcher";
import { CosmosStage } from "./cosmos/stage/CosmosStage";
import { inEons } from "./cosmos/store";
import { AgentRoster } from "./hud/AgentRoster";
import { Banner } from "./hud/Banner";
import { BottomBar } from "./hud/BottomBar";
import { Drawer } from "./hud/Drawer";
import { GuideCoach } from "./hud/GuideCoach";
import { Ladder } from "./hud/Ladder";
import { LogSheet } from "./hud/LogSheet";
import { Minimap } from "./hud/Minimap";
import { TimePill } from "./hud/TimePill";
import { TitleScreen } from "./hud/TitleScreen";
import { Toasts } from "./hud/Toasts";
import { TopLeft, TopRight } from "./hud/TopCorners";
import { lab } from "./lab/labController";
import { LabWorkspace } from "./lab/LabWorkspace";
import { MapView } from "./map/MapView";
import { mapApi } from "./map/mapApi";
import { sim } from "./sim/controller";
import { startDirector } from "./sim/director";
import { parseReplayFragment } from "./sim/replay";
import { speedForKey } from "./sim/time";
import { useCivStore } from "./store";
import { GeneOverlayDriver } from "./story/ui/GeneOverlay";
import { isDialogOpen } from "./ui/Dialog";
import { FatalError, LoadingVeil } from "./ui/MapOverlays";
import { OriginHud } from "./origin/hud/OriginHud";
import { originSpeedForKey } from "./origin/slice";
import { EscapeMoment } from "./ui/Moments";
import { NewWorldDialog } from "./ui/NewWorldDialog";

const KEY_PAN_PX = 72;
const TabletopView = lazy(() => import("./tabletop/TabletopView"));
const StoryWorkspace = lazy(() => import("./story/ui/StoryWorkspace").then((module) => ({ default: module.StoryWorkspace })));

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
      if (state.labOpen || state.storyOpen || state.escapeMoment) return;
      if (event.key === "Escape") {
        handleEscape();
        return;
      }
      if (state.titleOpen || state.tabletopOpen) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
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
    if (replay) {
      sim.startReplay(replay);
    } else {
      useCivStore.getState().setTitleOpen(true);
      sim.startLocal();
    }
    return () => {
      stopDirector();
      sim.dispose();
      lab.dispose();
    };
  }, []);
}

function Hud() {
  const mode = useCivStore((state) => state.mode);
  const hasSelection = useCivStore((state) => state.selectedId !== null || state.selectedSettlement !== null);
  return (
    <div className="hud" data-drawer={hasSelection}>
      <TopLeft />
      <div className="top-center">
        <TimePill />
      </div>
      <TopRight />
      <div className="left-rail">
        <KardashevBar />
        <Ladder />
      </div>
      <ScaleSwitcher />
      {mode === "live" && !hasSelection && <AgentRoster />}
      <Drawer />
      <Banner />
      <div className="bottom-stack">
        <Toasts />
      </div>
      <BottomBar />
      <div className="minimap-dock">
        <Minimap />
      </div>
      <GuideCoach />
      <LogSheet />
      <GeneOverlayDriver />
    </div>
  );
}

export function App() {
  useKeyboardShortcuts();
  useBoot();
  const escaping = useCivStore((state) => state.escapeMoment !== null);
  const labOpen = useCivStore((state) => state.labOpen);
  const storyOpen = useCivStore((state) => state.storyOpen);
  const titleOpen = useCivStore((state) => state.titleOpen);
  const originActive = useCivStore((state) => state.origin.active);
  const tabletopOpen = useCivStore((state) => state.tabletopOpen);
  return (
    <>
      <div className="app" inert={escaping}>
        <main className="stage" aria-label="World map" aria-hidden={labOpen || storyOpen || tabletopOpen}>
          <MapView />
          {!originActive && <CosmosStage />}
          <LoadingVeil />
          <FatalError />
        </main>
        {!labOpen && !storyOpen && !titleOpen && !tabletopOpen && (originActive ? <OriginHud /> : <Hud />)}
        <LabWorkspace />
        {storyOpen && !originActive && (
          <Suspense fallback={<div className="tabletop-loading">Opening the story…</div>}>
            <StoryWorkspace />
          </Suspense>
        )}
        <TitleScreen />
        <NewWorldDialog />
        {tabletopOpen && (
          <Suspense fallback={<div className="tabletop-loading">Setting the table…</div>}>
            <TabletopView />
          </Suspense>
        )}
      </div>
      <EscapeMoment />
    </>
  );
}

import { PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import { BudgetGuard, LOWERED_SCALE } from "../budget";
import { nextLift, nextTilt } from "../comfort";
import { TabletopDiorama } from "../scene/diorama";
import type { TabletopActions, TabletopSource } from "../source";
import type { WristMenuAction } from "../wristMenu";
import { Dial3D } from "./dial3d";
import { XrInput } from "./input";
import { PanelBoard } from "./panelBoard";
import { TablePlacement } from "./placement";
import { XR_MODE, XR_OPTIONAL_FEATURES, XR_REQUIRED_FEATURES } from "./support";
import { WristMenu3D } from "./wristMenu3d";

export interface XrHandle {
  end(): Promise<void>;
}

export interface XrCallbacks {
  onEnd(): void;
}

let nextFramebufferScale = 1;

export function framebufferScaleForNextSession(): number {
  return nextFramebufferScale;
}

function liftLabel(lift: number): string {
  return `Raise ${Math.round(lift * 100)} cm`;
}

function tiltLabel(tiltDeg: number): string {
  return `Tilt ${Math.round(tiltDeg)}°`;
}

export async function startTabletopXR(source: TabletopSource, actions: TabletopActions, callbacks: XrCallbacks): Promise<XrHandle> {
  const xr = navigator.xr;
  if (!xr) throw new Error("This browser has no WebXR.");
  const diorama = TabletopDiorama.fromSource(source);
  if (!diorama) throw new Error("The world is still loading.");
  diorama.reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  let session: XRSession;
  try {
    session = await xr.requestSession(XR_MODE, { requiredFeatures: XR_REQUIRED_FEATURES, optionalFeatures: XR_OPTIONAL_FEATURES });
  } catch (error) {
    diorama.dispose();
    throw error;
  }

  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 0);
  renderer.localClippingEnabled = true;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local-floor");
  renderer.xr.setFramebufferScaleFactor(nextFramebufferScale);
  renderer.xr.setFoveation(1);
  renderer.domElement.className = "tabletop-xr-canvas";
  document.body.appendChild(renderer.domElement);

  const scene = new Scene();
  scene.add(diorama.root);
  diorama.root.visible = false;

  try {
    await renderer.xr.setSession(session);
  } catch (error) {
    diorama.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    await session.end().catch(() => undefined);
    throw error;
  }

  const space = renderer.xr.getReferenceSpace();
  if (!space) {
    diorama.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    await session.end().catch(() => undefined);
    throw new Error("The headset gave no floor reference space.");
  }
  const camera = new PerspectiveCamera(70, 1, 0.01, 30);
  const placement = new TablePlacement(session, space, scene, diorama);
  const board = new PanelBoard(source);
  const dial = new Dial3D();
  const menu = new WristMenu3D();
  diorama.fixtures.add(board.group, dial.group);
  diorama.fixtures.visible = false;
  scene.add(menu.group);
  const budget = new BudgetGuard(["dropNear"]);
  const head = new Vector3();
  let lastTime = 0;
  let resumeWhenVisible = false;
  let ended = false;
  let placedScale = -1;

  const refreshMenuLabels = () => {
    const pose = diorama.comfortPose;
    menu.setLabels({ lift: liftLabel(pose.lift), tilt: tiltLabel(pose.tiltDeg), panels: board.group.visible ? "Hide panels" : "Show panels" });
  };

  const onMenu = (action: WristMenuAction) => {
    switch (action) {
      case "exit":
        void session.end().catch(() => undefined);
        return;
      case "recenter":
        placement.recenter();
        diorama.resetTransform();
        diorama.fixtures.visible = false;
        placedScale = -1;
        return;
      case "panels":
        board.toggle();
        break;
      case "tier":
        actions.cycleScale();
        break;
      case "lift": {
        const pose = diorama.comfortPose;
        diorama.setComfort({ ...pose, lift: nextLift(pose.lift) });
        break;
      }
      case "tilt": {
        const pose = diorama.comfortPose;
        diorama.setComfort({ ...pose, tiltDeg: nextTilt(pose.tiltDeg) });
        break;
      }
    }
    refreshMenuLabels();
  };

  const input = new XrInput(space, diorama, source, actions, placement, dial, menu, {
    onMenu,
    onNote: (note) => board.setNote(note),
  });
  refreshMenuLabels();

  const onSelectStart = (event: XRInputSourceEvent) => {
    placement.selectStart(event);
    input.selectStart(event);
  };
  const onSelectEnd = (event: XRInputSourceEvent) => {
    placement.selectEnd(event);
    input.selectEnd(event);
  };
  const onSelect = (event: XRInputSourceEvent) => {
    if (placement.select(event)) return;
    input.select(event);
  };
  const onSqueezeStart = (event: XRInputSourceEvent) => input.squeezeStart(event);
  const onVisibility = () => {
    if (session.visibilityState === "hidden") {
      if (source.view().playing) {
        resumeWhenVisible = true;
        actions.pause();
      }
    } else if (session.visibilityState === "visible" && resumeWhenVisible) {
      resumeWhenVisible = false;
      actions.play();
    }
  };
  const onDocumentHidden = () => {
    if (document.visibilityState === "hidden") void session.end().catch(() => undefined);
  };
  const onEnd = () => {
    if (ended) return;
    ended = true;
    renderer.setAnimationLoop(null);
    session.removeEventListener("selectstart", onSelectStart);
    session.removeEventListener("selectend", onSelectEnd);
    session.removeEventListener("select", onSelect);
    session.removeEventListener("squeezestart", onSqueezeStart);
    session.removeEventListener("visibilitychange", onVisibility);
    session.removeEventListener("end", onEnd);
    document.removeEventListener("visibilitychange", onDocumentHidden);
    if (resumeWhenVisible) actions.play();
    input.dispose();
    board.dispose();
    dial.dispose();
    menu.dispose();
    placement.dispose();
    diorama.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    callbacks.onEnd();
  };

  session.addEventListener("selectstart", onSelectStart);
  session.addEventListener("selectend", onSelectEnd);
  session.addEventListener("select", onSelect);
  session.addEventListener("squeezestart", onSqueezeStart);
  session.addEventListener("visibilitychange", onVisibility);
  session.addEventListener("end", onEnd);
  document.addEventListener("visibilitychange", onDocumentHidden);

  renderer.setAnimationLoop((time: number, frame?: XRFrame) => {
    if (!frame) return;
    const dt = lastTime === 0 ? 0 : Math.min(100, time - lastTime);
    lastTime = time;
    const workStart = performance.now();
    const viewer = frame.getViewerPose(space);
    placement.frame(frame, viewer);
    if (placement.confirmed) {
      const scale = diorama.root.scale.x;
      if (scale !== placedScale) {
        placedScale = scale;
        const width = diorama.layout.width * scale;
        const depth = diorama.layout.depth * scale;
        board.place(width, depth);
        dial.place(width);
      }
      diorama.fixtures.visible = true;
    }
    if (viewer) {
      const p = viewer.transform.position;
      head.set(p.x, p.y, p.z);
      diorama.updateLodFromDistance(diorama.headDistance(head));
    }
    input.frame(frame, viewer, workStart);
    diorama.update(dt);
    dial.update(dt);
    board.update(workStart);
    renderer.render(scene, camera);
    if (budget.sample(performance.now() - workStart) === "dropNear") {
      diorama.allowNear(false);
      nextFramebufferScale = LOWERED_SCALE;
    }
  });

  return {
    end: async () => {
      if (!ended) await session.end().catch(() => undefined);
    },
  };
}

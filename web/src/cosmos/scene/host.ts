import { Application } from "pixi.js";
import "pixi.js/unsafe-eval";
import { useCivStore } from "../../store";
import type { HostedView } from "../scale";
import { useCosmosStore } from "../store";
import { GalaxyScene } from "./galaxyScene";
import { OrreryScene } from "./orreryScene";
import { PlanetLayer } from "./planetLayer";
import type { CosmosScene, SceneInput } from "./types";

const FRAME_MS = 1000 / 30;
const DRAG_THRESHOLD_PX = 3;
const WHEEL_ZOOM = 1.0015;

export class CosmosSceneHost {
  private readonly scenes = new Map<HostedView, CosmosScene>();
  private active: HostedView | null = null;
  private rafId = 0;
  private dirty = true;
  private lastRenderAt = 0;
  private destroyed = false;
  private readonly unsubscribers: (() => void)[] = [];
  private readonly resizeObserver: ResizeObserver;
  private readonly motionQuery: MediaQueryList | null;
  private drag: { id: number; x: number; y: number; moved: boolean } | null = null;

  private constructor(
    private readonly app: Application,
    private readonly host: HTMLElement,
  ) {
    this.motionQuery = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    this.resizeObserver = new ResizeObserver(() => this.onResize());
    this.resizeObserver.observe(host);
    this.unsubscribers.push(
      useCosmosStore.subscribe((state, previous) => {
        if (state.view !== previous.view || state.frame !== previous.frame || state.bodies !== previous.bodies || state.stars !== previous.stars) this.requestRender();
      }),
      useCivStore.subscribe((state, previous) => {
        if (state.camera !== previous.camera || state.frame !== previous.frame || state.terrain !== previous.terrain || state.playing !== previous.playing) this.requestRender();
      }),
    );
    this.bindPointer();
  }

  static async create(host: HTMLElement): Promise<CosmosSceneHost> {
    const app = new Application();
    await app.init({
      width: Math.max(2, host.clientWidth),
      height: Math.max(2, host.clientHeight),
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      autoStart: false,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preference: "webgl",
    });
    app.ticker.stop();
    app.canvas.classList.add("cosmos-canvas");
    host.appendChild(app.canvas);
    return new CosmosSceneHost(app, host);
  }

  private scene(view: HostedView): CosmosScene {
    const existing = this.scenes.get(view);
    if (existing) return existing;
    const renderer = this.app.renderer;
    const created = view === "planet" ? new PlanetLayer() : view === "system" ? new OrreryScene(renderer) : new GalaxyScene(renderer);
    created.resize(this.app.renderer.width / this.app.renderer.resolution, this.app.renderer.height / this.app.renderer.resolution);
    this.scenes.set(view, created);
    return created;
  }

  show(view: HostedView | null): void {
    if (this.destroyed || view === this.active) return;
    this.app.stage.removeChildren();
    this.active = view;
    const canvas = this.app.canvas;
    canvas.hidden = view === null;
    if (view === null) return;
    const scene = this.scene(view);
    this.app.stage.addChild(scene.root);
    canvas.dataset.interactive = String(scene.interactive);
    canvas.setAttribute("role", scene.interactive ? "img" : "presentation");
    canvas.setAttribute(
      "aria-label",
      view === "system" ? "Solar system orrery. Drag to pan, wheel to zoom, double-click to reset." : view === "galaxy" ? "Galaxy map. Hover a star for when it was last heard from. Drag to pan, wheel to zoom." : "Planet overlay",
    );
    this.requestRender();
  }

  private input(): SceneInput {
    const civ = useCivStore.getState();
    return {
      cosmos: useCosmosStore.getState(),
      camera: civ.camera,
      terrain: civ.terrain,
      frame: civ.frame,
      playing: civ.playing,
      reducedMotion: this.motionQuery?.matches ?? false,
    };
  }

  private requestRender(): void {
    this.dirty = true;
    this.wake();
  }

  private wake(): void {
    if (this.rafId === 0 && !this.destroyed && this.active !== null) this.rafId = requestAnimationFrame(this.onFrame);
  }

  private readonly onFrame = (now: number): void => {
    this.rafId = 0;
    if (this.destroyed || this.active === null) return;
    const scene = this.scenes.get(this.active);
    if (!scene) return;
    const sinceLast = now - this.lastRenderAt;
    if (!this.dirty && sinceLast < FRAME_MS - 1) {
      this.wake();
      return;
    }
    const animating = scene.update(this.input(), now, Math.min(250, sinceLast));
    this.app.renderer.render(this.app.stage);
    this.lastRenderAt = now;
    this.dirty = false;
    if (animating) this.wake();
  };

  private onResize(): void {
    const width = Math.max(2, this.host.clientWidth);
    const height = Math.max(2, this.host.clientHeight);
    this.app.renderer.resize(width, height);
    for (const scene of this.scenes.values()) scene.resize(width, height);
    this.requestRender();
  }

  private activeScene(): CosmosScene | null {
    if (this.active === null) return null;
    const scene = this.scenes.get(this.active);
    return scene && scene.interactive ? scene : null;
  }

  private localPoint(event: PointerEvent | WheelEvent | MouseEvent): { x: number; y: number } {
    const rect = this.app.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (!this.activeScene() || event.button !== 0) return;
    const point = this.localPoint(event);
    this.drag = { id: event.pointerId, x: point.x, y: point.y, moved: false };
    this.app.canvas.setPointerCapture(event.pointerId);
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const scene = this.activeScene();
    if (!scene) return;
    const point = this.localPoint(event);
    if (this.drag && this.drag.id === event.pointerId) {
      const dx = point.x - this.drag.x;
      const dy = point.y - this.drag.y;
      if (this.drag.moved || Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        this.drag = { ...this.drag, x: point.x, y: point.y, moved: true };
        scene.pan?.(dx, dy);
        this.app.canvas.style.cursor = "grabbing";
        this.requestRender();
      }
      return;
    }
    scene.pointerMove?.(point.x, point.y);
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (this.drag && this.drag.id === event.pointerId) {
      if (this.app.canvas.hasPointerCapture(event.pointerId)) this.app.canvas.releasePointerCapture(event.pointerId);
      this.drag = null;
      this.app.canvas.style.cursor = "";
    }
  };

  private readonly onPointerLeave = (): void => {
    this.activeScene()?.pointerLeave?.();
  };

  private readonly onWheel = (event: WheelEvent): void => {
    const scene = this.activeScene();
    if (!scene) return;
    event.preventDefault();
    const point = this.localPoint(event);
    scene.zoomAt?.(point.x, point.y, WHEEL_ZOOM ** -event.deltaY);
    this.requestRender();
  };

  private readonly onDoubleClick = (): void => {
    const scene = this.activeScene();
    if (!scene) return;
    scene.resetView?.();
    this.requestRender();
  };

  private bindPointer(): void {
    const canvas = this.app.canvas;
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("dblclick", this.onDoubleClick);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.resizeObserver.disconnect();
    const canvas = this.app.canvas;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("pointercancel", this.onPointerUp);
    canvas.removeEventListener("pointerleave", this.onPointerLeave);
    canvas.removeEventListener("wheel", this.onWheel);
    canvas.removeEventListener("dblclick", this.onDoubleClick);
    this.app.stage.removeChildren();
    for (const scene of this.scenes.values()) scene.destroy();
    this.scenes.clear();
    this.app.destroy({ removeView: true }, { children: true, texture: false, textureSource: false });
  }
}

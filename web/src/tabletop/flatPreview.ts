import {
  BoxGeometry,
  CircleGeometry,
  Color,
  Mesh,
  MeshLambertMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { BudgetGuard } from "./budget";
import { rayPlaneHit, SLAB_HEIGHT_M } from "./layout";
import type { Lod } from "./lod";
import { pickAlongRay } from "./pick";
import { TabletopDiorama } from "./scene/diorama";
import type { TabletopActions, TabletopSource } from "./source";
import { panBy, scaleAbout, twoHandTransform, type PlanePoint, type WorldTransform } from "./worldTransform";

export const VIRTUAL_TABLE_HEIGHT_M = 0.75;
const MIN_DISTANCE_M = 0.22;
const MAX_DISTANCE_M = 2.4;
const MIN_PITCH = 0.18;
const MAX_PITCH = 1.45;
const CLICK_SLOP_PX = 5;
const ROTATE_SPEED = 0.006;
const BACKGROUND = 0x0e1117;
const KEY_ROTATE_RAD = Math.PI / 12;
const KEY_SCALE = 1.25;

export interface FlatPreviewStatus {
  lod: Lod;
  distance: number;
  scale: number;
}

interface PointerTrack {
  id: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  moved: boolean;
  pan: boolean;
}

interface WorldGesture {
  start: WorldTransform;
  points: Map<number, PlanePoint>;
}

export class FlatPreview {
  readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(48, 1, 0.01, 30);
  private readonly raycaster = new Raycaster();
  private readonly pointerNdc = new Vector2();
  private readonly target = new Vector3(0, VIRTUAL_TABLE_HEIGHT_M, 0);
  private readonly follow = new Vector3();
  private readonly budget = new BudgetGuard();
  private readonly resizeObserver: ResizeObserver;
  private readonly furniture: Mesh[] = [];
  private readonly pointers = new Map<number, PointerTrack>();
  private gesture: WorldGesture | null = null;
  private yaw = 0;
  private pitch = 0.9;
  private distance = 1.25;
  private lastTime = 0;
  private running = false;
  private disposed = false;
  private pixelRatio = 1;
  private lastStatus: FlatPreviewStatus | null = null;

  private constructor(
    private readonly host: HTMLElement,
    private readonly diorama: TabletopDiorama,
    private readonly source: TabletopSource,
    private readonly actions: TabletopActions,
    private readonly onStatus: (status: FlatPreviewStatus) => void,
  ) {
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.localClippingEnabled = true;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.domElement.className = "tabletop-canvas";
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.setAttribute("role", "application");
    this.renderer.domElement.setAttribute(
      "aria-label",
      "3D tabletop. Drag to walk around the table, scroll to lean in, click a citizen or a cell to select it. Shift-drag slides the world, Control-scroll or plus and minus grows it, the bracket keys turn it, R resets it.",
    );
    host.appendChild(this.renderer.domElement);
    this.scene.background = new Color(BACKGROUND);
    this.diorama.reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    this.buildRoom();
    this.diorama.root.position.y = VIRTUAL_TABLE_HEIGHT_M;
    this.scene.add(this.diorama.root);
    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerCancel);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("keydown", this.onKeyDown);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
  }

  static create(host: HTMLElement, source: TabletopSource, actions: TabletopActions, onStatus: (status: FlatPreviewStatus) => void): FlatPreview | null {
    const diorama = TabletopDiorama.fromSource(source);
    if (!diorama) return null;
    return new FlatPreview(host, diorama, source, actions, onStatus);
  }

  private buildRoom(): void {
    const layout = this.diorama.layout;
    const top = new Mesh(new BoxGeometry(layout.width + 0.4, 0.04, layout.depth + 0.36), new MeshLambertMaterial({ color: 0x5b4636 }));
    top.position.y = VIRTUAL_TABLE_HEIGHT_M - 0.02;
    const floor = new Mesh(new CircleGeometry(3, 48), new MeshLambertMaterial({ color: 0x161a22 }));
    floor.rotation.x = -Math.PI / 2;
    this.furniture.push(top, floor);
    this.scene.add(top, floor);
  }

  start(): void {
    if (this.running || this.disposed) return;
    this.running = true;
    this.lastTime = performance.now();
    this.renderer.setAnimationLoop(this.tick);
  }

  stop(): void {
    this.running = false;
    this.renderer.setAnimationLoop(null);
  }

  private readonly tick = (time: number): void => {
    const dt = Math.min(100, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    const workStart = performance.now();
    this.updateFollow();
    this.placeCamera();
    const distance = this.diorama.headDistance(this.camera.position);
    const lod = this.diorama.updateLodFromDistance(distance);
    this.diorama.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.applyBudget(performance.now() - workStart);
    this.report({ lod, distance, scale: this.diorama.worldScale });
  };

  private report(status: FlatPreviewStatus): void {
    const last = this.lastStatus;
    if (last && last.lod === status.lod && Math.abs(last.scale - status.scale) < 0.05) return;
    this.lastStatus = status;
    this.onStatus(status);
  }

  private applyBudget(workMs: number): void {
    const step = this.budget.sample(workMs);
    if (step === "lowerScale") {
      this.renderer.setPixelRatio(this.pixelRatio * this.budget.state.scale);
      this.resize();
    } else if (step === "dropNear") {
      this.diorama.allowNear(false);
    }
  }

  private updateFollow(): void {
    const view = this.source.view();
    if (!view.following || view.selectedId === null || this.diorama.currentTier !== "map") return;
    const position = this.diorama.citizenWorldPosition(view.selectedId, this.follow);
    if (position) this.target.lerp(position, 0.08);
  }

  private placeCamera(): void {
    const horizontal = Math.cos(this.pitch) * this.distance;
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * horizontal,
      this.target.y + Math.sin(this.pitch) * this.distance,
      this.target.z + Math.cos(this.yaw) * horizontal,
    );
    this.camera.lookAt(this.target);
  }

  private resize(): void {
    const width = Math.max(2, this.host.clientWidth);
    const height = Math.max(2, this.host.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  leanIn(factor: number): void {
    this.distance = Math.min(MAX_DISTANCE_M, Math.max(MIN_DISTANCE_M, this.distance * factor));
  }

  orbit(deltaYaw: number, deltaPitch: number): void {
    this.yaw += deltaYaw;
    this.pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, this.pitch + deltaPitch));
  }

  recenter(): void {
    this.target.set(0, VIRTUAL_TABLE_HEIGHT_M, 0);
    this.yaw = 0;
    this.pitch = 0.9;
    this.distance = 1.25;
    this.diorama.resetTransform();
  }

  setWorldScale(scale: number): void {
    this.diorama.setScale(scale);
  }

  turnWorld(delta: number): void {
    this.diorama.setTransform({ ...this.diorama.transform, yaw: this.diorama.transform.yaw + delta });
  }

  get worldScale(): number {
    return this.diorama.worldScale;
  }

  private ray(clientX: number, clientY: number): boolean {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    this.pointerNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    return true;
  }

  private tablePoint(clientX: number, clientY: number): PlanePoint | null {
    if (!this.ray(clientX, clientY)) return null;
    const surfaceY = VIRTUAL_TABLE_HEIGHT_M + SLAB_HEIGHT_M;
    const hit = rayPlaneHit(this.raycaster.ray.origin, this.raycaster.ray.direction, surfaceY);
    if (!hit) return null;
    const local = this.diorama.stagePoint({ x: hit.x, y: surfaceY, z: hit.z });
    return { x: local.x, z: local.z };
  }

  private startGesture(): void {
    const points = new Map<number, PlanePoint>();
    for (const pointer of this.pointers.values()) {
      const point = this.tablePoint(pointer.x, pointer.y);
      if (point) points.set(pointer.id, point);
    }
    this.gesture = { start: this.diorama.transform, points };
  }

  private updateGesture(): void {
    const gesture = this.gesture;
    if (!gesture) return;
    const ids = [...gesture.points.keys()];
    const rect = this.diorama.rect;
    if (ids.length >= 2) {
      const [ia, ib] = ids as [number, number];
      const pa = this.pointers.get(ia);
      const pb = this.pointers.get(ib);
      const a1 = pa ? this.tablePoint(pa.x, pa.y) : null;
      const b1 = pb ? this.tablePoint(pb.x, pb.y) : null;
      if (!a1 || !b1) return;
      this.diorama.setTransform(twoHandTransform(gesture.start, gesture.points.get(ia) as PlanePoint, gesture.points.get(ib) as PlanePoint, a1, b1, rect));
      return;
    }
    const id = ids[0];
    if (id === undefined) return;
    const pointer = this.pointers.get(id);
    const now = pointer ? this.tablePoint(pointer.x, pointer.y) : null;
    const from = gesture.points.get(id);
    if (!now || !from) return;
    this.diorama.setTransform(panBy(gesture.start, now.x - from.x, now.z - from.z, rect));
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.pointers.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false, pan: event.shiftKey });
    this.renderer.domElement.setPointerCapture(event.pointerId);
    if (event.shiftKey || this.pointers.size >= 2) this.startGesture();
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const pointer = this.pointers.get(event.pointerId);
    if (!pointer) return;
    if (Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) > CLICK_SLOP_PX) pointer.moved = true;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (this.gesture) {
      this.updateGesture();
      return;
    }
    if (pointer.moved) this.orbit(-dx * ROTATE_SPEED, dy * ROTATE_SPEED);
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const pointer = this.pointers.get(event.pointerId);
    if (!pointer) return;
    this.pointers.delete(event.pointerId);
    if (this.renderer.domElement.hasPointerCapture(event.pointerId)) this.renderer.domElement.releasePointerCapture(event.pointerId);
    const hadGesture = this.gesture !== null;
    if (hadGesture) {
      this.gesture = this.pointers.size > 0 && [...this.pointers.values()].some((entry) => entry.pan) ? this.gesture : null;
      if (this.gesture) this.startGesture();
    }
    if (!hadGesture && !pointer.moved && !pointer.pan) this.pinchAt(event.clientX, event.clientY);
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size < 2 && ![...this.pointers.values()].some((entry) => entry.pan)) this.gesture = null;
  };

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    if (event.ctrlKey || event.metaKey) {
      const pivot = this.tablePoint(event.clientX, event.clientY) ?? { x: 0, z: 0 };
      this.diorama.setTransform(scaleAbout(this.diorama.transform, Math.exp(-delta * 0.002), pivot, this.diorama.rect));
      return;
    }
    this.leanIn(Math.exp(delta * 0.0012));
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case "+":
      case "=":
        this.diorama.setTransform(scaleAbout(this.diorama.transform, KEY_SCALE, { x: 0, z: 0 }, this.diorama.rect));
        break;
      case "-":
      case "_":
        this.diorama.setTransform(scaleAbout(this.diorama.transform, 1 / KEY_SCALE, { x: 0, z: 0 }, this.diorama.rect));
        break;
      case "[":
        this.turnWorld(KEY_ROTATE_RAD);
        break;
      case "]":
        this.turnWorld(-KEY_ROTATE_RAD);
        break;
      case "r":
      case "R":
        this.recenter();
        break;
      case "ArrowLeft":
        this.orbit(0.12, 0);
        break;
      case "ArrowRight":
        this.orbit(-0.12, 0);
        break;
      case "ArrowUp":
        this.leanIn(1 / 1.15);
        break;
      case "ArrowDown":
        this.leanIn(1.15);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  private pinchAt(clientX: number, clientY: number): void {
    if (!this.ray(clientX, clientY)) return;
    pickAlongRay(this.diorama, this.source, this.actions, this.raycaster.ray.origin, this.raycaster.ray.direction);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("pointercancel", this.onPointerCancel);
    canvas.removeEventListener("wheel", this.onWheel);
    canvas.removeEventListener("keydown", this.onKeyDown);
    this.resizeObserver.disconnect();
    this.diorama.dispose();
    for (const mesh of this.furniture) {
      mesh.geometry.dispose();
      (mesh.material as MeshLambertMaterial).dispose();
    }
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    canvas.remove();
  }
}

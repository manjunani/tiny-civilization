import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
} from "three";
import { detentAngle, DIAL_SWEEP_DEGREES, type Detent } from "../dialDetents";
import { DetentConfirm, DialGesture, type DialStep } from "../dialGesture";
import type { Vec3Like } from "../layout";
import { easeFactor } from "../worldTransform";

export const DIAL_RADIUS_M = 0.034;
export const DIAL_REACH_M = 0.07;
export const DIAL_EDGE_GAP_M = 0.07;
const DIAL_HEIGHT_M = 0.022;
const MAX_TICKS = 8;
const LABEL_W_PX = 512;
const LABEL_H_PX = 128;
const LABEL_W_M = 0.12;
const KNOB_COLOR = 0x2a2f3a;
const POINTER_COLOR = 0x2563eb;
const TICK_COLOR = 0x71717a;
const ACTIVE_TICK_COLOR = 0xf5b83d;
const UP = new Vector3(0, 1, 0);

export type DialRelease = { kind: "none" } | { kind: "apply"; index: number } | { kind: "arm"; index: number } | { kind: "confirm"; index: number };

export class Dial3D {
  readonly group = new Group();
  private readonly knob: Mesh<CylinderGeometry, MeshLambertMaterial>;
  private readonly pointer: Mesh<BoxGeometry, MeshBasicMaterial>;
  private readonly ticks: InstancedMesh<BoxGeometry, MeshBasicMaterial>;
  private readonly label: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly labelCanvas: HTMLCanvasElement;
  private readonly labelTexture: CanvasTexture;
  private readonly gesture = new DialGesture(1);
  private readonly confirmer = new DetentConfirm();
  private readonly matrix = new Matrix4();
  private readonly local = new Vector3();
  private readonly quaternion = new Quaternion();
  private detents: readonly Detent[] = [];
  private readonly tickColor = new Color();
  private shownAngle = 0;
  private labelText = "";
  private paintedActive = -1;
  private paintedCount = -1;

  constructor() {
    this.group.name = "speed-dial";
    this.knob = new Mesh(new CylinderGeometry(DIAL_RADIUS_M, DIAL_RADIUS_M * 1.08, DIAL_HEIGHT_M, 32), new MeshLambertMaterial({ color: KNOB_COLOR }));
    this.knob.position.y = DIAL_HEIGHT_M / 2;
    this.pointer = new Mesh(new BoxGeometry(0.004, 0.003, DIAL_RADIUS_M * 0.8).translate(0, 0, -DIAL_RADIUS_M * 0.45), new MeshBasicMaterial({ color: POINTER_COLOR }));
    this.pointer.position.y = DIAL_HEIGHT_M + 0.0016;
    this.ticks = new InstancedMesh(new BoxGeometry(0.0025, 0.002, 0.008), new MeshBasicMaterial(), MAX_TICKS);
    this.ticks.count = 0;
    this.ticks.frustumCulled = false;
    this.labelCanvas = document.createElement("canvas");
    this.labelCanvas.width = LABEL_W_PX;
    this.labelCanvas.height = LABEL_H_PX;
    this.labelTexture = new CanvasTexture(this.labelCanvas);
    this.labelTexture.colorSpace = SRGBColorSpace;
    this.label = new Mesh(new PlaneGeometry(LABEL_W_M, (LABEL_W_M * LABEL_H_PX) / LABEL_W_PX), new MeshBasicMaterial({ map: this.labelTexture, transparent: true, depthWrite: false }));
    this.label.position.set(0, DIAL_HEIGHT_M + 0.03, 0);
    this.label.rotation.x = -0.35;
    this.group.add(this.knob, this.pointer, this.ticks, this.label);
  }

  place(tableWidthM: number): void {
    this.group.position.set(tableWidthM / 2 + DIAL_EDGE_GAP_M, 0, 0.04);
  }

  get grabbing(): boolean {
    return this.gesture.grabbing;
  }

  pendingIndex(now: number): number | null {
    return this.confirmer.pending(now);
  }

  setDetents(detents: readonly Detent[], stateIndex: number, now: number): void {
    if (detents !== this.detents) {
      this.detents = detents;
      this.gesture.setCount(detents.length);
      this.confirmer.cancel();
      this.layoutTicks();
    }
    const pending = this.confirmer.pending(now);
    this.gesture.sync(pending ?? stateIndex);
  }

  private layoutTicks(): void {
    const count = Math.min(MAX_TICKS, this.detents.length);
    const offset = new Vector3();
    for (let index = 0; index < count; index += 1) {
      const angle = (detentAngle(index, this.detents.length, DIAL_SWEEP_DEGREES) * Math.PI) / 180;
      offset.set(Math.sin(angle) * DIAL_RADIUS_M * 1.32, 0.001, -Math.cos(angle) * DIAL_RADIUS_M * 1.32);
      this.quaternion.setFromAxisAngle(UP, -angle);
      this.matrix.compose(offset, this.quaternion, new Vector3(1, 1, 1));
      this.ticks.setMatrixAt(index, this.matrix);
    }
    this.ticks.count = count;
    this.ticks.instanceMatrix.needsUpdate = true;
  }

  near(worldPoint: Vec3Like): boolean {
    this.local.set(worldPoint.x, worldPoint.y, worldPoint.z);
    this.group.worldToLocal(this.local);
    return Math.hypot(this.local.x, this.local.z) <= DIAL_REACH_M && this.local.y > -0.03 && this.local.y < 0.12;
  }

  angleOf(worldPoint: Vec3Like): number {
    this.local.set(worldPoint.x, worldPoint.y, worldPoint.z);
    this.group.worldToLocal(this.local);
    return (Math.atan2(this.local.x, -this.local.z) * 180) / Math.PI;
  }

  grab(worldPoint: Vec3Like): void {
    this.gesture.grab(this.angleOf(worldPoint), this.gesture.currentIndex);
  }

  move(worldPoint: Vec3Like): DialStep | null {
    return this.gesture.move(this.angleOf(worldPoint));
  }

  release(now: number): DialRelease {
    const index = this.gesture.release();
    if (index === null) return { kind: "none" };
    const detent = this.detents[index];
    if (!detent?.confirm) {
      this.confirmer.cancel();
      return { kind: "apply", index };
    }
    if (this.confirmer.pending(now) === index && this.confirmer.confirm(index, now)) return { kind: "confirm", index };
    this.confirmer.arm(index, now);
    return { kind: "arm", index };
  }

  cancelPending(): void {
    this.confirmer.cancel();
  }

  get index(): number {
    return this.gesture.currentIndex;
  }

  update(dtMs: number): void {
    const target = this.gesture.grabbing ? this.gesture.currentAngle : detentAngle(this.gesture.currentIndex, Math.max(1, this.detents.length));
    this.shownAngle += (target - this.shownAngle) * easeFactor(dtMs);
    this.pointer.rotation.y = -(this.shownAngle * Math.PI) / 180;
    const active = this.gesture.currentIndex;
    if (active !== this.paintedActive || this.ticks.count !== this.paintedCount) {
      this.paintedActive = active;
      this.paintedCount = this.ticks.count;
      for (let index = 0; index < this.ticks.count; index += 1) this.ticks.setColorAt(index, this.tickColor.setHex(index === active ? ACTIVE_TICK_COLOR : TICK_COLOR));
      if (this.ticks.instanceColor) this.ticks.instanceColor.needsUpdate = true;
    }
    this.drawLabel(this.detents[active]?.label ?? "");
  }

  private drawLabel(text: string): void {
    if (text === this.labelText) return;
    this.labelText = text;
    const ctx = this.labelCanvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, LABEL_W_PX, LABEL_H_PX);
    ctx.fillStyle = "rgba(17, 19, 24, 0.85)";
    ctx.beginPath();
    ctx.roundRect(6, 6, LABEL_W_PX - 12, LABEL_H_PX - 12, 28);
    ctx.fill();
    ctx.fillStyle = "#f4f4f5";
    ctx.font = '650 64px "Geist Variable", "Geist", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, LABEL_W_PX / 2, LABEL_H_PX / 2 + 2, LABEL_W_PX - 40);
    this.labelTexture.needsUpdate = true;
  }

  dispose(): void {
    this.knob.geometry.dispose();
    this.knob.material.dispose();
    this.pointer.geometry.dispose();
    this.pointer.material.dispose();
    this.ticks.geometry.dispose();
    this.ticks.material.dispose();
    this.ticks.dispose();
    this.label.geometry.dispose();
    this.label.material.dispose();
    this.labelTexture.dispose();
    this.group.removeFromParent();
  }
}

export function pulseHaptics(source: XRInputSource, intensity = 0.4, durationMs = 18): void {
  const gamepad = source.gamepad as (Gamepad & { hapticActuators?: readonly { pulse?: (value: number, duration: number) => Promise<boolean> }[] }) | undefined;
  const actuator = gamepad?.hapticActuators?.[0];
  if (actuator?.pulse) {
    void actuator.pulse(intensity, durationMs).catch(() => undefined);
    return;
  }
  const vibration = (gamepad as { vibrationActuator?: { playEffect?: (type: string, params: object) => Promise<unknown> } } | undefined)?.vibrationActuator;
  void vibration?.playEffect?.("dual-rumble", { duration: durationMs, strongMagnitude: intensity, weakMagnitude: intensity })?.catch(() => undefined);
}

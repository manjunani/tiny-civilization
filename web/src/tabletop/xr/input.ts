import { Quaternion, Vector3 } from "three";
import { FingertipTap } from "../comfort";
import { detentForState } from "../dialDetents";
import { pickAlongRay, pickBelowPoint } from "../pick";
import type { TabletopDiorama } from "../scene/diorama";
import { detentsOf, dialSpeedOf, runDetent, type TabletopActions, type TabletopSource } from "../source";
import { palmNormal, PalmUpDetector, type WristMenuAction } from "../wristMenu";
import { twoHandTransform, withinTableReach, type PlanePoint, type WorldTransform } from "../worldTransform";
import { pulseHaptics, type Dial3D } from "./dial3d";
import type { TablePlacement } from "./placement";
import type { WristMenu3D } from "./wristMenu3d";

export const ARMED_EONS_NOTE = "Pinch the dial again to enter Eons. There is no way back to the hourly map.";
export const PASSING_EONS_NOTE = "Let go on Eons, then pinch the dial again to confirm.";

const PINCH_JOINTS = ["index-finger-tip", "thumb-tip", "wrist", "index-finger-metacarpal", "pinky-finger-metacarpal"] as const;

interface HandJoints {
  indexTip: Vector3;
  thumbTip: Vector3;
  wrist: Vector3;
  indexMeta: Vector3;
  pinkyMeta: Vector3;
}

interface InputState {
  source: XRInputSource;
  selecting: boolean;
  consumed: boolean;
  dial: boolean;
  point: Vector3 | null;
  joints: HandJoints | null;
  tap: FingertipTap;
}

interface TwoHand {
  a: InputState;
  b: InputState;
  start: WorldTransform;
  a0: PlanePoint;
  b0: PlanePoint;
}

export interface XrInputCallbacks {
  onMenu(action: WristMenuAction): void;
  onNote(note: string | null): void;
}

function newJoints(): HandJoints {
  return { indexTip: new Vector3(), thumbTip: new Vector3(), wrist: new Vector3(), indexMeta: new Vector3(), pinkyMeta: new Vector3() };
}

export class XrInput {
  private readonly states = new Map<XRInputSource, InputState>();
  private readonly palm = new PalmUpDetector();
  private readonly head = new Vector3();
  private readonly scratch = new Vector3();
  private readonly orientation = new Quaternion();
  private twoHand: TwoHand | null = null;
  private controllerMenu = false;
  private note: string | null = null;

  constructor(
    private readonly space: XRReferenceSpace,
    private readonly diorama: TabletopDiorama,
    private readonly source: TabletopSource,
    private readonly actions: TabletopActions,
    private readonly placement: TablePlacement,
    private readonly dial: Dial3D,
    private readonly menu: WristMenu3D,
    private readonly callbacks: XrInputCallbacks,
  ) {}

  private state(source: XRInputSource): InputState {
    let state = this.states.get(source);
    if (!state) {
      state = { source, selecting: false, consumed: false, dial: false, point: null, joints: null, tap: new FingertipTap() };
      this.states.set(source, state);
    }
    return state;
  }

  private setNote(note: string | null): void {
    if (note === this.note) return;
    this.note = note;
    this.callbacks.onNote(note);
  }

  forget(source: XRInputSource): void {
    const state = this.states.get(source);
    if (state?.dial) this.dial.release(performance.now());
    if (this.twoHand && (this.twoHand.a.source === source || this.twoHand.b.source === source)) this.twoHand = null;
    this.states.delete(source);
  }

  selectStart(event: XRInputSourceEvent): void {
    const state = this.state(event.inputSource);
    this.sample(state, event.frame);
    state.selecting = true;
    state.consumed = false;
    if (!this.placement.confirmed || !state.point) return;
    if (this.menu.group.visible) {
      const ray = this.rayOf(event.frame, event.inputSource);
      const action = ray ? this.menu.hitRay(ray.origin, ray.direction, performance.now()) : null;
      if (action) {
        state.consumed = true;
        this.callbacks.onMenu(action);
        return;
      }
    }
    if (this.dial.near(state.point) && !this.dial.grabbing) {
      this.dial.grab(state.point);
      state.dial = true;
      state.consumed = true;
      pulseHaptics(event.inputSource, 0.25, 12);
    }
  }

  selectEnd(event: XRInputSourceEvent): void {
    const state = this.state(event.inputSource);
    state.selecting = false;
    if (this.twoHand && (this.twoHand.a === state || this.twoHand.b === state)) this.twoHand = null;
    if (!state.dial) return;
    state.dial = false;
    const release = this.dial.release(performance.now());
    const detents = detentsOf(this.source.view());
    if (release.kind === "apply") {
      const detent = detents[release.index];
      if (detent) runDetent(this.actions, detent);
      this.setNote(null);
    } else if (release.kind === "arm") {
      this.setNote(ARMED_EONS_NOTE);
    } else if (release.kind === "confirm") {
      const detent = detents[release.index];
      if (detent) runDetent(this.actions, detent);
      this.setNote(null);
    }
  }

  select(event: XRInputSourceEvent): void {
    const state = this.state(event.inputSource);
    const consumed = state.consumed;
    state.consumed = false;
    if (consumed) return;
    const ray = this.rayOf(event.frame, event.inputSource);
    if (ray) pickAlongRay(this.diorama, this.source, this.actions, ray.origin, ray.direction);
  }

  squeezeStart(event: XRInputSourceEvent): void {
    if (event.inputSource.hand || event.inputSource.handedness !== "left") return;
    this.controllerMenu = !this.controllerMenu;
    if (!this.controllerMenu) this.menu.hide();
  }

  private rayOf(frame: XRFrame, source: XRInputSource): { origin: Vector3; direction: Vector3 } | null {
    const pose = frame.getPose(source.targetRaySpace, this.space);
    if (!pose) return null;
    const p = pose.transform.position;
    const o = pose.transform.orientation;
    return { origin: new Vector3(p.x, p.y, p.z), direction: new Vector3(0, 0, -1).applyQuaternion(this.orientation.set(o.x, o.y, o.z, o.w)) };
  }

  private sample(state: InputState, frame: XRFrame): void {
    const hand = state.source.hand;
    if (hand && typeof frame.getJointPose === "function") {
      const joints = (state.joints ??= newJoints());
      const targets = [joints.indexTip, joints.thumbTip, joints.wrist, joints.indexMeta, joints.pinkyMeta];
      let complete = true;
      PINCH_JOINTS.forEach((name, index) => {
        const space = hand.get(name);
        const pose = space ? frame.getJointPose?.(space, this.space) : undefined;
        const target = targets[index] as Vector3;
        if (!pose) {
          complete = false;
          return;
        }
        target.set(pose.transform.position.x, pose.transform.position.y, pose.transform.position.z);
      });
      if (!complete) {
        state.point = null;
        return;
      }
      state.point ??= new Vector3();
      state.point.copy(joints.indexTip).add(joints.thumbTip).multiplyScalar(0.5);
      return;
    }
    state.joints = null;
    const space = state.source.gripSpace ?? state.source.targetRaySpace;
    const pose = frame.getPose(space, this.space);
    if (!pose) {
      state.point = null;
      return;
    }
    state.point ??= new Vector3();
    state.point.set(pose.transform.position.x, pose.transform.position.y, pose.transform.position.z);
  }

  frame(frame: XRFrame, viewer: XRViewerPose | undefined, now: number): void {
    if (viewer) this.head.set(viewer.transform.position.x, viewer.transform.position.y, viewer.transform.position.z);
    const session = frame.session;
    const alive = new Set<XRInputSource>();
    for (const source of session.inputSources) {
      alive.add(source);
      this.sample(this.state(source), frame);
    }
    for (const source of [...this.states.keys()]) if (!alive.has(source)) this.forget(source);
    const view = this.source.view();
    const detents = detentsOf(view);
    this.dial.setDetents(detents, detentForState(detents, dialSpeedOf(view), view.playing), now);
    if (this.note === ARMED_EONS_NOTE && this.dial.pendingIndex(now) === null) this.setNote(null);
    if (!this.placement.confirmed) {
      this.menu.hide();
      return;
    }
    this.updateDial();
    this.updateTwoHand();
    this.updateMenu(now);
    this.updateFingertips();
  }

  private updateDial(): void {
    for (const state of this.states.values()) {
      if (!state.dial || !state.point) continue;
      const step = this.dial.move(state.point);
      if (!step) continue;
      for (let tick = 0; tick < Math.min(3, step.crossed); tick += 1) pulseHaptics(state.source, 0.4, 16);
      const detent = detentsOf(this.source.view())[step.index];
      if (!detent) continue;
      if (detent.confirm) {
        this.setNote(PASSING_EONS_NOTE);
        continue;
      }
      this.dial.cancelPending();
      if (this.note !== null) this.setNote(null);
      runDetent(this.actions, detent);
    }
  }

  private planePoint(point: Vector3): PlanePoint {
    const local = this.diorama.stagePoint(point, this.scratch);
    return { x: local.x, z: local.z };
  }

  private updateTwoHand(): void {
    const pinching = [...this.states.values()].filter((state) => state.selecting && !state.dial && state.point);
    if (!this.twoHand) {
      if (pinching.length < 2) return;
      const [a, b] = pinching as [InputState, InputState];
      const a0 = this.planePoint(a.point as Vector3);
      const b0 = this.planePoint(b.point as Vector3);
      const rect = this.diorama.rect;
      if (!withinTableReach(rect, a0) || !withinTableReach(rect, b0)) return;
      a.consumed = true;
      b.consumed = true;
      this.twoHand = { a, b, start: this.diorama.transform, a0, b0 };
      return;
    }
    const { a, b, start, a0, b0 } = this.twoHand;
    if (!a.selecting || !b.selecting || !a.point || !b.point) {
      this.twoHand = null;
      return;
    }
    this.diorama.setTransform(twoHandTransform(start, a0, b0, this.planePoint(a.point), this.planePoint(b.point), this.diorama.rect));
  }

  private updateMenu(now: number): void {
    let left: InputState | null = null;
    let right: InputState | null = null;
    for (const state of this.states.values()) {
      if (state.source.handedness === "left") left = state;
      else if (state.source.handedness === "right") right = state;
    }
    if (left?.joints) {
      const normal = palmNormal({ wrist: left.joints.wrist, indexMetacarpal: left.joints.indexMeta, pinkyMetacarpal: left.joints.pinkyMeta }, "left");
      if (this.palm.update(normal, now) && normal) this.menu.show(left.joints.wrist, normal, this.head);
      else this.menu.hide();
    } else if (left && this.controllerMenu && left.point) {
      this.menu.show(left.point, { x: 0, y: 1, z: 0 }, this.head);
    } else {
      this.palm.reset();
      this.menu.hide();
    }
    const tip = right?.joints ? right.joints.indexTip : null;
    const action = this.menu.touch(tip, now);
    if (action) this.callbacks.onMenu(action);
    this.menu.update(now);
  }

  private updateFingertips(): void {
    for (const state of this.states.values()) {
      if (!state.joints || state.selecting || state.dial) {
        state.tap.reset();
        continue;
      }
      if (this.menu.group.visible && state.source.handedness === "right") continue;
      const tip = state.joints.indexTip;
      if (this.dial.near(tip)) continue;
      if (state.tap.update(this.diorama.fingertipDistance(tip))) pickBelowPoint(this.diorama, this.source, this.actions, tip);
    }
  }

  dispose(): void {
    this.states.clear();
    this.twoHand = null;
  }
}

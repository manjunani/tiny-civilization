import {
  BufferAttribute,
  BufferGeometry,
  LineBasicMaterial,
  LineLoop,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  RingGeometry,
  Vector3,
  type Scene,
} from "three";
import { fitLayoutToSurface } from "../layout";
import {
  choosePlane,
  facingYaw,
  manualPosition,
  placementRung,
  polygonExtent,
  snapYawToPlane,
  yawOfForward,
  type PlacementCapabilities,
  type PlacementRung,
  type PlaneCandidate,
} from "../placementPlan";
import type { TabletopDiorama } from "../scene/diorama";

const ROOM_CAPTURE_AFTER_MS = 3000;
const OUTLINE_COLOR = 0x60a5fa;
const RETICLE_COLOR = 0xf4f4f5;
const MAX_OUTLINE_POINTS = 64;

interface ChosenPlane {
  plane: XRPlane;
  center: Vector3;
  planeYaw: number;
  width: number;
  depth: number;
}

interface Grab {
  source: XRInputSource;
  distance: number;
}

export interface PlacementPose {
  position: Vector3;
  yaw: number;
  scale: number;
}

const UP = new Vector3(0, 1, 0);

export class TablePlacement {
  rung: PlacementRung = "manual";
  confirmed = false;
  private readonly capabilities: PlacementCapabilities;
  private readonly anchorsEnabled: boolean;
  private readonly startedAt = performance.now();
  private readonly outline: LineLoop<BufferGeometry, LineBasicMaterial>;
  private readonly outlinePositions = new Float32Array(MAX_OUTLINE_POINTS * 3);
  private readonly reticle: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly hitSources = new Map<XRInputSource, XRHitTestSource | "pending">();
  private chosen: ChosenPlane | null = null;
  private hitPosition: Vector3 | null = null;
  private hitSeen = false;
  private roomCaptureAsked = false;
  private anchor: XRAnchor | null = null;
  private grab: Grab | null = null;
  private preview: PlacementPose | null = null;
  private manualPose: PlacementPose | null = null;
  private readonly head = new Vector3();
  private readonly headForward = new Vector3();
  private readonly matrix = new Matrix4();
  private readonly scratch = new Vector3();
  private readonly quaternion = new Quaternion();
  private disposed = false;

  constructor(
    private readonly session: XRSession,
    private readonly space: XRReferenceSpace,
    private readonly scene: Scene,
    private readonly diorama: TabletopDiorama,
  ) {
    const features = session.enabledFeatures ?? [];
    this.capabilities = { planes: features.includes("plane-detection"), hitTest: features.includes("hit-test") && typeof session.requestHitTestSource === "function" };
    this.anchorsEnabled = features.includes("anchors");
    const outlineGeometry = new BufferGeometry();
    outlineGeometry.setAttribute("position", new BufferAttribute(this.outlinePositions, 3));
    outlineGeometry.setDrawRange(0, 0);
    this.outline = new LineLoop(outlineGeometry, new LineBasicMaterial({ color: OUTLINE_COLOR }));
    this.outline.frustumCulled = false;
    this.outline.visible = false;
    const reticleGeometry = new RingGeometry(0.03, 0.04, 32);
    reticleGeometry.rotateX(-Math.PI / 2);
    this.reticle = new Mesh(reticleGeometry, new MeshBasicMaterial({ color: RETICLE_COLOR, transparent: true, opacity: 0.9, depthTest: false }));
    this.reticle.visible = false;
    this.reticle.renderOrder = 10;
    scene.add(this.outline, this.reticle);
    session.addEventListener("inputsourceschange", this.onInputSourcesChange);
  }

  get pose(): PlacementPose | null {
    return this.preview;
  }

  frame(frame: XRFrame, viewer: XRViewerPose | undefined): void {
    if (this.disposed) return;
    if (viewer) {
      const p = viewer.transform.position;
      const o = viewer.transform.orientation;
      this.head.set(p.x, p.y, p.z);
      this.quaternion.set(o.x, o.y, o.z, o.w);
      this.headForward.set(0, 0, -1).applyQuaternion(this.quaternion);
    }
    if (this.confirmed) {
      this.diorama.root.visible = true;
      this.followAnchor(frame);
      return;
    }
    const elapsedMs = performance.now() - this.startedAt;
    this.chosen = this.capabilities.planes ? this.findPlane(frame) : null;
    this.updateHits(frame);
    this.rung = placementRung(this.capabilities, { elapsedMs, planeFound: this.chosen !== null, hitSeen: this.hitSeen });
    if (this.capabilities.planes && this.chosen === null && elapsedMs > ROOM_CAPTURE_AFTER_MS) this.askForRoomCapture();
    this.preview = this.previewPose(frame);
    this.outline.visible = this.rung === "planes" && this.chosen !== null;
    this.reticle.visible = this.rung === "hitTest" && this.hitPosition !== null;
    if (this.preview) this.apply(this.preview);
    this.diorama.root.visible = this.preview !== null;
  }

  private previewPose(frame: XRFrame): PlacementPose | null {
    const layout = this.diorama.layout;
    if (this.rung === "planes" && this.chosen) {
      const facing = facingYaw(this.chosen.center, this.head);
      const snapped = snapYawToPlane(this.chosen.planeYaw, facing);
      const width = snapped.swapped ? this.chosen.depth : this.chosen.width;
      const depth = snapped.swapped ? this.chosen.width : this.chosen.depth;
      const fitted = fitLayoutToSurface(layout, width, depth);
      return { position: this.chosen.center.clone(), yaw: snapped.yaw, scale: fitted.width / layout.width };
    }
    if (this.rung === "hitTest") {
      if (!this.hitPosition) return null;
      return { position: this.hitPosition.clone(), yaw: facingYaw(this.hitPosition, this.head), scale: 1 };
    }
    if (this.grab) {
      const pose = frame.getPose(this.grab.source.targetRaySpace, this.space);
      if (pose) {
        const ray = this.rayOf(pose);
        const position = ray.origin.addScaledVector(ray.direction, this.grab.distance);
        this.manualPose = { position, yaw: facingYaw(position, this.head), scale: 1 };
      }
    }
    if (!this.manualPose) {
      const base = manualPosition(this.head, yawOfForward(this.headForward));
      const position = new Vector3(base.x, base.y, base.z);
      this.manualPose = { position, yaw: facingYaw(position, this.head), scale: 1 };
    }
    return this.manualPose;
  }

  private findPlane(frame: XRFrame): ChosenPlane | null {
    const planes = frame.detectedPlanes;
    if (!planes || planes.size === 0) return null;
    const candidates: PlaneCandidate<ChosenPlane>[] = [];
    for (const plane of planes) {
      const pose = frame.getPose(plane.planeSpace, this.space);
      if (!pose) continue;
      const extent = polygonExtent(plane.polygon.map((point) => ({ x: point.x, z: point.z })));
      this.matrix.fromArray(pose.transform.matrix);
      const center = new Vector3(extent.centerX, 0, extent.centerZ).applyMatrix4(this.matrix);
      const axis = new Vector3(0, 0, 1).transformDirection(this.matrix);
      const planeYaw = Math.atan2(axis.x, axis.z);
      candidates.push({
        ref: { plane, center, planeYaw, width: extent.width, depth: extent.depth },
        orientation: plane.orientation,
        label: plane.semanticLabel ?? null,
        height: center.y,
        width: extent.width,
        depth: extent.depth,
        area: extent.area,
        distance: Math.hypot(center.x - this.head.x, center.z - this.head.z),
      });
    }
    const best = choosePlane(candidates);
    if (!best) return null;
    this.drawOutline(best.ref.plane, frame);
    return best.ref;
  }

  private drawOutline(plane: XRPlane, frame: XRFrame): void {
    const pose = frame.getPose(plane.planeSpace, this.space);
    if (!pose) return;
    this.matrix.fromArray(pose.transform.matrix);
    const count = Math.min(MAX_OUTLINE_POINTS, plane.polygon.length);
    for (let index = 0; index < count; index += 1) {
      const point = plane.polygon[index] as DOMPointReadOnly;
      this.scratch.set(point.x, point.y + 0.002, point.z).applyMatrix4(this.matrix);
      this.outlinePositions.set([this.scratch.x, this.scratch.y, this.scratch.z], index * 3);
    }
    const attribute = this.outline.geometry.getAttribute("position") as BufferAttribute;
    attribute.needsUpdate = true;
    this.outline.geometry.setDrawRange(0, count);
  }

  private updateHits(frame: XRFrame): void {
    if (!this.capabilities.hitTest) return;
    this.ensureHitSources();
    this.hitPosition = null;
    for (const source of this.hitSources.values()) {
      if (source === "pending") continue;
      const result = frame.getHitTestResults(source)[0];
      const pose = result?.getPose(this.space);
      if (!pose) continue;
      const p = pose.transform.position;
      this.hitPosition = new Vector3(p.x, p.y, p.z);
      this.reticle.position.copy(this.hitPosition);
      this.hitSeen = true;
      break;
    }
  }

  private ensureHitSources(): void {
    for (const input of this.session.inputSources) {
      if (input.targetRayMode !== "tracked-pointer" || this.hitSources.has(input)) continue;
      const request = this.session.requestHitTestSource?.({ space: input.targetRaySpace });
      if (!request) continue;
      this.hitSources.set(input, "pending");
      request
        .then((source) => {
          if (this.disposed || this.confirmed || !this.hitSources.has(input)) source.cancel();
          else this.hitSources.set(input, source);
        })
        .catch(() => this.hitSources.delete(input));
    }
  }

  private readonly onInputSourcesChange = (event: XRInputSourcesChangeEvent): void => {
    for (const removed of event.removed) {
      const source = this.hitSources.get(removed);
      if (source && source !== "pending") source.cancel();
      this.hitSources.delete(removed);
    }
  };

  private askForRoomCapture(): void {
    if (this.roomCaptureAsked || typeof this.session.initiateRoomCapture !== "function") return;
    this.roomCaptureAsked = true;
    this.session.initiateRoomCapture().catch(() => undefined);
  }

  private rayOf(pose: XRPose): { origin: Vector3; direction: Vector3 } {
    const p = pose.transform.position;
    const o = pose.transform.orientation;
    const origin = new Vector3(p.x, p.y, p.z);
    const direction = new Vector3(0, 0, -1).applyQuaternion(this.quaternion.set(o.x, o.y, o.z, o.w));
    return { origin, direction };
  }

  selectStart(event: XRInputSourceEvent): void {
    if (this.confirmed || this.rung !== "manual") return;
    const pose = event.frame.getPose(event.inputSource.targetRaySpace, this.space);
    if (!pose || !this.preview) return;
    const origin = pose.transform.position;
    const distance = Math.hypot(this.preview.position.x - origin.x, this.preview.position.y - origin.y, this.preview.position.z - origin.z);
    this.grab = { source: event.inputSource, distance };
  }

  selectEnd(event: XRInputSourceEvent): void {
    if (this.grab?.source === event.inputSource) this.grab = null;
  }

  select(event: XRInputSourceEvent): boolean {
    if (this.confirmed || !this.preview) return false;
    this.confirm(this.preview, event.frame);
    return true;
  }

  private confirm(pose: PlacementPose, frame: XRFrame): void {
    this.confirmed = true;
    this.grab = null;
    this.outline.visible = false;
    this.reticle.visible = false;
    this.apply(pose);
    for (const source of this.hitSources.values()) if (source !== "pending") source.cancel();
    this.hitSources.clear();
    if (!this.anchorsEnabled || typeof frame.createAnchor !== "function") return;
    const rotation = new Quaternion().setFromAxisAngle(UP, pose.yaw);
    const transform = new XRRigidTransform(
      { x: pose.position.x, y: pose.position.y, z: pose.position.z },
      { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w },
    );
    frame
      .createAnchor(transform, this.space)
      .then((anchor) => {
        if (this.disposed) anchor.delete();
        else this.anchor = anchor;
      })
      .catch(() => undefined);
  }

  private followAnchor(frame: XRFrame): void {
    if (!this.anchor || !frame.trackedAnchors?.has(this.anchor)) return;
    const pose = frame.getPose(this.anchor.anchorSpace, this.space);
    if (!pose) return;
    const p = pose.transform.position;
    const o = pose.transform.orientation;
    this.diorama.root.position.set(p.x, p.y, p.z);
    this.diorama.root.quaternion.set(o.x, o.y, o.z, o.w);
  }

  private apply(pose: PlacementPose): void {
    const root = this.diorama.root;
    root.position.copy(pose.position);
    root.quaternion.setFromAxisAngle(UP, pose.yaw);
    root.scale.setScalar(pose.scale);
  }

  recenter(): void {
    if (this.anchor) this.anchor.delete();
    this.anchor = null;
    this.confirmed = false;
    this.manualPose = null;
    this.preview = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.session.removeEventListener("inputsourceschange", this.onInputSourcesChange);
    for (const source of this.hitSources.values()) if (source !== "pending") source.cancel();
    this.hitSources.clear();
    this.anchor?.delete();
    this.anchor = null;
    this.scene.remove(this.outline, this.reticle);
    this.outline.geometry.dispose();
    this.outline.material.dispose();
    this.reticle.geometry.dispose();
    this.reticle.material.dispose();
  }
}

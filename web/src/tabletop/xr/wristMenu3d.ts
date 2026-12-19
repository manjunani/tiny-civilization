import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3 } from "three";
import type { Vec3Like } from "../layout";
import { MenuPress, wristMenuLayout, wristMenuSize, type WristMenuAction, type WristMenuItem } from "../wristMenu";

const PX_PER_M = 3200;
const MENU_OFFSET_M = 0.07;
const FLASH_MS = 350;

export class WristMenu3D {
  readonly group = new Group();
  readonly items: WristMenuItem[] = wristMenuLayout();
  private readonly size = wristMenuSize(this.items);
  private readonly canvas: HTMLCanvasElement;
  private readonly texture: CanvasTexture;
  private readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly press = new MenuPress();
  private readonly local = new Vector3();
  private readonly target = new Vector3();
  private pressed: { action: WristMenuAction; at: number } | null = null;
  private labels: Partial<Record<WristMenuAction, string>> = {};
  private drawnKey = "";

  constructor() {
    this.group.name = "wrist-menu";
    this.group.visible = false;
    this.canvas = document.createElement("canvas");
    this.canvas.width = Math.round((this.size.width + 0.02) * PX_PER_M);
    this.canvas.height = Math.round((this.size.height + 0.02) * PX_PER_M);
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.mesh = new Mesh(new PlaneGeometry(this.size.width + 0.02, this.size.height + 0.02), new MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false }));
    this.mesh.renderOrder = 6;
    this.group.add(this.mesh);
  }

  setLabels(labels: Partial<Record<WristMenuAction, string>>): void {
    this.labels = labels;
  }

  show(wrist: Vec3Like, palmNormal: Vec3Like, head: Vec3Like): void {
    this.group.visible = true;
    this.group.position.set(wrist.x + palmNormal.x * MENU_OFFSET_M, wrist.y + palmNormal.y * MENU_OFFSET_M, wrist.z + palmNormal.z * MENU_OFFSET_M);
    this.target.set(head.x, head.y, head.z);
    this.group.lookAt(this.target);
  }

  hide(): void {
    this.group.visible = false;
    this.press.reset();
  }

  touch(fingertip: Vec3Like | null, now: number): WristMenuAction | null {
    if (!this.group.visible || !fingertip) {
      this.press.update(this.items, null);
      return null;
    }
    this.local.set(fingertip.x, fingertip.y, fingertip.z);
    this.group.worldToLocal(this.local);
    const hit = this.press.update(this.items, this.local);
    if (!hit) return null;
    this.pressed = { action: hit.action, at: now };
    return hit.action;
  }

  hitRay(origin: Vec3Like, direction: Vec3Like, now: number): WristMenuAction | null {
    if (!this.group.visible) return null;
    const o = this.group.worldToLocal(this.local.set(origin.x, origin.y, origin.z)).clone();
    const tip = this.group.worldToLocal(this.target.set(origin.x + direction.x, origin.y + direction.y, origin.z + direction.z));
    const dz = tip.z - o.z;
    if (Math.abs(dz) < 1e-6) return null;
    const t = -o.z / dz;
    if (t <= 0) return null;
    const x = o.x + (tip.x - o.x) * t;
    const y = o.y + (tip.y - o.y) * t;
    const hit = this.items.find((item) => Math.abs(x - item.x) <= item.width / 2 && Math.abs(y - item.y) <= item.height / 2) ?? null;
    if (!hit) return null;
    this.pressed = { action: hit.action, at: now };
    return hit.action;
  }

  update(now: number): void {
    if (!this.group.visible) return;
    const flash = this.pressed && now - this.pressed.at < FLASH_MS ? this.pressed.action : null;
    const key = `${flash ?? ""}|${this.items.map((item) => this.labels[item.action] ?? item.label).join("|")}`;
    if (key === this.drawnKey) return;
    this.drawnKey = key;
    this.draw(flash);
  }

  private draw(active: WristMenuAction | null): void {
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    const width = this.canvas.width;
    const height = this.canvas.height;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "rgba(17, 19, 24, 0.88)";
    ctx.beginPath();
    ctx.roundRect(0, 0, width, height, 40);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const item of this.items) {
      const cx = width / 2 + item.x * PX_PER_M;
      const cy = height / 2 - item.y * PX_PER_M;
      const w = item.width * PX_PER_M;
      const h = item.height * PX_PER_M;
      ctx.fillStyle = item.action === active ? "#2563eb" : item.action === "exit" ? "rgba(239, 68, 68, 0.28)" : "rgba(255, 255, 255, 0.1)";
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 22);
      ctx.fill();
      ctx.fillStyle = "#f4f4f5";
      ctx.font = '600 36px "Geist Variable", "Geist", system-ui, sans-serif';
      ctx.fillText(this.labels[item.action] ?? item.label, cx, cy + 1, w - 16);
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.group.removeFromParent();
  }
}

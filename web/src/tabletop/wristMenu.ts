import type { Vec3Like } from "./layout";

export type Handedness = "left" | "right";

export interface PalmJoints {
  wrist: Vec3Like;
  indexMetacarpal: Vec3Like;
  pinkyMetacarpal: Vec3Like;
}

export const PALM_UP_ENTER = 0.72;
export const PALM_UP_EXIT = 0.45;
export const PALM_UP_DWELL_MS = 300;
export const PALM_DOWN_GRACE_MS = 200;

function sub(a: Vec3Like, b: Vec3Like): Vec3Like {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross(a: Vec3Like, b: Vec3Like): Vec3Like {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

export function palmNormal(joints: PalmJoints, handedness: Handedness): Vec3Like | null {
  const index = sub(joints.indexMetacarpal, joints.wrist);
  const pinky = sub(joints.pinkyMetacarpal, joints.wrist);
  const raw = handedness === "left" ? cross(pinky, index) : cross(index, pinky);
  const length = Math.hypot(raw.x, raw.y, raw.z);
  if (!(length > 1e-9)) return null;
  return { x: raw.x / length, y: raw.y / length, z: raw.z / length };
}

export class PalmUpDetector {
  private open = false;
  private upSince: number | null = null;
  private downSince: number | null = null;

  get isOpen(): boolean {
    return this.open;
  }

  update(normal: Vec3Like | null, now: number): boolean {
    const up = normal ? normal.y : Number.NEGATIVE_INFINITY;
    if (!this.open) {
      if (up >= PALM_UP_ENTER) {
        this.upSince ??= now;
        if (now - this.upSince >= PALM_UP_DWELL_MS) {
          this.open = true;
          this.downSince = null;
        }
      } else {
        this.upSince = null;
      }
      return this.open;
    }
    if (up < PALM_UP_EXIT) {
      this.downSince ??= now;
      if (now - this.downSince >= PALM_DOWN_GRACE_MS) {
        this.open = false;
        this.upSince = null;
      }
    } else {
      this.downSince = null;
    }
    return this.open;
  }

  reset(): void {
    this.open = false;
    this.upSince = null;
    this.downSince = null;
  }
}

export type WristMenuAction = "exit" | "recenter" | "panels" | "tier" | "lift" | "tilt";

export interface WristMenuItem {
  action: WristMenuAction;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export const WRIST_MENU_ITEM_W = 0.05;
export const WRIST_MENU_ITEM_H = 0.03;
export const WRIST_MENU_GAP = 0.006;
export const WRIST_MENU_PRESS_DEPTH = 0.015;
export const WRIST_MENU_RELEASE_DEPTH = 0.03;

export const WRIST_MENU_ACTIONS: readonly { action: WristMenuAction; label: string }[] = [
  { action: "exit", label: "Exit" },
  { action: "recenter", label: "Recenter" },
  { action: "panels", label: "Panels" },
  { action: "tier", label: "Scale" },
  { action: "lift", label: "Raise" },
  { action: "tilt", label: "Tilt" },
];

export function wristMenuLayout(columns = 3): WristMenuItem[] {
  const rows = Math.ceil(WRIST_MENU_ACTIONS.length / columns);
  const totalW = columns * WRIST_MENU_ITEM_W + (columns - 1) * WRIST_MENU_GAP;
  const totalH = rows * WRIST_MENU_ITEM_H + (rows - 1) * WRIST_MENU_GAP;
  return WRIST_MENU_ACTIONS.map((entry, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return {
      action: entry.action,
      label: entry.label,
      x: -totalW / 2 + column * (WRIST_MENU_ITEM_W + WRIST_MENU_GAP) + WRIST_MENU_ITEM_W / 2,
      y: totalH / 2 - row * (WRIST_MENU_ITEM_H + WRIST_MENU_GAP) - WRIST_MENU_ITEM_H / 2,
      width: WRIST_MENU_ITEM_W,
      height: WRIST_MENU_ITEM_H,
    };
  });
}

export function wristMenuSize(items: readonly WristMenuItem[]): { width: number; height: number } {
  let width = 0;
  let height = 0;
  for (const item of items) {
    width = Math.max(width, Math.abs(item.x) + item.width / 2);
    height = Math.max(height, Math.abs(item.y) + item.height / 2);
  }
  return { width: width * 2, height: height * 2 };
}

export function menuItemAt(items: readonly WristMenuItem[], local: Vec3Like, depth = WRIST_MENU_PRESS_DEPTH): WristMenuItem | null {
  if (!(Math.abs(local.z) <= depth)) return null;
  for (const item of items) {
    if (Math.abs(local.x - item.x) <= item.width / 2 && Math.abs(local.y - item.y) <= item.height / 2) return item;
  }
  return null;
}

export class MenuPress {
  private armed = true;

  update(items: readonly WristMenuItem[], local: Vec3Like | null): WristMenuItem | null {
    if (!local) {
      this.armed = true;
      return null;
    }
    if (Math.abs(local.z) >= WRIST_MENU_RELEASE_DEPTH) {
      this.armed = true;
      return null;
    }
    if (!this.armed) return null;
    const hit = menuItemAt(items, local);
    if (!hit) return null;
    this.armed = false;
    return hit;
  }

  reset(): void {
    this.armed = true;
  }
}

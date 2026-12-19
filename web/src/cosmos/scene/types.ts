import type { Container } from "pixi.js";
import type { Camera } from "../../store";
import type { Frame, TerrainView } from "../../sim/types";
import type { CosmosState } from "../store";

export interface SceneInput {
  cosmos: CosmosState;
  camera: Camera;
  terrain: TerrainView | null;
  frame: Frame | null;
  playing: boolean;
  reducedMotion: boolean;
}

export interface CosmosScene {
  readonly root: Container;
  readonly interactive: boolean;
  update(input: SceneInput, now: number, dtMs: number): boolean;
  resize(width: number, height: number): void;
  pointerMove?(x: number, y: number): void;
  pointerLeave?(): void;
  pan?(dx: number, dy: number): void;
  zoomAt?(x: number, y: number, factor: number): void;
  resetView?(): void;
  destroy(): void;
}

export interface ViewTransform {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_VIEW_ZOOM = 0.5;
export const MAX_VIEW_ZOOM = 12;

export function zoomedAt(view: ViewTransform, x: number, y: number, factor: number): ViewTransform {
  const zoom = Math.max(MIN_VIEW_ZOOM, Math.min(MAX_VIEW_ZOOM, view.zoom * factor));
  const applied = zoom / view.zoom;
  return { zoom, x: x - (x - view.x) * applied, y: y - (y - view.y) * applied };
}

export function hueToRgb(hue: number, saturation = 0.7, lightness = 0.6): number {
  const h = (((hue % 360) + 360) % 360) / 60;
  const c = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const m = lightness - c / 2;
  const [r, g, b] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  const channel = (value: number) => Math.round((value + m) * 255);
  return (channel(r) << 16) | (channel(g) << 8) | channel(b);
}

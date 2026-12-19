import { Container, Graphics, Text, TextStyle } from "pixi.js";
import type { Settlement } from "../sim/types";
import { wrappedWorldToScreen, type CameraLike, type ScreenRect } from "./geo";
import { TARGET_COLOR, TILE_PX } from "./palette";

const MIN_RADIUS_PX = 7;
const MAX_RADIUS_PX = 22;
const MARKER_FILL = 0x111318;
const MARKER_STROKE = 0xf4f4f5;

const COUNT_STYLE = new TextStyle({
  fontFamily: ["Geist Variable", "Geist", "system-ui", "sans-serif"],
  fontSize: 11,
  fontWeight: "700",
  fill: "#F4F4F5",
});

const SMALL_COUNT_STYLE = new TextStyle({
  fontFamily: ["Geist Variable", "Geist", "system-ui", "sans-serif"],
  fontSize: 9,
  fontWeight: "700",
  fill: "#F4F4F5",
});

export function markerRadiusPx(population: number): number {
  const people = Number.isFinite(population) ? Math.max(0, population) : 0;
  return Math.min(MAX_RADIUS_PX, Math.max(MIN_RADIUS_PX, 4 + 2.2 * Math.sqrt(people)));
}

export function compactCount(population: number): string {
  const people = Math.max(0, Math.round(population));
  if (people < 1000) return String(people);
  if (people < 10_000) return `${(people / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `${Math.round(people / 1000)}k`;
}

interface Placed {
  id: number;
  x: number;
  y: number;
  radius: number;
}

export class SettlementMarkers {
  readonly screen = new Container();
  private readonly discs = new Graphics();
  private readonly counts = new Container();
  private readonly texts = new Map<number, Text>();
  private placed: Placed[] = [];

  constructor() {
    this.screen.addChild(this.discs, this.counts);
    this.screen.visible = false;
  }

  layout(
    camera: CameraLike,
    view: ScreenRect,
    settlements: readonly Settlement[],
    visible: boolean,
    selected: number | null,
    scaledWrapWidth: number,
  ): void {
    this.screen.visible = visible;
    this.discs.clear();
    this.placed = [];
    if (!visible) return;
    const alive = new Set<number>();
    const ordered = settlements.slice().sort((a, b) => a.population - b.population);
    for (const settlement of ordered) {
      alive.add(settlement.id);
      const point = wrappedWorldToScreen(camera, (settlement.x + 0.5) * TILE_PX, (settlement.y + 0.5) * TILE_PX, scaledWrapWidth, view.right - view.left);
      const radius = markerRadiusPx(settlement.population);
      let text = this.texts.get(settlement.id);
      if (!text) {
        text = new Text({ text: "", style: COUNT_STYLE, resolution: 2 });
        text.anchor.set(0.5);
        this.texts.set(settlement.id, text);
        this.counts.addChild(text);
      }
      const onScreen = point.x >= view.left - radius && point.x <= view.right + radius && point.y >= view.top - radius && point.y <= view.bottom + radius;
      text.visible = onScreen;
      if (!onScreen) continue;
      const isSelected = settlement.id === selected;
      this.discs
        .circle(point.x, point.y, radius)
        .fill({ color: MARKER_FILL, alpha: 0.84 })
        .stroke({ width: isSelected ? 2.5 : 1.5, color: isSelected ? TARGET_COLOR : MARKER_STROKE, alpha: 0.92 });
      const label = compactCount(settlement.population);
      if (text.text !== label) text.text = label;
      const style = radius < 10 ? SMALL_COUNT_STYLE : COUNT_STYLE;
      if (text.style !== style) text.style = style;
      text.position.set(Math.round(point.x), Math.round(point.y));
      this.placed.push({ id: settlement.id, x: point.x, y: point.y, radius });
    }
    for (const [id, text] of this.texts) {
      if (alive.has(id)) continue;
      text.destroy();
      this.texts.delete(id);
    }
  }

  pick(screenX: number, screenY: number): number | null {
    if (!this.screen.visible) return null;
    for (let index = this.placed.length - 1; index >= 0; index -= 1) {
      const entry = this.placed[index] as Placed;
      if (Math.hypot(entry.x - screenX, entry.y - screenY) <= entry.radius + 3) return entry.id;
    }
    return null;
  }

  clear(): void {
    this.discs.clear();
    this.placed = [];
    for (const text of this.texts.values()) text.destroy();
    this.texts.clear();
  }

  destroy(): void {
    this.clear();
    this.screen.destroy({ children: true });
  }
}

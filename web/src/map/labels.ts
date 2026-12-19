import { Container, Text, TextStyle } from "pixi.js";
import type { GeoLabel, Settlement } from "../sim/types";
import { settlementLabelsVisible, visibleGeoLabels, wrappedWorldToScreen, zoomTier, type CameraLike, type ScreenRect } from "./geo";
import { placeLabels, type LabelCandidate } from "./labelPlacement";
import { TILE_PX } from "./palette";

const FONT = ["Geist Variable", "Geist", "system-ui", "sans-serif"];

const OCEAN_STYLE = new TextStyle({
  fontFamily: FONT,
  fontSize: 13,
  fontStyle: "italic",
  fontWeight: "500",
  letterSpacing: 4,
  fill: "#9EC3DD",
});

const REGION_STYLE = new TextStyle({
  fontFamily: FONT,
  fontSize: 12,
  fontWeight: "600",
  letterSpacing: 2.5,
  fill: "#F4F4F5",
  stroke: { color: "#0b0d12", width: 3, join: "round" },
});

const FEATURE_STYLE = new TextStyle({
  fontFamily: FONT,
  fontSize: 11,
  fontStyle: "italic",
  fill: "#E4E4E7",
  stroke: { color: "#0b0d12", width: 3, join: "round" },
});

const SETTLEMENT_STYLE = new TextStyle({
  fontFamily: FONT,
  fontSize: 12,
  fontWeight: "700",
  fill: "#FFFFFF",
  stroke: { color: "#0b0d12", width: 3.5, join: "round" },
});

function styleForLabel(label: GeoLabel): TextStyle {
  if (label.kind === "Ocean" || label.kind === "Sea") return OCEAN_STYLE;
  if (label.kind === "Region" || label.kind === "Desert" || label.kind === "Mountains") return REGION_STYLE;
  return FEATURE_STYLE;
}

const SETTLEMENT_PRIORITY = 10_000;

function geoPriority(label: GeoLabel): number {
  const base = label.kind === "Ocean" ? 5000 : label.kind === "Region" ? 4000 : label.kind === "Sea" || label.kind === "Desert" || label.kind === "Mountains" ? 3000 : 1000;
  return base + label.radius;
}

function displayName(label: GeoLabel): string {
  return label.kind === "Ocean" || label.kind === "Region" ? label.name.toUpperCase() : label.name;
}

export class LabelLayer {
  readonly screen = new Container();
  private readonly geoLayer = new Container();
  private readonly settlementLayer = new Container();
  private readonly geoTexts = new Map<GeoLabel, Text>();
  private readonly settlementTexts = new Map<number, Text>();
  private labels: readonly GeoLabel[] = [];

  constructor() {
    this.screen.addChild(this.geoLayer, this.settlementLayer);
  }

  setGeoLabels(labels: readonly GeoLabel[]): void {
    for (const text of this.geoTexts.values()) text.destroy();
    this.geoTexts.clear();
    this.labels = labels;
  }

  setSettlements(settlements: readonly Settlement[]): void {
    const alive = new Set<number>();
    for (const settlement of settlements) {
      alive.add(settlement.id);
      const text = `${settlement.name} · ${settlement.population}`;
      const existing = this.settlementTexts.get(settlement.id);
      if (!existing) {
        const label = new Text({ text, style: SETTLEMENT_STYLE, resolution: 2 });
        label.anchor.set(0.5, 1);
        this.settlementTexts.set(settlement.id, label);
        this.settlementLayer.addChild(label);
      } else if (existing.text !== text) {
        existing.text = text;
      }
    }
    for (const [id, label] of this.settlementTexts) {
      if (alive.has(id)) continue;
      label.destroy();
      this.settlementTexts.delete(id);
    }
  }

  layout(camera: CameraLike, view: ScreenRect, settlements: readonly Settlement[], scaledWrapWidth = 0, reserved: readonly ScreenRect[] = []): void {
    const tier = zoomTier(TILE_PX * camera.zoom);
    const viewWidth = view.right - view.left;
    const visible = new Set(visibleGeoLabels(this.labels, camera, TILE_PX, view, scaledWrapWidth));
    for (const [label, text] of this.geoTexts) {
      if (visible.has(label)) continue;
      text.destroy();
      this.geoTexts.delete(label);
    }
    const candidates: LabelCandidate<Text>[] = [];
    for (const label of visible) {
      let text = this.geoTexts.get(label);
      if (!text) {
        text = new Text({ text: displayName(label), style: styleForLabel(label), resolution: 2 });
        text.anchor.set(0.5);
        this.geoTexts.set(label, text);
        this.geoLayer.addChild(text);
      }
      const point = wrappedWorldToScreen(camera, (label.x + 0.5) * TILE_PX, (label.y + 0.5) * TILE_PX, scaledWrapWidth, viewWidth);
      candidates.push({
        key: text,
        x: point.x,
        y: point.y,
        width: text.width,
        height: text.height,
        anchorY: 0.5,
        priority: geoPriority(label),
        slide: label.kind === "Ocean" || label.kind === "Region",
      });
    }
    const showSettlements = settlementLabelsVisible(tier);
    this.settlementLayer.visible = showSettlements;
    if (showSettlements) {
      for (const settlement of settlements) {
        const label = this.settlementTexts.get(settlement.id);
        if (!label) continue;
        const point = wrappedWorldToScreen(camera, (settlement.x + 0.5) * TILE_PX, settlement.y * TILE_PX - 5, scaledWrapWidth, viewWidth);
        candidates.push({
          key: label,
          x: point.x,
          y: point.y,
          width: label.width,
          height: label.height,
          anchorY: 1,
          priority: SETTLEMENT_PRIORITY + settlement.population,
          slide: false,
        });
      }
    }
    const placed = placeLabels(candidates, view, 3, reserved);
    const shown = new Set<Text>();
    for (const entry of placed) {
      shown.add(entry.key);
      entry.key.position.set(Math.round(entry.x), Math.round(entry.y));
    }
    for (const candidate of candidates) candidate.key.visible = shown.has(candidate.key);
  }

  pickSettlement(screenX: number, screenY: number): number | null {
    if (!this.settlementLayer.visible) return null;
    for (const [id, label] of this.settlementTexts) {
      if (!label.visible) continue;
      const bounds = label.getBounds();
      if (screenX >= bounds.x - 4 && screenX <= bounds.x + bounds.width + 4 && screenY >= bounds.y - 4 && screenY <= bounds.y + bounds.height + 4) {
        return id;
      }
    }
    return null;
  }

  clear(): void {
    this.setGeoLabels([]);
    for (const label of this.settlementTexts.values()) label.destroy();
    this.settlementTexts.clear();
  }

  destroy(): void {
    this.clear();
  }
}

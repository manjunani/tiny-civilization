import { Container, Text, TextStyle } from "pixi.js";
import type { GeoLabel, Settlement } from "../sim/types";
import { settlementLabelsVisible, visibleGeoLabels, wrappedWorldToScreen, zoomTier, type CameraLike, type ScreenRect, type ZoomTier } from "./geo";
import { settlementLabelText } from "../lore/exonyms";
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
  align: "center",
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

interface PlacedLabel {
  text: Text;
  worldX: number;
  worldY: number;
  offsetX: number;
  offsetY: number;
}

interface PlacementMemo {
  tier: ZoomTier;
  x: number;
  y: number;
  zoom: number;
  settlementsKey: string;
  reserved: readonly ScreenRect[];
  viewWidth: number;
  viewHeight: number;
  placed: PlacedLabel[];
}

function settlementsKeyOf(settlements: readonly Settlement[], hovered: number | null): string {
  let key = hovered === null ? "" : `h${hovered}`;
  for (const settlement of settlements) key += `|${settlement.id}:${settlement.x}:${settlement.y}:${settlement.population}`;
  return key;
}

export class LabelLayer {
  readonly screen = new Container();
  private readonly geoLayer = new Container();
  private readonly settlementLayer = new Container();
  private readonly geoTexts = new Map<GeoLabel, Text>();
  private readonly settlementTexts = new Map<number, Text>();
  private labels: readonly GeoLabel[] = [];
  private settlements: readonly Settlement[] = [];
  private hovered: number | null = null;
  private memo: PlacementMemo | null = null;

  constructor() {
    this.screen.addChild(this.geoLayer, this.settlementLayer);
  }

  setGeoLabels(labels: readonly GeoLabel[]): void {
    for (const text of this.geoTexts.values()) text.destroy();
    this.geoTexts.clear();
    this.labels = labels;
    this.memo = null;
  }

  setHovered(id: number | null): void {
    if (id === this.hovered) return;
    this.hovered = id;
    this.memo = null;
    this.setSettlements(this.settlements);
  }

  setSettlements(settlements: readonly Settlement[]): void {
    if (settlements === this.settlements && this.memo !== null) return;
    this.settlements = settlements;
    const alive = new Set<number>();
    for (const settlement of settlements) {
      alive.add(settlement.id);
      const text = settlementLabelText(settlement, settlements, settlement.id === this.hovered);
      const existing = this.settlementTexts.get(settlement.id);
      if (!existing) {
        const label = new Text({ text, style: SETTLEMENT_STYLE, resolution: 2 });
        label.anchor.set(0.5, 1);
        this.settlementTexts.set(settlement.id, label);
        this.settlementLayer.addChild(label);
      } else if (existing.text !== text) {
        existing.text = text;
        this.memo = null;
      }
    }
    for (const [id, label] of this.settlementTexts) {
      if (alive.has(id)) continue;
      label.destroy();
      this.settlementTexts.delete(id);
      this.memo = null;
    }
  }

  layout(camera: CameraLike, view: ScreenRect, settlements: readonly Settlement[], scaledWrapWidth = 0, reserved: readonly ScreenRect[] = [], settled = true): void {
    const tier = zoomTier(TILE_PX * camera.zoom);
    const viewWidth = view.right - view.left;
    const viewHeight = view.bottom - view.top;
    const memo = this.memo;
    if (memo !== null && memo.tier === tier) {
      if (!settled) {
        this.follow(memo, camera, scaledWrapWidth, viewWidth);
        return;
      }
      const sameCamera = memo.x === camera.x && memo.y === camera.y && memo.zoom === camera.zoom && memo.viewWidth === viewWidth && memo.viewHeight === viewHeight;
      if (sameCamera && memo.reserved === reserved && memo.settlementsKey === settlementsKeyOf(settlements, this.hovered)) return;
    }
    this.place(camera, view, settlements, scaledWrapWidth, reserved, tier, viewWidth, viewHeight);
  }

  private follow(memo: PlacementMemo, camera: CameraLike, scaledWrapWidth: number, viewWidth: number): void {
    for (const entry of memo.placed) {
      const point = wrappedWorldToScreen(camera, entry.worldX, entry.worldY, scaledWrapWidth, viewWidth);
      entry.text.position.set(Math.round(point.x + entry.offsetX), Math.round(point.y + entry.offsetY));
    }
  }

  private place(camera: CameraLike, view: ScreenRect, settlements: readonly Settlement[], scaledWrapWidth: number, reserved: readonly ScreenRect[], tier: ZoomTier, viewWidth: number, viewHeight: number): void {
    const visible = new Set(visibleGeoLabels(this.labels, camera, TILE_PX, view, scaledWrapWidth));
    for (const [label, text] of this.geoTexts) {
      if (visible.has(label)) continue;
      text.visible = false;
    }
    const anchors = new Map<Text, { worldX: number; worldY: number; x: number; y: number }>();
    const candidates: LabelCandidate<Text>[] = [];
    for (const label of visible) {
      let text = this.geoTexts.get(label);
      if (!text) {
        text = new Text({ text: displayName(label), style: styleForLabel(label), resolution: 2 });
        text.anchor.set(0.5);
        this.geoTexts.set(label, text);
        this.geoLayer.addChild(text);
      }
      const worldX = (label.x + 0.5) * TILE_PX;
      const worldY = (label.y + 0.5) * TILE_PX;
      const point = wrappedWorldToScreen(camera, worldX, worldY, scaledWrapWidth, viewWidth);
      anchors.set(text, { worldX, worldY, x: point.x, y: point.y });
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
        const worldX = (settlement.x + 0.5) * TILE_PX;
        const worldY = settlement.y * TILE_PX - 5;
        const point = wrappedWorldToScreen(camera, worldX, worldY, scaledWrapWidth, viewWidth);
        anchors.set(label, { worldX, worldY, x: point.x, y: point.y });
        candidates.push({
          key: label,
          x: point.x,
          y: point.y,
          width: label.width,
          height: label.height,
          anchorY: 1,
          priority: SETTLEMENT_PRIORITY + settlement.population + (settlement.id === this.hovered ? SETTLEMENT_PRIORITY : 0),
          slide: false,
        });
      }
    }
    const placed = placeLabels(candidates, view, 3, reserved);
    const shown = new Set<Text>();
    const remembered: PlacedLabel[] = [];
    for (const entry of placed) {
      shown.add(entry.key);
      entry.key.position.set(Math.round(entry.x), Math.round(entry.y));
      const anchor = anchors.get(entry.key);
      if (anchor) remembered.push({ text: entry.key, worldX: anchor.worldX, worldY: anchor.worldY, offsetX: entry.x - anchor.x, offsetY: entry.y - anchor.y });
    }
    for (const candidate of candidates) candidate.key.visible = shown.has(candidate.key);
    this.memo = {
      tier,
      x: camera.x,
      y: camera.y,
      zoom: camera.zoom,
      settlementsKey: settlementsKeyOf(settlements, this.hovered),
      reserved,
      viewWidth,
      viewHeight,
      placed: remembered,
    };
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
    this.memo = null;
    this.setGeoLabels([]);
    this.settlements = [];
    this.hovered = null;
    for (const label of this.settlementTexts.values()) label.destroy();
    this.settlementTexts.clear();
  }

  destroy(): void {
    this.clear();
  }
}

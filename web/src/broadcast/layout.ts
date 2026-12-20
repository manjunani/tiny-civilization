import type { OverlayPreset } from "../director/directorStore";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface OverlayLayout {
  preset: OverlayPreset;
  view: Size;
  unit: number;
  safe: Rect | null;
  topBar: Rect | null;
  ladder: Rect | null;
  ticker: Rect | null;
  bug: Rect | null;
  minimap: Rect | null;
  lowerThird: Rect;
  bigCaption: Rect;
  exit: Rect | null;
  plates: boolean;
}

export const REEL_ASPECT = 9 / 16;
export const REEL_OUTPUT: Size = { width: 1080, height: 1920 };
export const SAFE_MARGIN = 0.03;
export const NORMAL_HUD_BOTTOM_CLEARANCE = 132;
const MINIMAP_WIDTH = 220;
const MINIMAP_HEIGHT = 120;
const EXIT_SIZE = 36;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function usable(view: Size): Size {
  return { width: Math.max(1, view.width), height: Math.max(1, view.height) };
}

export function safeFrame(view: Size, aspect: number = REEL_ASPECT, margin: number = SAFE_MARGIN): Rect {
  const size = usable(view);
  const marginPx = Math.round(Math.min(size.width, size.height) * margin);
  const availableWidth = Math.max(1, size.width - marginPx * 2);
  const availableHeight = Math.max(1, size.height - marginPx * 2);
  let height = availableHeight;
  let width = height * aspect;
  if (width > availableWidth) {
    width = availableWidth;
    height = width / aspect;
  }
  return { x: (size.width - width) / 2, y: (size.height - height) / 2, width, height };
}

export function wideUnit(view: Size): number {
  const size = usable(view);
  return clamp(Math.min(size.width, (size.height * 16) / 9) / 1280, 0.7, 2.5);
}

export function reelUnit(safe: Rect): number {
  return clamp(safe.width / 420, 0.6, 3);
}

function exitRect(view: Size, unit: number): Rect {
  const margin = Math.round(12 * unit);
  const size = Math.round(EXIT_SIZE * Math.min(unit, 1.4));
  return { x: view.width - margin - size, y: margin, width: size, height: size };
}

function captionRects(region: Rect, unit: number, bottomClearance: number): { lowerThird: Rect; bigCaption: Rect } {
  const pad = Math.round(16 * unit);
  const lowerHeight = Math.round(76 * unit);
  const lowerWidth = Math.min(region.width - pad * 2, Math.round(640 * unit));
  const lowerThird = { x: region.x + pad, y: region.y + region.height - bottomClearance - lowerHeight, width: lowerWidth, height: lowerHeight };
  const bigWidth = Math.min(region.width - pad * 2, Math.round(900 * unit));
  const bigHeight = Math.round(104 * unit);
  const bigCaption = { x: region.x + (region.width - bigWidth) / 2, y: region.y + region.height * 0.58, width: bigWidth, height: bigHeight };
  return { lowerThird, bigCaption };
}

export function reelRegions(safe: Rect): Pick<OverlayLayout, "unit" | "topBar" | "ladder" | "ticker" | "bug" | "lowerThird" | "bigCaption"> {
  const unit = reelUnit(safe);
  const pad = Math.round(16 * unit);
  const inner = safe.width - pad * 2;
  const topBar = { x: safe.x + pad, y: safe.y + pad, width: inner, height: Math.round(56 * unit) };
  const ladder = { x: safe.x + pad, y: topBar.y + topBar.height + Math.round(8 * unit), width: inner, height: Math.round(36 * unit) };
  const bugWidth = Math.round(132 * unit);
  const bug = { x: safe.x + safe.width - pad - bugWidth, y: ladder.y + ladder.height + Math.round(8 * unit), width: bugWidth, height: Math.round(28 * unit) };
  const tickerHeight = Math.round(44 * unit);
  const ticker = { x: safe.x + pad, y: safe.y + safe.height - pad - tickerHeight, width: inner, height: tickerHeight };
  const lowerHeight = Math.round(88 * unit);
  const lowerThird = { x: safe.x + pad, y: ticker.y - Math.round(12 * unit) - lowerHeight, width: inner, height: lowerHeight };
  const bigHeight = Math.round(120 * unit);
  const bigCaption = { x: safe.x + pad, y: safe.y + safe.height * 0.52, width: inner, height: bigHeight };
  return { unit, topBar, ladder, ticker, bug, lowerThird, bigCaption };
}

export function overlayLayout(preset: OverlayPreset, view: Size): OverlayLayout {
  const size = usable(view);
  const full: Rect = { x: 0, y: 0, width: size.width, height: size.height };
  if (preset === "9:16") {
    const safe = safeFrame(size);
    const regions = reelRegions(safe);
    return { preset, view: size, safe, minimap: null, exit: exitRect(size, wideUnit(size)), plates: true, ...regions };
  }
  const unit = wideUnit(size);
  const margin = Math.round(16 * unit);
  if (preset === "off") {
    return {
      preset,
      view: size,
      unit,
      safe: null,
      topBar: null,
      ladder: null,
      ticker: null,
      bug: null,
      minimap: null,
      exit: null,
      plates: false,
      ...captionRects(full, unit, NORMAL_HUD_BOTTOM_CLEARANCE),
    };
  }
  if (preset === "clean") {
    return {
      preset,
      view: size,
      unit,
      safe: null,
      topBar: null,
      ladder: null,
      ticker: null,
      bug: null,
      minimap: null,
      exit: exitRect(size, unit),
      plates: false,
      ...captionRects(full, unit, margin),
    };
  }
  const exit = exitRect(size, unit);
  const topBar = { x: margin, y: margin, width: Math.min(Math.round(420 * unit), size.width * 0.4), height: Math.round(48 * unit) };
  const ladderWidth = Math.min(Math.round(360 * unit), size.width * 0.3);
  const ladder = { x: (size.width - ladderWidth) / 2, y: margin, width: ladderWidth, height: Math.round(44 * unit) };
  const bugWidth = Math.round(140 * unit);
  const bug = { x: exit.x - Math.round(8 * unit) - bugWidth, y: margin, width: bugWidth, height: Math.round(32 * unit) };
  const minimapScale = Math.min(unit, (size.width * 0.25) / MINIMAP_WIDTH);
  const minimapWidth = Math.round(MINIMAP_WIDTH * minimapScale);
  const minimapHeight = Math.round(MINIMAP_HEIGHT * minimapScale);
  const minimap = { x: size.width - margin - minimapWidth, y: size.height - margin - minimapHeight, width: minimapWidth, height: minimapHeight };
  const tickerHeight = Math.round(38 * unit);
  const ticker = { x: margin, y: size.height - margin - tickerHeight, width: Math.max(1, minimap.x - margin * 2), height: tickerHeight };
  const captions = captionRects({ x: 0, y: 0, width: size.width, height: ticker.y }, unit, Math.round(12 * unit));
  return { preset, view: size, unit, safe: null, topBar, ladder, ticker, bug, minimap, exit, plates: true, ...captions };
}

export function captureLayout(preset: OverlayPreset, output: Size, vertical: boolean, screen: Size): OverlayLayout {
  if (!vertical) return scaleLayout(overlayLayout(preset, screen), output.width / Math.max(1, screen.width));
  const size = usable(output);
  const safe: Rect = { x: 0, y: 0, width: size.width, height: size.height };
  const regions = reelRegions(safe);
  const rich = preset === "16:9" || preset === "9:16";
  return {
    preset,
    view: size,
    unit: regions.unit,
    safe: null,
    topBar: rich ? regions.topBar : null,
    ladder: rich ? regions.ladder : null,
    ticker: rich ? regions.ticker : null,
    bug: rich ? regions.bug : null,
    minimap: null,
    exit: null,
    plates: rich,
    lowerThird: regions.lowerThird,
    bigCaption: regions.bigCaption,
  };
}

function scaleRect(rect: Rect | null, factor: number): Rect | null {
  if (!rect) return null;
  return { x: rect.x * factor, y: rect.y * factor, width: rect.width * factor, height: rect.height * factor };
}

export function scaleLayout(layout: OverlayLayout, factor: number): OverlayLayout {
  const safeFactor = Number.isFinite(factor) && factor > 0 ? factor : 1;
  return {
    ...layout,
    view: { width: layout.view.width * safeFactor, height: layout.view.height * safeFactor },
    unit: layout.unit * safeFactor,
    safe: scaleRect(layout.safe, safeFactor),
    topBar: scaleRect(layout.topBar, safeFactor),
    ladder: scaleRect(layout.ladder, safeFactor),
    ticker: scaleRect(layout.ticker, safeFactor),
    bug: scaleRect(layout.bug, safeFactor),
    minimap: scaleRect(layout.minimap, safeFactor),
    exit: scaleRect(layout.exit, safeFactor),
    lowerThird: scaleRect(layout.lowerThird, safeFactor) as Rect,
    bigCaption: scaleRect(layout.bigCaption, safeFactor) as Rect,
  };
}

export function dimBars(view: Size, safe: Rect): Rect[] {
  const bars: Rect[] = [
    { x: 0, y: 0, width: safe.x, height: view.height },
    { x: safe.x + safe.width, y: 0, width: Math.max(0, view.width - safe.x - safe.width), height: view.height },
    { x: safe.x, y: 0, width: safe.width, height: safe.y },
    { x: safe.x, y: safe.y + safe.height, width: safe.width, height: Math.max(0, view.height - safe.y - safe.height) },
  ];
  return bars.filter((bar) => bar.width > 0.5 && bar.height > 0.5);
}

export function insideRect(point: { x: number; y: number }, rect: Rect | null): boolean {
  if (!rect) return true;
  return point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
}

export interface LadderView {
  rung: number;
  total: number;
  fraction: number;
  label: string;
}

export function ladderView(rung: number, names: readonly { rung: number; name: string }[], total = 6): LadderView {
  const reached = clamp(Math.floor(Number.isFinite(rung) ? rung : 0), 0, total);
  const current = names.find((entry) => entry.rung === reached);
  const next = names.find((entry) => entry.rung === reached + 1);
  const label =
    reached >= total
      ? `Escape Ladder: all ${total} rungs`
      : current
        ? `Escape Ladder ${reached}/${total}: ${current.name}${next ? `, next ${next.name}` : ""}`
        : `Escape Ladder 0/${total}${next ? `: next ${next.name}` : ""}`;
  return { rung: reached, total, fraction: reached / total, label };
}

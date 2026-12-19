export const PANEL_IDS = ["time", "ticker", "inspector"] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export const PANEL_TEXTURE_W = 1024;
export const PANEL_TEXTURE_H = 640;
export const PANEL_REFERENCE_W_M = 0.4;
export const PANEL_MIN_W_M = 0.28;
export const PANEL_TILT_DEG = 30;
export const PANEL_GAP_M = 0.02;
export const PANEL_EDGE_GAP_M = 0.03;
export const PANEL_OVERHANG_M = 0.3;
export const MIN_TEXT_PX = 28;
export const PANEL_PADDING_PX = 44;
export const PANEL_MAX_REDRAWS_PER_SECOND = 4;

export interface PanelPlacement {
  id: PanelId;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  tiltDeg: number;
}

export function panelWidthFor(tableWidthM: number): number {
  const available = Math.max(0.6, Number.isFinite(tableWidthM) ? tableWidthM : 0) + PANEL_OVERHANG_M;
  const width = (available - 2 * PANEL_GAP_M) / 3;
  return Math.min(PANEL_REFERENCE_W_M, Math.max(PANEL_MIN_W_M, width));
}

export function panelLayout(tableWidthM: number, tableDepthM: number): PanelPlacement[] {
  const width = panelWidthFor(tableWidthM);
  const height = (width * PANEL_TEXTURE_H) / PANEL_TEXTURE_W;
  const tilt = (PANEL_TILT_DEG * Math.PI) / 180;
  const farEdge = -Math.max(0, tableDepthM) / 2 - PANEL_EDGE_GAP_M;
  const y = (height / 2) * Math.cos(tilt);
  const z = farEdge - (height / 2) * Math.sin(tilt);
  return PANEL_IDS.map((id, index) => ({
    id,
    x: (index - 1) * (width + PANEL_GAP_M),
    y,
    z,
    width,
    height,
    tiltDeg: PANEL_TILT_DEG,
  }));
}

export function minFontPx(panelWidthM: number): number {
  if (!(panelWidthM > 0)) return MIN_TEXT_PX;
  return Math.max(MIN_TEXT_PX, Math.ceil((MIN_TEXT_PX * PANEL_REFERENCE_W_M) / panelWidthM));
}

export interface PanelTypeScale {
  small: number;
  body: number;
  title: number;
  display: number;
}

export function panelTypeScale(panelWidthM: number): PanelTypeScale {
  const small = minFontPx(panelWidthM);
  return { small, body: Math.round(small * 1.15), title: Math.round(small * 1.4), display: Math.round(small * 1.8) };
}

export function physicalTextMm(fontPx: number, panelWidthM: number, texturePx: number = PANEL_TEXTURE_W): number {
  return (fontPx / texturePx) * panelWidthM * 1000;
}

export function wrapText(text: string, maxWidth: number, measure: (value: string) => number, maxLines = Number.POSITIVE_INFINITY): string[] {
  const words = text.split(/\s+/).filter((word) => word.length > 0);
  const lines: string[] = [];
  let line = "";
  const pushLine = (value: string) => {
    if (value.length > 0) lines.push(value);
  };
  for (const word of words) {
    const candidate = line.length > 0 ? `${line} ${word}` : word;
    if (measure(candidate) <= maxWidth) {
      line = candidate;
      continue;
    }
    pushLine(line);
    line = "";
    if (measure(word) <= maxWidth) {
      line = word;
      continue;
    }
    let piece = "";
    for (const char of word) {
      if (measure(piece + char) > maxWidth && piece.length > 0) {
        pushLine(piece);
        piece = char;
      } else {
        piece += char;
      }
    }
    line = piece;
  }
  pushLine(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, Math.max(0, maxLines));
  if (kept.length === 0) return kept;
  let last = kept[kept.length - 1] as string;
  while (last.length > 0 && measure(`${last}…`) > maxWidth) last = last.slice(0, -1);
  kept[kept.length - 1] = `${last.trimEnd()}…`;
  return kept;
}

export class PanelThrottle {
  private dirty = true;
  private last = Number.NEGATIVE_INFINITY;
  private readonly interval: number;

  constructor(perSecond: number = PANEL_MAX_REDRAWS_PER_SECOND) {
    this.interval = 1000 / Math.max(0.1, perSecond);
  }

  markDirty(): void {
    this.dirty = true;
  }

  get isDirty(): boolean {
    return this.dirty;
  }

  shouldDraw(now: number): boolean {
    if (!this.dirty || now - this.last < this.interval) return false;
    this.dirty = false;
    this.last = now;
    return true;
  }
}

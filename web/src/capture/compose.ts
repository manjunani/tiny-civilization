import { agentBugText, overlayFacts, type OverlayFacts } from "../broadcast/facts";
import { dimBars, insideRect, type OverlayLayout, type Rect } from "../broadcast/layout";
import type { BigCaption, CaptionTone } from "../broadcast/captions";
import { useDirectorStore, type LowerThird } from "../director/directorStore";
import { mapApi } from "../map/mapApi";
import { useCivStore } from "../store";

export interface Plate {
  name: string;
  x: number;
  y: number;
}

export interface ComposeScene {
  layout: OverlayLayout;
  facts: OverlayFacts;
  lowerThird: LowerThird | null;
  bigCaption: BigCaption | null;
  plates: Plate[];
  follow: { x: number; y: number } | null;
}

export const liveCaptions: { big: BigCaption | null } = { big: null };

const FONT = '"Geist Variable", "Geist", system-ui, -apple-system, "Segoe UI", sans-serif';
const PANEL = "rgba(10, 14, 24, 0.78)";
const TEXT = "#f5f7fa";
const MUTED = "rgba(245, 247, 250, 0.72)";
const ACCENT = "#2563eb";
const DIM = "rgba(0, 0, 0, 0.55)";
const TONES: Record<CaptionTone, string> = {
  birth: "#86efac",
  death: "#f87171",
  discovery: "#fbbf24",
  rung: "#60a5fa",
  era: "#c4b5fd",
  other: ACCENT,
};

function font(ctx: CanvasRenderingContext2D, size: number, weight = 500): void {
  ctx.font = `${weight} ${Math.max(6, Math.round(size))}px ${FONT}`;
}

function panel(ctx: CanvasRenderingContext2D, rect: Rect, radius: number, fill = PANEL): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.width, rect.height, radius);
  ctx.fill();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > maxWidth) end -= 1;
  return `${text.slice(0, end)}…`;
}

export function wrapLines(measure: (text: string) => number, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter((word) => word.length > 0);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line.length === 0 ? word : `${line} ${word}`;
    if (measure(candidate) <= maxWidth || line.length === 0) {
      line = candidate;
      continue;
    }
    lines.push(line);
    line = word;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && line.length > 0) lines.push(line);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    const last = lines[maxLines - 1] as string;
    lines[maxLines - 1] = `${last.replace(/[\s.,;:]+$/, "")}…`;
  }
  return lines;
}

function drawTopBar(ctx: CanvasRenderingContext2D, rect: Rect, unit: number, facts: OverlayFacts): void {
  panel(ctx, rect, 10 * unit);
  const pad = 12 * unit;
  ctx.fillStyle = TEXT;
  ctx.textBaseline = "alphabetic";
  font(ctx, rect.height * 0.36, 650);
  ctx.fillText(fitText(ctx, facts.title, rect.width - pad * 2), rect.x + pad, rect.y + rect.height * 0.47);
  ctx.fillStyle = MUTED;
  font(ctx, rect.height * 0.26, 500);
  ctx.fillText(fitText(ctx, facts.when, rect.width - pad * 2), rect.x + pad, rect.y + rect.height * 0.82);
}

function drawLadder(ctx: CanvasRenderingContext2D, rect: Rect, unit: number, facts: OverlayFacts): void {
  panel(ctx, rect, 10 * unit);
  const pad = 10 * unit;
  const barHeight = Math.max(3, rect.height * 0.16);
  const segments = facts.ladder.total;
  const gap = 3 * unit;
  const width = (rect.width - pad * 2 - gap * (segments - 1)) / segments;
  for (let index = 0; index < segments; index += 1) {
    ctx.fillStyle = index < facts.ladder.rung ? ACCENT : "rgba(255, 255, 255, 0.16)";
    ctx.fillRect(rect.x + pad + index * (width + gap), rect.y + rect.height - pad - barHeight, width, barHeight);
  }
  ctx.fillStyle = TEXT;
  font(ctx, rect.height * 0.3, 550);
  ctx.textBaseline = "alphabetic";
  ctx.fillText(fitText(ctx, facts.ladder.label, rect.width - pad * 2), rect.x + pad, rect.y + rect.height * 0.48);
}

function drawTicker(ctx: CanvasRenderingContext2D, rect: Rect, unit: number, facts: OverlayFacts): void {
  panel(ctx, rect, 10 * unit);
  const pad = 12 * unit;
  let x = rect.x + pad;
  const baseline = rect.y + rect.height * 0.64;
  ctx.textBaseline = "alphabetic";
  for (const item of facts.ticker) {
    font(ctx, rect.height * 0.4, 650);
    ctx.fillStyle = TEXT;
    ctx.fillText(item.value, x, baseline);
    x += ctx.measureText(item.value).width + 5 * unit;
    font(ctx, rect.height * 0.32, 500);
    ctx.fillStyle = MUTED;
    ctx.fillText(item.label, x, baseline);
    x += ctx.measureText(item.label).width + 16 * unit;
    if (x > rect.x + rect.width - pad) return;
  }
  if (facts.headline && x < rect.x + rect.width - pad * 4) {
    font(ctx, rect.height * 0.32, 500);
    ctx.fillStyle = MUTED;
    ctx.fillText(fitText(ctx, facts.headline, rect.x + rect.width - pad - x), x, baseline);
  }
}

function drawBug(ctx: CanvasRenderingContext2D, rect: Rect, unit: number, agents: number): void {
  if (agents <= 0) return;
  panel(ctx, rect, rect.height / 2, "rgba(37, 99, 235, 0.88)");
  const radius = rect.height * 0.16;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(rect.x + rect.height / 2, rect.y + rect.height / 2, radius, 0, Math.PI * 2);
  ctx.fill();
  font(ctx, rect.height * 0.44, 650);
  ctx.textBaseline = "middle";
  ctx.fillText(fitText(ctx, agentBugText(agents), rect.width - rect.height - 6 * unit), rect.x + rect.height * 0.9, rect.y + rect.height / 2);
}

function drawLowerThird(ctx: CanvasRenderingContext2D, rect: Rect, unit: number, caption: LowerThird): void {
  panel(ctx, rect, 10 * unit);
  ctx.fillStyle = ACCENT;
  ctx.fillRect(rect.x, rect.y, Math.max(3, 5 * unit), rect.height);
  const pad = 16 * unit;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = TEXT;
  font(ctx, rect.height * 0.3, 650);
  ctx.fillText(fitText(ctx, caption.title, rect.width - pad * 2), rect.x + pad, rect.y + rect.height * 0.42);
  ctx.fillStyle = MUTED;
  font(ctx, rect.height * 0.22, 500);
  ctx.fillText(fitText(ctx, caption.text, rect.width - pad * 2), rect.x + pad, rect.y + rect.height * 0.78);
}

function drawBigCaption(ctx: CanvasRenderingContext2D, rect: Rect, unit: number, caption: BigCaption): void {
  const size = rect.height * 0.3;
  font(ctx, size, 700);
  const lines = wrapLines((text) => ctx.measureText(text).width, caption.text, rect.width - 24 * unit, 2);
  const titleSize = rect.height * 0.18;
  const height = titleSize * 1.6 + lines.length * size * 1.18 + 20 * unit;
  const box = { x: rect.x, y: rect.y, width: rect.width, height };
  panel(ctx, box, 14 * unit, "rgba(6, 9, 16, 0.72)");
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = TONES[caption.tone];
  font(ctx, titleSize, 700);
  ctx.fillText(caption.title.toUpperCase(), rect.x + rect.width / 2, rect.y + 10 * unit + titleSize);
  ctx.fillStyle = TEXT;
  font(ctx, size, 700);
  lines.forEach((line, index) => {
    ctx.fillText(line, rect.x + rect.width / 2, rect.y + 10 * unit + titleSize * 1.6 + (index + 1) * size * 1.1);
  });
  ctx.textAlign = "start";
}

function drawPlate(ctx: CanvasRenderingContext2D, plate: Plate, unit: number, strong: boolean): void {
  const size = (strong ? 15 : 12) * unit;
  font(ctx, size, strong ? 650 : 600);
  const width = ctx.measureText(plate.name).width + 14 * unit;
  const height = size * 1.7;
  const rect = { x: plate.x - width / 2, y: plate.y - height - 8 * unit, width, height };
  panel(ctx, rect, height / 2, strong ? "rgba(37, 99, 235, 0.9)" : PANEL);
  ctx.fillStyle = TEXT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(plate.name, plate.x, rect.y + height / 2);
  ctx.textAlign = "start";
}

export function composeOverlay(ctx: CanvasRenderingContext2D, scene: ComposeScene): void {
  const { layout, facts } = scene;
  const unit = layout.unit;
  ctx.save();
  if (layout.safe) {
    ctx.fillStyle = DIM;
    for (const bar of dimBars(layout.view, layout.safe)) ctx.fillRect(bar.x, bar.y, bar.width, bar.height);
  }
  if (layout.plates) for (const plate of scene.plates) if (insideRect(plate, layout.safe)) drawPlate(ctx, plate, unit, false);
  if (scene.follow && facts.follow) {
    drawPlate(ctx, { name: `${facts.follow.name} · ${facts.follow.detail}`, x: scene.follow.x, y: scene.follow.y }, unit, true);
  }
  if (layout.topBar) drawTopBar(ctx, layout.topBar, unit, facts);
  if (layout.ladder) drawLadder(ctx, layout.ladder, unit, facts);
  if (layout.bug) drawBug(ctx, layout.bug, unit, facts.agents);
  if (layout.ticker) drawTicker(ctx, layout.ticker, unit, facts);
  if (scene.lowerThird) drawLowerThird(ctx, layout.lowerThird, unit, scene.lowerThird);
  if (scene.bigCaption) drawBigCaption(ctx, layout.bigCaption, unit, scene.bigCaption);
  ctx.restore();
}

export function currentScene(layout: OverlayLayout, project: (point: { x: number; y: number }) => { x: number; y: number } | null): ComposeScene {
  const state = useCivStore.getState();
  const director = useDirectorStore.getState();
  const facts = overlayFacts({
    frame: state.frame,
    mode: state.mode,
    seed: state.seed,
    names: state.citizenNames,
    events: state.events,
    selectedId: state.selectedId,
    following: state.following,
  });
  const plates: Plate[] = [];
  if (layout.plates) {
    for (const settlement of state.frame?.settlements ?? []) {
      const screen = mapApi.screenPointOfTile(settlement.x, settlement.y);
      const point = screen ? project(screen) : null;
      if (point) plates.push({ name: settlement.name, x: point.x, y: point.y });
    }
  }
  const followScreen = facts.follow ? mapApi.citizenScreenPoint(facts.follow.id) : null;
  return {
    layout,
    facts,
    lowerThird: director.caption,
    bigCaption: director.bigCaptions ? liveCaptions.big : null,
    plates,
    follow: followScreen ? project(followScreen) : null,
  };
}

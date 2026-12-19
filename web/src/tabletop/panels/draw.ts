import { PANEL_PADDING_PX, PANEL_TEXTURE_H, PANEL_TEXTURE_W, wrapText, type PanelTypeScale } from "./layout";
import type { InspectorPanelModel, PanelTone, TickerPanelModel, TimePanelModel } from "./models";

const FONT = '"Geist Variable", "Geist", system-ui, sans-serif';
const BACKGROUND = "rgba(17, 19, 24, 0.9)";
const BORDER = "rgba(255, 255, 255, 0.12)";
const TEXT = "#f4f4f5";
const MUTED = "#a1a1aa";
const ACCENT = "#2563eb";
const GOLD = "#f5b83d";
const BAD = "#f87171";
const TRACK = "rgba(255, 255, 255, 0.12)";

const TONE_COLORS: Readonly<Record<PanelTone, string>> = { gold: GOLD, bad: BAD, neutral: MUTED };

type Ctx = CanvasRenderingContext2D;

function font(ctx: Ctx, px: number, weight = 500): void {
  ctx.font = `${weight} ${px}px ${FONT}`;
}

function frame(ctx: Ctx): void {
  ctx.clearRect(0, 0, PANEL_TEXTURE_W, PANEL_TEXTURE_H);
  ctx.fillStyle = BACKGROUND;
  ctx.beginPath();
  ctx.roundRect(4, 4, PANEL_TEXTURE_W - 8, PANEL_TEXTURE_H - 8, 36);
  ctx.fill();
  ctx.strokeStyle = BORDER;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
}

function lines(ctx: Ctx, text: string, x: number, y: number, maxWidth: number, px: number, lineGap: number, maxLines: number): number {
  const wrapped = wrapText(text, maxWidth, (value) => ctx.measureText(value).width, maxLines);
  let cursor = y;
  for (const line of wrapped) {
    ctx.fillText(line, x, cursor);
    cursor += px + lineGap;
  }
  return cursor;
}

function pill(ctx: Ctx, text: string, rightX: number, baseline: number, px: number, fill: string, color: string): void {
  font(ctx, px, 600);
  const width = ctx.measureText(text).width + px * 1.1;
  const height = px * 1.55;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(rightX - width, baseline - px * 1.12, width, height, height / 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillText(text, rightX - width + px * 0.55, baseline);
}

export function drawTimePanel(ctx: Ctx, model: TimePanelModel, type: PanelTypeScale): void {
  frame(ctx);
  const left = PANEL_PADDING_PX;
  const right = PANEL_TEXTURE_W - PANEL_PADDING_PX;
  const width = right - left;
  let y = PANEL_PADDING_PX + type.title;
  font(ctx, type.title, 650);
  ctx.fillStyle = TEXT;
  ctx.fillText(model.heading, left, y, width * 0.62);
  pill(ctx, model.speed, right, y, type.small, model.speed === "Paused" ? "rgba(255,255,255,0.14)" : ACCENT, TEXT);
  y += type.body + 18;
  font(ctx, type.body, 500);
  ctx.fillStyle = MUTED;
  ctx.fillText(model.date, left, y, width);
  y += 30;
  if (model.bar) {
    const bar = model.bar;
    y += type.body;
    font(ctx, type.body, 600);
    ctx.fillStyle = TEXT;
    ctx.fillText(`Kardashev ${bar.value}`, left, y);
    ctx.textAlign = "right";
    ctx.fillStyle = GOLD;
    ctx.fillText(bar.label, right, y);
    ctx.textAlign = "left";
    y += 16;
    const trackH = 22;
    ctx.fillStyle = TRACK;
    ctx.beginPath();
    ctx.roundRect(left, y, width, trackH, trackH / 2);
    ctx.fill();
    ctx.fillStyle = ACCENT;
    ctx.beginPath();
    ctx.roundRect(left, y, Math.max(trackH, width * bar.fill), trackH, trackH / 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    for (const at of bar.ticks) ctx.fillRect(left + width * at - 1.5, y + 4, 3, trackH - 8);
    if (bar.ceiling !== null) {
      ctx.fillStyle = GOLD;
      ctx.fillRect(left + width * bar.ceiling - 3, y - 6, 6, trackH + 12);
    }
    y += trackH + 26;
  }
  const columns = 2;
  const gap = 18;
  const chipW = (width - gap) / columns;
  const chipH = type.small + type.title + 40;
  model.chips.forEach((chip, index) => {
    const cx = left + (index % columns) * (chipW + gap);
    const cy = y + Math.floor(index / columns) * (chipH + gap);
    if (cy + chipH > PANEL_TEXTURE_H - PANEL_PADDING_PX + 10) return;
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.beginPath();
    ctx.roundRect(cx, cy, chipW, chipH, 18);
    ctx.fill();
    font(ctx, type.small, 500);
    ctx.fillStyle = MUTED;
    ctx.fillText(chip.label, cx + 20, cy + 14 + type.small, chipW - 40);
    font(ctx, type.title, 650);
    ctx.fillStyle = TEXT;
    ctx.fillText(chip.value, cx + 20, cy + 22 + type.small + type.title, chipW - 40);
  });
  if (model.note) {
    font(ctx, type.small, 600);
    ctx.fillStyle = GOLD;
    lines(ctx, model.note, left, PANEL_TEXTURE_H - PANEL_PADDING_PX - type.small - 8, width, type.small, 8, 2);
  }
}

export function drawTickerPanel(ctx: Ctx, model: TickerPanelModel, type: PanelTypeScale): void {
  frame(ctx);
  const left = PANEL_PADDING_PX;
  const width = PANEL_TEXTURE_W - PANEL_PADDING_PX * 2;
  let y = PANEL_PADDING_PX;
  if (model.banner) {
    const banner = model.banner;
    ctx.fillStyle = TONE_COLORS[banner.tone];
    ctx.fillRect(left, y, 8, type.small + type.display + type.body * 2 + 40);
    y += type.small;
    font(ctx, type.small, 600);
    ctx.fillText(banner.overline.toUpperCase(), left + 28, y, width - 28);
    y += type.display + 10;
    font(ctx, type.display, 700);
    ctx.fillStyle = TEXT;
    ctx.fillText(banner.title, left + 28, y, width - 28);
    y += type.body + 14;
    font(ctx, type.body, 500);
    ctx.fillStyle = MUTED;
    y = lines(ctx, banner.text, left + 28, y, width - 28, type.body, 8, 2) + 14;
  } else {
    y += type.title;
    font(ctx, type.title, 650);
    ctx.fillStyle = TEXT;
    ctx.fillText("What is happening", left, y);
    y += 26;
  }
  ctx.fillStyle = BORDER;
  ctx.fillRect(left, y, width, 2);
  y += 20 + type.body;
  if (model.lines.length === 0) {
    font(ctx, type.body, 500);
    ctx.fillStyle = MUTED;
    ctx.fillText(model.empty, left, y, width);
    return;
  }
  for (const line of model.lines) {
    if (y > PANEL_TEXTURE_H - PANEL_PADDING_PX) break;
    ctx.fillStyle = line.tier === 1 ? GOLD : ACCENT;
    ctx.beginPath();
    ctx.arc(left + 8, y - type.body * 0.35, 7, 0, Math.PI * 2);
    ctx.fill();
    font(ctx, type.body, line.tier === 1 ? 600 : 500);
    ctx.fillStyle = TEXT;
    y = lines(ctx, line.text, left + 30, y, width - 30, type.body, 6, 1) + 12;
  }
}

export function drawInspectorPanel(ctx: Ctx, model: InspectorPanelModel, type: PanelTypeScale): void {
  frame(ctx);
  const left = PANEL_PADDING_PX;
  const right = PANEL_TEXTURE_W - PANEL_PADDING_PX;
  const width = right - left;
  const bottom = PANEL_TEXTURE_H - PANEL_PADDING_PX;
  let y = PANEL_PADDING_PX + type.display;
  font(ctx, type.display, 700);
  ctx.fillStyle = TEXT;
  ctx.fillText(model.title, left, y, width);
  y += 18;
  if (model.subtitle) {
    y += type.body;
    font(ctx, type.body, 500);
    ctx.fillStyle = MUTED;
    y = lines(ctx, model.subtitle, left, y, width, type.body, 6, 2) + 4;
  }
  if (model.chips.length > 0) {
    font(ctx, type.small, 600);
    let x = left;
    const chipH = type.small + 18;
    y += 6;
    for (const chip of model.chips) {
      const chipW = ctx.measureText(chip.text).width + 28;
      if (x + chipW > right) {
        x = left;
        y += chipH + 10;
      }
      if (y + chipH > bottom - type.body) break;
      ctx.fillStyle = chip.color;
      ctx.beginPath();
      ctx.roundRect(x, y, chipW, chipH, chipH / 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(chip.text, x + 14, y + chipH - 12);
      x += chipW + 10;
    }
    y += chipH + 18;
  }
  if (model.why) {
    y += type.body;
    font(ctx, type.body, 600);
    ctx.fillStyle = GOLD;
    ctx.fillText("Why", left, y);
    const labelW = ctx.measureText("Why ").width + 8;
    font(ctx, type.body, 500);
    ctx.fillStyle = TEXT;
    y = lines(ctx, model.why, left + labelW, y, width - labelW, type.body, 6, 2) + 6;
  }
  if (model.rules.length > 0) {
    font(ctx, type.small, 500);
    y += 6;
    model.rules.forEach((rule, index) => {
      if (y + type.small > bottom) return;
      y += type.small;
      ctx.fillStyle = MUTED;
      ctx.fillText(`${index + 1}`, left, y);
      ctx.fillStyle = TEXT;
      const noteW = rule.note ? ctx.measureText(rule.note).width + 16 : 0;
      lines(ctx, rule.text, left + 40, y, width - 40 - noteW, type.small, 4, 1);
      if (rule.note) {
        ctx.fillStyle = rule.note === "new" ? GOLD : MUTED;
        ctx.textAlign = "right";
        ctx.fillText(rule.note, right, y);
        ctx.textAlign = "left";
      }
      y += 12;
    });
  }
  if (model.empty) {
    font(ctx, type.body, 500);
    ctx.fillStyle = MUTED;
    lines(ctx, model.empty, left, Math.min(bottom, y + type.body + 10), width, type.body, 6, 2);
  }
}

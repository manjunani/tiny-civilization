import { fetchChronicle } from "../sim/controller";
import type { ChronicleEntry } from "../sim/types";
import { useCivStore } from "../store";
import { cardContent, cardFileName, type CardContent, type CardRequest } from "./cardData";
import { layoutCard, type CardFormat, type CardLayout } from "./layout";

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

export function drawCard(ctx: CanvasRenderingContext2D, layout: CardLayout): void {
  ctx.fillStyle = layout.background;
  ctx.fillRect(0, 0, layout.width, layout.height);
  const panel = layout.panel;
  roundedRect(ctx, panel.x, panel.y, panel.width, panel.height, panel.radius);
  ctx.fillStyle = panel.color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = panel.border;
  ctx.stroke();
  for (const rect of layout.rects) {
    ctx.fillStyle = rect.color;
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  }
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  for (const run of layout.texts) {
    ctx.font = run.font;
    ctx.fillStyle = run.color;
    ctx.fillText(run.text, run.x, run.y);
  }
}

async function fontsReady(): Promise<void> {
  try {
    await document.fonts?.ready;
  } catch {
    return;
  }
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The browser could not make the picture."))), "image/png");
  });
}

function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function chronicleFor(request: CardRequest): Promise<ChronicleEntry[]> {
  if (request.kind !== "era") return [];
  try {
    return await fetchChronicle();
  } catch {
    return [];
  }
}

export async function buildContent(request: CardRequest): Promise<CardContent> {
  const chronicle = await chronicleFor(request);
  const state = useCivStore.getState();
  const detail = request.kind === "citizen" && state.detail?.id === request.id ? state.detail : null;
  return cardContent(request, detail, chronicle, {
    frame: state.frame,
    names: state.citizenNames,
    events: state.events,
    populationSamples: state.history,
  });
}

export async function renderCard(content: CardContent, format: CardFormat): Promise<Blob> {
  await fontsReady();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot draw cards.");
  const measure = (text: string, typeface: string) => {
    ctx.font = typeface;
    return ctx.measureText(text).width;
  };
  const state = useCivStore.getState();
  const seed = state.mode === "local" ? state.seed : null;
  const layout = layoutCard(content, format, measure, { seed, year: content.year });
  canvas.width = layout.width;
  canvas.height = layout.height;
  drawCard(ctx, layout);
  return canvasToBlob(canvas);
}

export async function shareCard(request: CardRequest, format: CardFormat): Promise<void> {
  const content = await buildContent(request);
  const blob = await renderCard(content, format);
  download(blob, cardFileName(content, format));
}

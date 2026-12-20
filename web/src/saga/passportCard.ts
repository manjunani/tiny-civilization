import { passportCardLayout, passportFileName, type PassportFormat, type PassportLayout, type PassportModel } from "./passport";

const SANS = '"Geist Variable", "Geist", system-ui, -apple-system, "Segoe UI", sans-serif';
const MONO = '"Geist Mono Variable", "Geist Mono", ui-monospace, "SF Mono", Menlo, monospace';
const COLORS = {
  page: "#f4f4f5",
  surface: "#ffffff",
  border: "#e4e4e7",
  text: "#18181b",
  muted: "#52525b",
  accent: "#2563eb",
  accentSoft: "#dbeafe",
};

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

export function drawPassport(ctx: CanvasRenderingContext2D, layout: PassportLayout): void {
  const { width, height, inset } = layout;
  ctx.fillStyle = COLORS.page;
  ctx.fillRect(0, 0, width, height);
  roundedRect(ctx, inset / 2, inset / 2, width - inset, height - inset, 36);
  ctx.fillStyle = COLORS.surface;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = COLORS.border;
  ctx.stroke();
  ctx.fillStyle = COLORS.accent;
  ctx.fillRect(inset, inset + 40, 120, 8);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = `600 26px ${MONO}`;
  ctx.fillStyle = COLORS.accent;
  ctx.fillText("PASSPORT", inset, inset + 90);
  ctx.font = `700 ${layout.title.size}px ${SANS}`;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(layout.title.text, inset, layout.title.y);
  ctx.font = `500 ${layout.subtitle.size}px ${SANS}`;
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(layout.subtitle.text, inset, layout.subtitle.y);
  for (const stamp of layout.stamps) {
    roundedRect(ctx, stamp.x, stamp.y, stamp.width, stamp.height, 20);
    ctx.fillStyle = stamp.current ? COLORS.accentSoft : COLORS.surface;
    ctx.fill();
    ctx.setLineDash(stamp.current ? [] : [10, 8]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = COLORS.accent;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `700 30px ${SANS}`;
    ctx.fillStyle = COLORS.accent;
    ctx.fillText(stamp.heading, stamp.x + 24, stamp.y + 52);
    ctx.font = `400 26px ${SANS}`;
    ctx.fillStyle = COLORS.text;
    stamp.lines.forEach((line, index) => ctx.fillText(line, stamp.x + 24, stamp.y + 96 + index * 34));
  }
  if (layout.hiddenLives > 0) {
    const last = layout.stamps[layout.stamps.length - 1];
    if (last) {
      ctx.font = `500 24px ${SANS}`;
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(`and ${layout.hiddenLives} more`, inset, last.y + last.height + 30);
    }
  }
  if (layout.titlesHeading) {
    ctx.font = `600 ${layout.titlesHeading.size}px ${MONO}`;
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(layout.titlesHeading.text.toUpperCase(), inset, layout.titlesHeading.y);
  }
  for (const line of layout.titles) {
    ctx.font = `500 ${line.size}px ${SANS}`;
    ctx.fillStyle = COLORS.text;
    ctx.fillText(line.text, inset, line.y);
  }
  if (layout.notice) {
    ctx.font = `400 ${layout.notice.size}px ${SANS}`;
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(layout.notice.text, inset, layout.notice.y);
  }
  ctx.font = `500 ${layout.footer.size}px ${MONO}`;
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(layout.footer.text, inset, layout.footer.y);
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

export async function renderPassportCard(model: PassportModel, format: PassportFormat): Promise<Blob> {
  await fontsReady();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot draw cards.");
  const measure = (text: string, size: number) => {
    ctx.font = `400 ${size}px ${SANS}`;
    return ctx.measureText(text).width;
  };
  const layout = passportCardLayout(model, format, measure);
  canvas.width = layout.width;
  canvas.height = layout.height;
  drawPassport(ctx, layout);
  return canvasToBlob(canvas);
}

export async function downloadPassportCard(model: PassportModel, format: PassportFormat): Promise<void> {
  const blob = await renderPassportCard(model, format);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = passportFileName(model.name, format);
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

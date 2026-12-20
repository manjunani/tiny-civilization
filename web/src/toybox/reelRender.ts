import { captionRule, splitKind, type CaptionTone } from "../broadcast/captions";
import { font, wrapText } from "../cards/layout";
import { OCCUPATION_COLORS, FALLBACK_CITIZEN_COLOR, AGENT_RING, TILE_STYLES, UNKNOWN_TILE_STYLE, DEEP_OCEAN_CSS } from "../map/palette";
import type { CivEvent } from "../sim/types";
import { yearOfTick } from "../story/chronicleText";
import { cleanText } from "./files";
import { buildTimeline, cameraAt, framePick, inCut, segmentAt, wrappedDelta, type CameraPlan, type Segment, type Shot } from "./highlights";
import { CITIZEN_STRIDE, FLAG_AGENT, occupationOf, type ReelClip, type ReelSnapshot } from "./snapshots";

export const REEL_WIDTH = 1080;
export const REEL_HEIGHT = 1920;
export const CLOSE_TILE_PX = 22;
const OVERVIEW_TILES_ACROSS = 120;

const TONE_COLORS: Record<CaptionTone, string> = {
  birth: "#86efac",
  death: "#f87171",
  discovery: "#fbbf24",
  rung: "#60a5fa",
  era: "#c4b5fd",
  other: "#93c5fd",
};

export interface ReelMoment {
  event: CivEvent;
  clip: ReelClip;
}

export interface ReelStory {
  width: number;
  height: number;
  wrap: boolean;
  moments: ReelMoment[];
  heading: string;
  years: string;
  world: string;
}

export interface Caption {
  overline: string;
  title: string;
  text: string;
  tone: CaptionTone;
}

export function captionFor(event: CivEvent): Caption {
  const kind = String(event.kind);
  const rule = captionRule(kind);
  const title = rule && rule.title.length > 0 ? rule.title : splitKind(kind);
  return {
    overline: `Year ${yearOfTick(event.tick)}`,
    title: cleanText(title, 48, "A moment"),
    text: cleanText(event.text, 180, title),
    tone: rule?.tone ?? "other",
  };
}

function hex(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;
}

function circularMean(values: readonly number[], width: number): number {
  if (values.length === 0) return width / 2;
  let sx = 0;
  let sy = 0;
  for (const value of values) {
    const angle = (value / width) * Math.PI * 2;
    sx += Math.cos(angle);
    sy += Math.sin(angle);
  }
  const angle = Math.atan2(sy, sx);
  return (((angle / (Math.PI * 2)) * width) % width + width) % width;
}

export function cameraPlanFor(story: Pick<ReelStory, "width" | "height" | "wrap" | "moments">): CameraPlan {
  const xs = story.moments.map((moment) => moment.event.x);
  const centreX = story.wrap ? circularMean(xs, story.width) : story.width / 2;
  const fit = story.wrap ? REEL_WIDTH / Math.min(story.width, OVERVIEW_TILES_ACROSS) : Math.min(REEL_WIDTH / Math.max(1, story.width), REEL_HEIGHT / Math.max(1, story.height));
  return {
    overview: { x: centreX, y: story.height / 2, tilePx: Math.max(1, fit) },
    targets: story.moments.map((moment) => ({ x: moment.event.x + 0.5, y: moment.event.y + 0.5, tilePx: CLOSE_TILE_PX })),
    worldWidth: story.wrap ? story.width : null,
  };
}

export function tileImage(tiles: Uint8Array, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const image = ctx.createImageData(canvas.width, canvas.height);
  for (let index = 0; index < width * height; index += 1) {
    const style = TILE_STYLES[tiles[index] ?? -1] ?? UNKNOWN_TILE_STYLE;
    const base = style.base;
    image.data[index * 4] = (base >> 16) & 0xff;
    image.data[index * 4 + 1] = (base >> 8) & 0xff;
    image.data[index * 4 + 2] = base & 0xff;
    image.data[index * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

interface View {
  left: number;
  top: number;
  tilePx: number;
}

function viewOf(shot: Shot): View {
  return { left: shot.x - REEL_WIDTH / shot.tilePx / 2, top: shot.y - REEL_HEIGHT / shot.tilePx / 2, tilePx: shot.tilePx };
}

export class ReelPainter {
  private readonly timeline: Segment[];
  private readonly plan: CameraPlan;
  private readonly images: HTMLCanvasElement[];
  private readonly captions: Caption[];
  private readonly overview: HTMLCanvasElement;

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly story: ReelStory,
  ) {
    this.timeline = buildTimeline(story.moments.length);
    this.plan = cameraPlanFor(story);
    this.images = story.moments.map((moment) => tileImage(moment.clip.tiles, story.width, story.height));
    this.captions = story.moments.map((moment) => captionFor(moment.event));
    const last = story.moments[story.moments.length - 1];
    this.overview = this.images[this.images.length - 1] ?? tileImage(last?.clip.tiles ?? new Uint8Array(0), story.width, story.height);
  }

  duration(): number {
    return (this.timeline[this.timeline.length - 1] as Segment).end;
  }

  draw(t: number): void {
    const ctx = this.ctx;
    const { segment, local, progress } = segmentAt(this.timeline, t);
    const shot = cameraAt(this.timeline, t, this.plan);
    const view = viewOf(shot);
    ctx.save();
    ctx.fillStyle = DEEP_OCEAN_CSS;
    ctx.fillRect(0, 0, REEL_WIDTH, REEL_HEIGHT);
    if (segment.kind === "moment") {
      const moment = this.story.moments[segment.index] as ReelMoment;
      this.drawMap(this.images[segment.index] as HTMLCanvasElement, view);
      this.drawSettlements(moment.clip.frames[0] ?? null, view);
      this.drawCitizens(moment.clip.frames, progress, view);
      this.drawMarker(moment.event, view, local, this.captions[segment.index]?.tone ?? "other");
      const flash = inCut(this.timeline, t);
      if (flash > 0) {
        ctx.fillStyle = `rgba(6, 9, 16, ${0.45 * flash})`;
        ctx.fillRect(0, 0, REEL_WIDTH, REEL_HEIGHT);
      }
      const snapshot = moment.clip.frames[framePick(moment.clip.frames.length, progress).a] ?? null;
      this.drawHeader(moment.event, snapshot);
      const caption = this.captions[segment.index];
      if (caption) this.drawCaption(caption, Math.min(1, Math.max(0, (local - 500) / 400)));
    } else {
      this.drawMap(this.overview, view);
      ctx.fillStyle = "rgba(6, 9, 16, 0.62)";
      ctx.fillRect(0, 0, REEL_WIDTH, REEL_HEIGHT);
      if (segment.kind === "title") this.drawTitleCard(Math.min(1, local / 600));
      else this.drawOutro(Math.min(1, local / 500));
    }
    this.drawProgress(t);
    ctx.restore();
  }

  private drawMap(image: HTMLCanvasElement, view: View): void {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    const width = this.story.width * view.tilePx;
    const height = this.story.height * view.tilePx;
    const offsets = this.story.wrap ? [-1, 0, 1] : [0];
    for (const k of offsets) {
      const dx = (k * this.story.width - view.left) * view.tilePx;
      if (dx > REEL_WIDTH || dx + width < 0) continue;
      ctx.drawImage(image, dx, -view.top * view.tilePx, width, height);
    }
  }

  private screen(x: number, y: number, view: View): { x: number; y: number } {
    const dx = this.story.wrap ? wrappedDelta(view.left + REEL_WIDTH / view.tilePx / 2, x, this.story.width) + REEL_WIDTH / view.tilePx / 2 : x - view.left;
    return { x: dx * view.tilePx, y: (y - view.top) * view.tilePx };
  }

  private drawSettlements(snapshot: ReelSnapshot | null, view: View): void {
    if (!snapshot) return;
    const ctx = this.ctx;
    ctx.font = font(650, 26);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const settlement of snapshot.settlements) {
      const point = this.screen(settlement.x + 0.5, settlement.y + 0.5, view);
      if (point.x < -200 || point.x > REEL_WIDTH + 200 || point.y < 0 || point.y > REEL_HEIGHT) continue;
      const name = cleanText(settlement.name, 32, "");
      if (name.length === 0) continue;
      const width = ctx.measureText(name).width + 28;
      ctx.fillStyle = "rgba(10, 14, 24, 0.78)";
      ctx.beginPath();
      ctx.roundRect(point.x - width / 2, point.y - view.tilePx * 1.4 - 40, width, 40, 20);
      ctx.fill();
      ctx.fillStyle = "#f5f7fa";
      ctx.fillText(name, point.x, point.y - view.tilePx * 1.4 - 20);
    }
    ctx.textAlign = "start";
  }

  private drawCitizens(frames: readonly ReelSnapshot[], progress: number, view: View): void {
    const pick = framePick(frames.length, progress);
    const a = frames[pick.a];
    if (!a) return;
    const b = frames[pick.b] ?? a;
    const later = new Map<number, number>();
    for (let offset = 0; offset < b.citizens.length; offset += CITIZEN_STRIDE) later.set(b.citizens[offset] as number, offset);
    const ctx = this.ctx;
    const radius = Math.max(4, view.tilePx * 0.42);
    for (let offset = 0; offset < a.citizens.length; offset += CITIZEN_STRIDE) {
      const id = a.citizens[offset] as number;
      let x = a.citizens[offset + 1] as number;
      let y = a.citizens[offset + 2] as number;
      const match = later.get(id);
      if (match !== undefined) {
        x += wrappedDelta(x, b.citizens[match + 1] as number, this.story.wrap ? this.story.width : null) * pick.f;
        y += ((b.citizens[match + 2] as number) - y) * pick.f;
      }
      const point = this.screen(x + 0.5, y + 0.5, view);
      if (point.x < -radius || point.x > REEL_WIDTH + radius || point.y < -radius || point.y > REEL_HEIGHT + radius) continue;
      const occupation = occupationOf(a.citizens[offset + 3] as number);
      const flags = a.citizens[offset + 4] as number;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = hex(occupation ? OCCUPATION_COLORS[occupation] : FALLBACK_CITIZEN_COLOR);
      ctx.fill();
      ctx.lineWidth = Math.max(2, radius * 0.28);
      ctx.strokeStyle = flags & FLAG_AGENT ? hex(AGENT_RING) : "#111318";
      ctx.stroke();
    }
  }

  private drawMarker(event: CivEvent, view: View, local: number, tone: CaptionTone): void {
    const point = this.screen(event.x + 0.5, event.y + 0.5, view);
    const ctx = this.ctx;
    const pulse = (local % 1400) / 1400;
    ctx.beginPath();
    ctx.arc(point.x, point.y, view.tilePx * (1.2 + pulse * 2.4), 0, Math.PI * 2);
    ctx.strokeStyle = TONE_COLORS[tone];
    ctx.globalAlpha = 1 - pulse;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawHeader(event: CivEvent, snapshot: ReelSnapshot | null): void {
    const ctx = this.ctx;
    const gradient = ctx.createLinearGradient(0, 0, 0, 260);
    gradient.addColorStop(0, "rgba(6, 9, 16, 0.85)");
    gradient.addColorStop(1, "rgba(6, 9, 16, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, REEL_WIDTH, 260);
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#f5f7fa";
    ctx.font = font(750, 64);
    ctx.fillText(`Year ${snapshot ? Math.max(1, Math.floor(snapshot.year)) : yearOfTick(event.tick)}`, 72, 140);
    ctx.fillStyle = "rgba(245, 247, 250, 0.72)";
    ctx.font = font(550, 34);
    const era = snapshot ? `${cleanText(snapshot.era, 24, "Stone")} era · ${Math.round(snapshot.population)} people` : "";
    ctx.fillText(era, 72, 192);
    ctx.textAlign = "right";
    ctx.font = font(600, 26, "mono");
    ctx.fillText("TINY CIVILIZATION", REEL_WIDTH - 72, 140);
    ctx.textAlign = "start";
  }

  private drawCaption(caption: Caption, appear: number): void {
    if (appear <= 0) return;
    const ctx = this.ctx;
    const measure = (text: string, typeface: string) => {
      ctx.font = typeface;
      return ctx.measureText(text).width;
    };
    const left = 64;
    const width = REEL_WIDTH - 128;
    const textFont = font(600, 46);
    const lines = wrapText(caption.text, textFont, width - 96, measure, 4);
    const height = 150 + lines.length * 60;
    const y = REEL_HEIGHT - 200 - height + (1 - appear) * 40;
    ctx.globalAlpha = appear;
    ctx.fillStyle = "rgba(10, 14, 24, 0.86)";
    ctx.beginPath();
    ctx.roundRect(left, y, width, height, 28);
    ctx.fill();
    ctx.fillStyle = TONE_COLORS[caption.tone];
    ctx.fillRect(left, y + 24, 10, height - 48);
    ctx.textBaseline = "alphabetic";
    ctx.font = font(600, 28, "mono");
    ctx.fillText(caption.overline.toUpperCase(), left + 48, y + 62);
    ctx.fillStyle = "#f5f7fa";
    ctx.font = font(750, 52);
    ctx.fillText(caption.title, left + 48, y + 124);
    ctx.font = textFont;
    ctx.fillStyle = "rgba(245, 247, 250, 0.86)";
    lines.forEach((line, index) => ctx.fillText(line, left + 48, y + 190 + index * 60));
    ctx.globalAlpha = 1;
  }

  private centred(text: string, typeface: string, y: number, color: string): void {
    const ctx = this.ctx;
    ctx.font = typeface;
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.fillText(text, REEL_WIDTH / 2, y);
    ctx.textAlign = "start";
  }

  private drawTitleCard(appear: number): void {
    const ctx = this.ctx;
    ctx.globalAlpha = appear;
    ctx.textBaseline = "alphabetic";
    this.centred("TINY CIVILIZATION", font(600, 30, "mono"), 760, "rgba(245, 247, 250, 0.72)");
    const measure = (text: string, typeface: string) => {
      ctx.font = typeface;
      return ctx.measureText(text).width;
    };
    const headingFont = font(800, 96);
    const lines = wrapText(this.story.heading, headingFont, REEL_WIDTH - 160, measure, 3);
    lines.forEach((line, index) => this.centred(line, headingFont, 900 + index * 110, "#f5f7fa"));
    const after = 900 + lines.length * 110;
    this.centred(this.story.years, font(600, 44), after + 30, "#c4b5fd");
    this.centred(this.story.world, font(500, 32, "mono"), after + 100, "rgba(245, 247, 250, 0.72)");
    ctx.globalAlpha = 1;
  }

  private drawOutro(appear: number): void {
    const ctx = this.ctx;
    ctx.globalAlpha = appear;
    ctx.textBaseline = "alphabetic";
    this.centred("Tiny Civilization", font(800, 88), 900, "#f5f7fa");
    this.centred(this.story.world, font(500, 34, "mono"), 980, "rgba(245, 247, 250, 0.72)");
    this.centred("Nobody scripted this.", font(500, 40), 1080, "rgba(245, 247, 250, 0.86)");
    ctx.globalAlpha = 1;
  }

  private drawProgress(t: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
    ctx.fillRect(0, REEL_HEIGHT - 10, REEL_WIDTH, 10);
    ctx.fillStyle = "#2563eb";
    ctx.fillRect(0, REEL_HEIGHT - 10, REEL_WIDTH * Math.min(1, t / this.duration()), 10);
  }
}

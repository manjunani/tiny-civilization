import { CanvasSource, Rectangle, Texture } from "pixi.js";

export const DISC_SIZE = 32;

export interface SpriteAtlas {
  disc: Texture;
  human: Texture;
  humanStep: Texture;
  ring: Texture;
  glow: Texture;
  streak: Texture;
  flake: Texture;
  destroy(): void;
}

const CELL = 64;
const HUMAN_SCALE = 3;
const HUMAN_STAND = [".HHH.", ".HHH.", "BBBBB", ".BBB.", ".BBB.", ".L.L.", ".L.L.", ".L.L."];
const HUMAN_STEP = [".HHH.", ".HHH.", "BBBBB", ".BBB.", ".BBB.", ".L.L.", "L...L", "L...L"];
export const HUMAN_ASPECT = (HUMAN_STAND[0]!.length + 2) / (HUMAN_STAND.length + 2);

function paintHuman(ctx: CanvasRenderingContext2D, rows: readonly string[], originX: number): void {
  const cells: Array<[number, number]> = [];
  rows.forEach((row, y) => {
    [...row].forEach((mark, x) => {
      if (mark !== ".") cells.push([x + 1, y + 1]);
    });
  });
  ctx.fillStyle = "#111318";
  for (const [x, y] of cells) {
    ctx.fillRect(originX + (x - 1) * HUMAN_SCALE, (y - 1) * HUMAN_SCALE, HUMAN_SCALE * 3, HUMAN_SCALE * 3);
  }
  ctx.fillStyle = "#ffffff";
  for (const [x, y] of cells) {
    ctx.fillRect(originX + x * HUMAN_SCALE, y * HUMAN_SCALE, HUMAN_SCALE, HUMAN_SCALE);
  }
}

function createHumanTextures(): { human: Texture; humanStep: Texture; source: CanvasSource } {
  const width = (HUMAN_STAND[0]!.length + 2) * HUMAN_SCALE;
  const height = (HUMAN_STAND.length + 2) * HUMAN_SCALE;
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is not available");
  paintHuman(ctx, HUMAN_STAND, 0);
  paintHuman(ctx, HUMAN_STEP, width);
  const source = new CanvasSource({ resource: canvas, scaleMode: "nearest" });
  return {
    human: new Texture({ source, frame: new Rectangle(0, 0, width, height) }),
    humanStep: new Texture({ source, frame: new Rectangle(width, 0, width, height) }),
    source,
  };
}

export function createSpriteAtlas(): SpriteAtlas {
  const canvas = document.createElement("canvas");
  canvas.width = CELL * 5;
  canvas.height = CELL;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is not available");

  const discCenter = CELL / 2;
  ctx.beginPath();
  ctx.arc(discCenter, discCenter, DISC_SIZE / 2 - 1, 0, Math.PI * 2);
  ctx.fillStyle = "#111318";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(discCenter, discCenter, DISC_SIZE / 2 - 5, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(discCenter - 4, discCenter - 4, 4, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.65)";
  ctx.fill();

  const ringCenter = CELL + CELL / 2;
  ctx.beginPath();
  ctx.arc(ringCenter, CELL / 2, CELL / 2 - 6, 0, Math.PI * 2);
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();

  const glowCenter = CELL * 2 + CELL / 2;
  const gradient = ctx.createRadialGradient(glowCenter, CELL / 2, 0, glowCenter, CELL / 2, CELL / 2);
  gradient.addColorStop(0, "rgba(255,255,255,0.9)");
  gradient.addColorStop(0.45, "rgba(255,255,255,0.35)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(CELL * 2, 0, CELL, CELL);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(CELL * 3 + CELL / 2 - 1, 8, 2, CELL - 16);

  ctx.beginPath();
  ctx.arc(CELL * 4 + CELL / 2, CELL / 2, 6, 0, Math.PI * 2);
  ctx.fill();

  const source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: "linear" });
  const frame = (index: number) => new Texture({ source, frame: new Rectangle(index * CELL, 0, CELL, CELL) });
  const discFrame = new Texture({
    source,
    frame: new Rectangle(discCenter - DISC_SIZE / 2, discCenter - DISC_SIZE / 2, DISC_SIZE, DISC_SIZE),
  });
  const humans = createHumanTextures();
  return {
    disc: discFrame,
    human: humans.human,
    humanStep: humans.humanStep,
    ring: frame(1),
    glow: frame(2),
    streak: frame(3),
    flake: frame(4),
    destroy() {
      source.destroy();
      humans.source.destroy();
    },
  };
}

import { useEffect, useRef } from "react";
import { FALLBACK_CITIZEN_COLOR, OCCUPATION_COLORS, TILE_STYLES, UNKNOWN_TILE_STYLE } from "../map/palette";
import type { Frame } from "../sim/types";

const SCALE = 3;
const BUILDING_COLOR = 0x2b1d14;

function writePixel(data: Uint8ClampedArray, index: number, color: number): void {
  data[index] = (color >> 16) & 0xff;
  data[index + 1] = (color >> 8) & 0xff;
  data[index + 2] = color & 0xff;
  data[index + 3] = 255;
}

function fillCell(data: Uint8ClampedArray, imageWidth: number, x: number, y: number, size: number, color: number): void {
  for (let dy = 0; dy < size; dy += 1) {
    for (let dx = 0; dx < size; dx += 1) {
      const px = x + dx;
      const py = y + dy;
      if (px < 0 || py < 0 || px >= imageWidth) continue;
      writePixel(data, (py * imageWidth + px) * 4, color);
    }
  }
}

interface MinimapProps {
  width: number;
  height: number;
  tiles: readonly number[];
  frame: Frame;
  label: string;
}

export function Minimap({ width, height, tiles, frame, label }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const imageWidth = width * SCALE;
    const imageHeight = height * SCALE;
    const image = context.createImageData(imageWidth, imageHeight);
    const data = image.data;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const kind = tiles[y * width + x] ?? 0;
        const color = (TILE_STYLES[kind] ?? UNKNOWN_TILE_STYLE).base;
        fillCell(data, imageWidth, x * SCALE, y * SCALE, SCALE, color);
      }
    }
    for (const building of frame.buildings) {
      fillCell(data, imageWidth, building.x * SCALE, building.y * SCALE, SCALE, BUILDING_COLOR);
    }
    for (const citizen of frame.citizens) {
      const color = OCCUPATION_COLORS[citizen.occupation] ?? FALLBACK_CITIZEN_COLOR;
      fillCell(data, imageWidth, citizen.x * SCALE, citizen.y * SCALE + 1, 2, color);
    }
    if (imageHeight > 0) context.putImageData(image, 0, 0);
  }, [width, height, tiles, frame]);

  return (
    <canvas
      ref={canvasRef}
      className="fork-minimap"
      width={width * SCALE}
      height={height * SCALE}
      role="img"
      aria-label={label}
    />
  );
}

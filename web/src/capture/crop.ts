export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  scale: number;
  outWidth: number;
  outHeight: number;
}

export const VERTICAL_OUTPUT = { width: 1080, height: 1920 } as const;
export const MAX_RECORD_WIDTH = 1920;

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

function even(value: number): number {
  const rounded = Math.max(2, Math.round(value));
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

export function verticalCrop(
  canvasWidth: number,
  canvasHeight: number,
  centerX: number = canvasWidth / 2,
  centerY: number = canvasHeight / 2,
  outWidth: number = VERTICAL_OUTPUT.width,
  outHeight: number = VERTICAL_OUTPUT.height,
): CropRect {
  const width = Math.max(1, canvasWidth);
  const height = Math.max(1, canvasHeight);
  const aspect = outWidth / outHeight;
  let sh = height;
  let sw = sh * aspect;
  if (sw > width) {
    sw = width;
    sh = sw / aspect;
  }
  const sx = clamp(centerX - sw / 2, 0, width - sw);
  const sy = clamp(centerY - sh / 2, 0, height - sh);
  return { sx, sy, sw, sh, scale: outWidth / sw, outWidth, outHeight };
}

export function fullFrame(canvasWidth: number, canvasHeight: number, maxWidth: number = Number.POSITIVE_INFINITY): CropRect {
  const width = Math.max(1, canvasWidth);
  const height = Math.max(1, canvasHeight);
  const scale = Math.min(1, maxWidth / width);
  const outWidth = even(width * scale);
  const outHeight = even(height * scale);
  return { sx: 0, sy: 0, sw: width, sh: height, scale: outWidth / width, outWidth, outHeight };
}

export function projectPoint(point: { x: number; y: number }, pixelRatio: number, crop: CropRect): { x: number; y: number } | null {
  const x = (point.x * pixelRatio - crop.sx) * crop.scale;
  const y = (point.y * pixelRatio - crop.sy) * crop.scale;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (x < 0 || y < 0 || x > crop.outWidth || y > crop.outHeight) return null;
  return { x, y };
}

export const MIME_CANDIDATES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"] as const;

export function pickMimeType(isSupported: (type: string) => boolean): string | null {
  return MIME_CANDIDATES.find((type) => isSupported(type)) ?? null;
}

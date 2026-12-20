import { fileStem } from "../broadcast/facts";
import { captureLayout } from "../broadcast/layout";
import { useDirectorStore } from "../director/directorStore";
import { mapApi } from "../map/mapApi";
import { useCivStore } from "../store";
import { composeOverlay, currentScene } from "./compose";
import { fullFrame, projectPoint, verticalCrop, VERTICAL_OUTPUT, type CropRect } from "./crop";

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function captureCrop(canvas: HTMLCanvasElement, vertical: boolean, maxWidth?: number): CropRect {
  if (vertical) return verticalCrop(canvas.width, canvas.height, canvas.width / 2, canvas.height / 2, VERTICAL_OUTPUT.width, VERTICAL_OUTPUT.height);
  return fullFrame(canvas.width, canvas.height, maxWidth);
}

export function drawComposite(target: CanvasRenderingContext2D, source: HTMLCanvasElement, crop: CropRect, vertical: boolean): void {
  const screen = mapApi.viewSize();
  const pixelRatio = source.width / Math.max(1, screen.width);
  target.fillStyle = "#0b1220";
  target.fillRect(0, 0, crop.outWidth, crop.outHeight);
  target.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.outWidth, crop.outHeight);
  const preset = useDirectorStore.getState().overlay;
  const layout = captureLayout(preset, { width: crop.outWidth, height: crop.outHeight }, vertical, screen);
  composeOverlay(target, currentScene(layout, (point) => projectPoint(point, pixelRatio, crop)));
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

export async function takeSnapshot(vertical: boolean): Promise<boolean> {
  const output = document.createElement("canvas");
  let ready = false;
  const captured = mapApi.captureFrame((source) => {
    const crop = captureCrop(source, vertical);
    output.width = crop.outWidth;
    output.height = crop.outHeight;
    const ctx = output.getContext("2d");
    if (!ctx) return;
    drawComposite(ctx, source, crop, vertical);
    ready = true;
  });
  if (!captured || !ready) {
    useCivStore.getState().pushNotice("The map is not on screen, so there is nothing to photograph.", "calm");
    return false;
  }
  const blob = await toBlob(output);
  if (!blob) {
    useCivStore.getState().pushNotice("This browser could not turn the map into a picture.");
    return false;
  }
  const state = useCivStore.getState();
  downloadBlob(blob, `${fileStem(state.mode, state.seed, state.frame)}${vertical ? "-9x16" : ""}.png`);
  return true;
}

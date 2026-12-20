import { pickMimeType } from "./crop";
import { RECORD_BITRATE, RECORD_FPS } from "./recorder";

export interface CanvasRecording {
  done: Promise<Blob>;
  cancel(): void;
}

export class RecordingCancelled extends Error {
  constructor() {
    super("Recording cancelled.");
    this.name = "RecordingCancelled";
  }
}

export function canvasRecordingSupport(): string | null {
  if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement === "undefined") return null;
  if (typeof HTMLCanvasElement.prototype.captureStream !== "function") return null;
  return pickMimeType((type) => MediaRecorder.isTypeSupported(type));
}

export function recordCanvas(canvas: HTMLCanvasElement, durationMs: number, draw: (elapsedMs: number) => void, onProgress?: (fraction: number) => void): CanvasRecording {
  const mimeType = canvasRecordingSupport();
  if (!mimeType) {
    return {
      done: Promise.reject(new Error("This browser cannot record a canvas (no MediaRecorder with WebM).")),
      cancel: () => undefined,
    };
  }
  draw(0);
  const stream = canvas.captureStream(RECORD_FPS);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: RECORD_BITRATE });
  const chunks: Blob[] = [];
  let raf = 0;
  let cancelled = false;
  let startedAt = 0;
  const stopTracks = () => {
    cancelAnimationFrame(raf);
    for (const track of stream.getTracks()) track.stop();
  };
  const done = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onerror = () => {
      stopTracks();
      reject(new Error("The browser stopped the recording."));
    };
    recorder.onstop = () => {
      stopTracks();
      if (cancelled) reject(new RecordingCancelled());
      else if (chunks.length === 0) reject(new Error("The recording came out empty."));
      else resolve(new Blob(chunks, { type: "video/webm" }));
    };
  });
  const tick = (now: number) => {
    if (cancelled) return;
    const elapsed = now - startedAt;
    if (elapsed >= durationMs) {
      draw(durationMs);
      onProgress?.(1);
      if (recorder.state !== "inactive") recorder.stop();
      return;
    }
    draw(elapsed);
    onProgress?.(elapsed / durationMs);
    raf = requestAnimationFrame(tick);
  };
  recorder.start(1000);
  startedAt = performance.now();
  raf = requestAnimationFrame(tick);
  return {
    done,
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      if (recorder.state !== "inactive") recorder.stop();
      else stopTracks();
    },
  };
}

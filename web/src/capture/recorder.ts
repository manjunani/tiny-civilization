import { fileStem } from "../broadcast/facts";
import { useDirectorStore } from "../director/directorStore";
import { mapApi } from "../map/mapApi";
import { useCivStore } from "../store";
import { MAX_RECORD_WIDTH, pickMimeType } from "./crop";
import { captureCrop, downloadBlob, drawComposite } from "./snapshot";

export const RECORD_FPS = 30;
export const RECORD_BITRATE = 8_000_000;

interface Session {
  recorder: MediaRecorder;
  stream: MediaStream;
  raf: number;
  stopAt: number;
  chunks: Blob[];
  mimeType: string;
}

let session: Session | null = null;

function supported(): string | null {
  if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function") return null;
  return pickMimeType((type) => MediaRecorder.isTypeSupported(type));
}

export function isRecording(): boolean {
  return session !== null;
}

function finish(current: Session): void {
  cancelAnimationFrame(current.raf);
  for (const track of current.stream.getTracks()) track.stop();
  useDirectorStore.getState().setRecording(null);
  if (session === current) session = null;
}

export function stopRecording(): void {
  const current = session;
  if (!current) return;
  if (current.recorder.state !== "inactive") current.recorder.stop();
  else finish(current);
}

export function startRecording(seconds: 30 | 60): boolean {
  if (session) return false;
  const mimeType = supported();
  if (!mimeType) {
    useCivStore.getState().pushNotice("This browser cannot record the canvas (no MediaRecorder with WebM). Snapshots still work.");
    return false;
  }
  const vertical = useDirectorStore.getState().overlay === "9:16";
  const composite = document.createElement("canvas");
  const ctx = composite.getContext("2d");
  if (!ctx) {
    useCivStore.getState().pushNotice("This browser could not open a canvas to record into.");
    return false;
  }
  const sized = mapApi.captureFrame((source) => {
    const crop = captureCrop(source, vertical, MAX_RECORD_WIDTH);
    composite.width = crop.outWidth;
    composite.height = crop.outHeight;
    drawComposite(ctx, source, crop, vertical);
  });
  if (!sized) {
    useCivStore.getState().pushNotice("The map is not on screen, so there is nothing to record.", "calm");
    return false;
  }
  const stream = composite.captureStream(RECORD_FPS);
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: RECORD_BITRATE });
  } catch (error) {
    for (const track of stream.getTracks()) track.stop();
    useCivStore.getState().pushNotice(`Recording could not start: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
  const startedAt = performance.now();
  const current: Session = { recorder, stream, raf: 0, stopAt: startedAt + seconds * 1000, chunks: [], mimeType };
  session = current;
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) current.chunks.push(event.data);
  };
  recorder.onstop = () => {
    finish(current);
    if (current.chunks.length === 0) {
      useCivStore.getState().pushNotice("The recording came out empty.");
      return;
    }
    const state = useCivStore.getState();
    downloadBlob(new Blob(current.chunks, { type: "video/webm" }), `${fileStem(state.mode, state.seed, state.frame)}${vertical ? "-9x16" : ""}.webm`);
  };
  const width = composite.width;
  const height = composite.height;
  const tick = (now: number) => {
    if (session !== current) return;
    if (now >= current.stopAt) {
      stopRecording();
      return;
    }
    mapApi.captureFrame((source) => {
      const crop = captureCrop(source, vertical, MAX_RECORD_WIDTH);
      if (crop.outWidth !== width || crop.outHeight !== height) {
        const scaled = { ...crop, outWidth: width, outHeight: height, scale: crop.scale * (width / crop.outWidth) };
        drawComposite(ctx, source, scaled, vertical);
        return;
      }
      drawComposite(ctx, source, crop, vertical);
    });
    current.raf = requestAnimationFrame(tick);
  };
  recorder.start(1000);
  useDirectorStore.getState().setRecording({ startedAt: Date.now(), seconds });
  current.raf = requestAnimationFrame(tick);
  return true;
}

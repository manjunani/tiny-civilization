import { fileStem } from "../broadcast/facts";
import { canvasRecordingSupport, recordCanvas, RecordingCancelled, type CanvasRecording } from "../capture/canvasRecorder";
import { downloadBlob } from "../capture/snapshot";
import { sim, TICKS_PER_YEAR, worldConfig } from "../sim/controller";
import { parseReplayFragment } from "../sim/replay";
import type { CivEvent } from "../sim/types";
import { useCivStore } from "../store";
import { yearOfTick } from "../story/chronicleText";
import { MAX_MOMENTS, pickHighlights, reelWindow, type Highlight } from "./highlights";
import { REEL_LEAD_TICKS, REEL_STEP_TICKS, REEL_TAIL_TICKS, type ReelReply, type ReelRequest, type ReelTerrain } from "./reelContract";
import { ReelPainter, REEL_HEIGHT, REEL_WIDTH, type ReelMoment, type ReelStory } from "./reelRender";
import { toyboxRing } from "./runtime";
import type { ReelClip } from "./snapshots";
import { IDLE_REEL, useToyboxStore } from "./toyboxStore";

class ReelCancelled extends Error {
  constructor() {
    super("Reel cancelled.");
    this.name = "ReelCancelled";
  }
}

let worker: Worker | null = null;
let recording: CanvasRecording | null = null;
let rejectPending: ((error: Error) => void) | null = null;
let runCounter = 0;
let activeRun = 0;

function setReel(update: Parameters<ReturnType<typeof useToyboxStore.getState>["setReel"]>[0]): void {
  useToyboxStore.getState().setReel(update);
}

function stopWorker(): void {
  worker?.terminate();
  worker = null;
}

function throttledProgress(phase: "simulating" | "recording"): (fraction: number) => void {
  let last = -1;
  return (fraction) => {
    if (fraction < 1 && fraction - last < 0.01) return;
    last = fraction;
    setReel({ phase, fraction });
  };
}

interface Resimulated {
  terrain: ReelTerrain;
  clips: (ReelClip | null)[];
}

function resimulate(runId: number, request: ReelRequest): Promise<Resimulated> {
  stopWorker();
  const created = new Worker(new URL("./reel.worker.ts", import.meta.url), { type: "module", name: "civ-reel" });
  worker = created;
  const progress = throttledProgress("simulating");
  return new Promise<Resimulated>((resolve, reject) => {
    rejectPending = reject;
    created.onmessage = (event: MessageEvent<ReelReply>) => {
      const reply = event.data;
      if (reply.runId !== runId) return;
      if (reply.type === "progress") progress(reply.fraction);
      else if (reply.type === "error") reject(new Error(reply.message));
      else resolve({ terrain: reply.terrain, clips: reply.clips });
    };
    created.onerror = (event: ErrorEvent) => reject(new Error(`The reel worker crashed: ${event.message || "unknown error"}`));
    created.postMessage(request);
  }).finally(() => {
    rejectPending = null;
    stopWorker();
  });
}

function zip(highlights: readonly Highlight[], clips: readonly (ReelClip | null)[]): ReelMoment[] {
  const moments: ReelMoment[] = [];
  highlights.forEach((highlight, index) => {
    const clip = clips[index];
    if (clip && clip.frames.length > 0) moments.push({ event: highlight.event, clip });
  });
  return moments;
}

async function localMoments(runId: number, events: readonly CivEvent[], fromTick: number, toTick: number, worldWidth: number | null): Promise<{ moments: ReelMoment[]; terrain: ReelTerrain | null }> {
  const highlights = pickHighlights(events, { fromTick, toTick }, MAX_MOMENTS, worldWidth);
  if (highlights.length === 0) return { moments: [], terrain: null };
  let link: ReturnType<typeof parseReplayFragment>;
  try {
    link = parseReplayFragment(new URL(await sim.shareLink()).hash);
  } catch (error) {
    throw new Error(`The reel replays this world from its seed, but its command log could not be read: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!link) throw new Error("The reel replays this world from its seed, but the world returned no command log.");
  if (activeRun !== runId) throw new ReelCancelled();
  setReel({ phase: "simulating", fraction: 0 });
  const result = await resimulate(runId, {
    type: "reel",
    runId,
    config: worldConfig(link.seed, link.settings),
    log: link.log,
    moments: highlights.map((highlight) => highlight.event.tick),
  });
  return { moments: zip(highlights, result.clips), terrain: result.terrain };
}

function liveMoments(events: readonly CivEvent[], fromTick: number, toTick: number, worldWidth: number | null): ReelMoment[] {
  const ring = toyboxRing();
  const span = ring.span();
  if (!span) throw new Error("Nothing has been recorded from the shared world yet. Watch for a little while, then try again.");
  const highlights = pickHighlights(events, { fromTick: Math.max(fromTick, span.fromTick), toTick: Math.min(toTick, span.toTick) }, MAX_MOMENTS, worldWidth);
  const tolerance = Math.max(60, REEL_STEP_TICKS * 10);
  return zip(
    highlights,
    highlights.map((highlight) => ring.clip(highlight.event.tick, REEL_LEAD_TICKS, REEL_TAIL_TICKS, tolerance)),
  );
}

function storyText(moments: readonly ReelMoment[], mode: "local" | "live", seed: number, place: string): Pick<ReelStory, "heading" | "years" | "world"> {
  const first = moments[0] as ReelMoment;
  const last = moments[moments.length - 1] as ReelMoment;
  const firstEra = first.clip.frames[0]?.era ?? "Stone";
  const lastEra = last.clip.frames[last.clip.frames.length - 1]?.era ?? firstEra;
  const fromYear = yearOfTick(first.event.tick);
  const toYear = yearOfTick(last.event.tick);
  return {
    heading: firstEra === lastEra ? `The ${firstEra} era` : `From the ${firstEra} to the ${lastEra} era`,
    years: fromYear === toYear ? `Year ${fromYear}` : `Years ${fromYear} to ${toYear}`,
    world: mode === "live" ? "The shared world" : `Seed ${seed} · ${place}`,
  };
}

export function cancelReel(): void {
  activeRun = 0;
  stopWorker();
  rejectPending?.(new ReelCancelled());
  rejectPending = null;
  recording?.cancel();
  recording = null;
  setReel(IDLE_REEL);
}

export async function makeReel(years: number): Promise<void> {
  cancelReel();
  const runId = ++runCounter;
  activeRun = runId;
  setReel({ phase: "preparing", fraction: 0, message: null, canvas: null });
  try {
    const civ = useCivStore.getState();
    if (civ.origin.active) throw new Error("Reels cut between civilization events; Origin mode has none.");
    if (!civ.frame || !civ.terrain) throw new Error("No world is running yet.");
    if (!canvasRecordingSupport()) throw new Error("This browser cannot record video (no MediaRecorder with WebM). Try a Chromium or Firefox browser.");
    const wrap = civ.terrain.map === "Earth";
    const window = reelWindow(civ.events, civ.frame.tick, years, TICKS_PER_YEAR);
    const worldWidth = wrap ? civ.terrain.width : null;
    let moments: ReelMoment[];
    let size = { width: civ.terrain.width, height: civ.terrain.height, wrap };
    if (civ.mode === "live") {
      moments = liveMoments(civ.events, window.fromTick, window.toTick, worldWidth);
      const ringSize = toyboxRing().dimensions();
      if (ringSize.width > 0) size = { ...size, width: ringSize.width, height: ringSize.height };
    } else {
      const local = await localMoments(runId, civ.events, window.fromTick, window.toTick, worldWidth);
      moments = local.moments;
      if (local.terrain) size = { width: local.terrain.width, height: local.terrain.height, wrap: local.terrain.map === "Earth" };
    }
    if (activeRun !== runId) return;
    if (moments.length === 0) throw new Error(`Nothing dramatic happened in the last ${years} ${years === 1 ? "year" : "years"} that this tab still remembers. Try more years, or let the world run.`);
    const place = civ.worldSettings.map === "Earth" ? (civ.worldSettings.start ?? "Earth") : "Island";
    const story: ReelStory = { ...size, moments, ...storyText(moments, civ.mode, civ.seed, place) };
    const canvas = document.createElement("canvas");
    canvas.width = REEL_WIDTH;
    canvas.height = REEL_HEIGHT;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser could not open a canvas to draw the reel.");
    await document.fonts?.ready.catch(() => undefined);
    const painter = new ReelPainter(ctx, story);
    setReel({ phase: "recording", fraction: 0, canvas });
    recording = recordCanvas(canvas, painter.duration(), (t) => painter.draw(t), throttledProgress("recording"));
    const blob = await recording.done;
    recording = null;
    if (activeRun !== runId) return;
    const state = useCivStore.getState();
    downloadBlob(blob, `${fileStem(state.mode, state.seed, state.frame)}-reel-9x16.webm`);
    setReel({ phase: "done", fraction: 1, message: `Saved a ${moments.length}-moment reel to your downloads.`, canvas: null });
  } catch (error) {
    if (error instanceof ReelCancelled || error instanceof RecordingCancelled || activeRun !== runId) return;
    stopWorker();
    setReel({ phase: "error", fraction: 0, message: error instanceof Error ? error.message : String(error), canvas: null });
  }
}

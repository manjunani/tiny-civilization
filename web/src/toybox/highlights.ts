import { kindPreference } from "../director/core";
import { dramaTag, eventDrama, isAgentEvent } from "../director/drama";
import { hasLocation } from "../sim/eventTiers";
import type { CivEvent } from "../sim/types";

export const REEL_MS = 30_000;
export const TITLE_MS = 3_000;
export const OUTRO_MS = 1_800;
export const CUT_MS = 800;
export const MAX_MOMENTS = 6;
export const MOMENT_GAP_TICKS = 180;
export const MOMENT_GAP_TILES = 10;
export const KIND_REPEAT_PENALTY = 0.6;
export const MAX_REEL_YEARS = 50;
export const HOLD_PUSH = 0.1;
export const CUT_DIP = 0.4;

export interface Highlight {
  event: CivEvent;
  score: number;
}

export interface ReelWindow {
  fromTick: number;
  toTick: number;
  coveredFromTick: number | null;
}

export function highlightScore(event: CivEvent): number {
  const drama = eventDrama(event);
  if (!(drama > 0)) return 0;
  return drama * kindPreference(String(event.kind), isAgentEvent(event), dramaTag(event));
}

export function reelWindow(events: readonly CivEvent[], nowTick: number, years: number, ticksPerYear: number): ReelWindow {
  const span = Math.max(1, Math.min(MAX_REEL_YEARS, Math.floor(years))) * Math.max(1, ticksPerYear);
  let oldest: number | null = null;
  for (const event of events) if (Number.isFinite(event.tick) && (oldest === null || event.tick < oldest)) oldest = event.tick;
  return { fromTick: Math.max(0, nowTick - span), toTick: Math.max(0, nowTick), coveredFromTick: oldest };
}

export function wrappedDelta(from: number, to: number, width: number | null): number {
  const raw = to - from;
  if (!width || width <= 0) return raw;
  return ((((raw + width / 2) % width) + width) % width) - width / 2;
}

function tooClose(a: CivEvent, b: CivEvent, worldWidth: number | null): boolean {
  if (Math.abs(a.tick - b.tick) >= MOMENT_GAP_TICKS) return false;
  const dx = wrappedDelta(a.x, b.x, worldWidth);
  const dy = b.y - a.y;
  return dx * dx + dy * dy < MOMENT_GAP_TILES * MOMENT_GAP_TILES;
}

export function pickHighlights(
  events: readonly CivEvent[],
  window: Pick<ReelWindow, "fromTick" | "toTick">,
  count: number = MAX_MOMENTS,
  worldWidth: number | null = null,
): Highlight[] {
  const seen = new Set<number>();
  const candidates: Highlight[] = [];
  for (const event of events) {
    if (seen.has(event.id) || event.tick < window.fromTick || event.tick > window.toTick || !hasLocation(event)) continue;
    seen.add(event.id);
    const score = highlightScore(event);
    if (score > 0) candidates.push({ event, score });
  }
  const picked: Highlight[] = [];
  const kindUses = new Map<string, number>();
  const limit = Math.max(0, Math.floor(count));
  while (picked.length < limit) {
    let best: Highlight | null = null;
    let bestValue = 0;
    for (const candidate of candidates) {
      if (picked.some((entry) => entry.event.id === candidate.event.id || tooClose(entry.event, candidate.event, worldWidth))) continue;
      const value = candidate.score * Math.pow(KIND_REPEAT_PENALTY, kindUses.get(String(candidate.event.kind)) ?? 0);
      if (value > bestValue || (best !== null && value === bestValue && candidate.event.id < best.event.id)) {
        best = candidate;
        bestValue = value;
      }
    }
    if (!best) break;
    picked.push(best);
    const kind = String(best.event.kind);
    kindUses.set(kind, (kindUses.get(kind) ?? 0) + 1);
  }
  return picked.sort((a, b) => a.event.tick - b.event.tick || a.event.id - b.event.id);
}

export type Segment =
  | { kind: "title"; start: number; end: number }
  | { kind: "moment"; start: number; end: number; index: number }
  | { kind: "outro"; start: number; end: number };

export function buildTimeline(moments: number, totalMs: number = REEL_MS): Segment[] {
  const count = Math.max(0, Math.floor(moments));
  const title: Segment = { kind: "title", start: 0, end: TITLE_MS };
  if (count === 0) return [title, { kind: "outro", start: TITLE_MS, end: totalMs }];
  const body = totalMs - TITLE_MS - OUTRO_MS;
  const each = body / count;
  const segments: Segment[] = [title];
  for (let index = 0; index < count; index += 1) {
    const start = TITLE_MS + index * each;
    const end = index === count - 1 ? TITLE_MS + body : TITLE_MS + (index + 1) * each;
    segments.push({ kind: "moment", start, end, index });
  }
  segments.push({ kind: "outro", start: TITLE_MS + body, end: totalMs });
  return segments;
}

export interface SegmentAt {
  segment: Segment;
  local: number;
  progress: number;
}

export function segmentAt(timeline: readonly Segment[], t: number): SegmentAt {
  const last = timeline[timeline.length - 1] as Segment;
  const clamped = Math.max(0, Math.min(t, last.end));
  const segment = timeline.find((entry) => clamped >= entry.start && clamped < entry.end) ?? last;
  const length = Math.max(1, segment.end - segment.start);
  const local = clamped - segment.start;
  return { segment, local, progress: Math.min(1, Math.max(0, local / length)) };
}

export function easeInOutCubic(p: number): number {
  const x = Math.min(1, Math.max(0, p));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export interface Shot {
  x: number;
  y: number;
  tilePx: number;
}

export interface CameraPlan {
  overview: Shot;
  targets: readonly Shot[];
  worldWidth: number | null;
}

function wrapX(x: number, width: number | null): number {
  if (!width || width <= 0) return x;
  return ((x % width) + width) % width;
}

function blend(from: Shot, to: Shot, p: number, width: number | null, dip: number): Shot {
  const eased = easeInOutCubic(p);
  const x = wrapX(from.x + wrappedDelta(from.x, to.x, width) * eased, width);
  const y = from.y + (to.y - from.y) * eased;
  const base = Math.exp(Math.log(Math.max(0.01, from.tilePx)) * (1 - eased) + Math.log(Math.max(0.01, to.tilePx)) * eased);
  return { x, y, tilePx: base * (1 - dip * Math.sin(Math.PI * eased)) };
}

function heldShot(shot: Shot): Shot {
  return { ...shot, tilePx: shot.tilePx * (1 + HOLD_PUSH) };
}

export function cameraAt(timeline: readonly Segment[], t: number, plan: CameraPlan): Shot {
  const { segment, local, progress } = segmentAt(timeline, t);
  if (segment.kind === "title") return { ...plan.overview, tilePx: plan.overview.tilePx * (1 + 0.06 * progress) };
  if (segment.kind === "outro") {
    const last = plan.targets[plan.targets.length - 1];
    if (!last) return plan.overview;
    return blend(heldShot(last), plan.overview, progress, plan.worldWidth, 0);
  }
  const target = plan.targets[segment.index] ?? plan.overview;
  const previous = segment.index === 0 ? { ...plan.overview, tilePx: plan.overview.tilePx * 1.06 } : heldShot(plan.targets[segment.index - 1] ?? plan.overview);
  const cut = Math.min(CUT_MS, (segment.end - segment.start) / 2);
  if (local < cut) return blend(previous, target, local / cut, plan.worldWidth, CUT_DIP);
  const hold = (local - cut) / Math.max(1, segment.end - segment.start - cut);
  return { ...target, tilePx: target.tilePx * (1 + HOLD_PUSH * easeInOutCubic(hold)) };
}

export function inCut(timeline: readonly Segment[], t: number): number {
  const { segment, local } = segmentAt(timeline, t);
  if (segment.kind !== "moment") return 0;
  const cut = Math.min(CUT_MS, (segment.end - segment.start) / 2);
  return local < cut ? Math.sin(Math.PI * (local / cut)) : 0;
}

export interface FramePick {
  a: number;
  b: number;
  f: number;
}

export function framePick(count: number, progress: number): FramePick {
  if (count <= 1) return { a: 0, b: 0, f: 0 };
  const position = Math.min(1, Math.max(0, progress)) * (count - 1);
  const a = Math.min(count - 1, Math.floor(position));
  const b = Math.min(count - 1, a + 1);
  return { a, b, f: position - a };
}

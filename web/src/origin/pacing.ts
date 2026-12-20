import { MILESTONES, milestoneFor, milestoneKey, type MilestoneInfo } from "./milestones";
import { ORIGIN_SPEEDS } from "./slice";
import { ORGANISM_FLAGS, type OriginMilestone } from "./types";

export const NEAR_TRANSITION = 0.85;
export const CALM_ORIGIN_SPEED = 64;
export const SKIP_ORIGIN_SPEED = 2000;
export const SKIP_TICK_BUDGET = 240_000;
export const PACING_CARD_MS = 5000;

const COLONY_TARGET = 20;
const LAND_TARGET = 50;
const MATING_SHARE_TARGET = 0.3;
const PREDATOR_SHARE_TARGET = 0.1;
const SIGNAL_SHARE_TARGET = 0.1;
const UNREACHED_CEILING = 0.99;

export interface PacingFrame {
  count: number;
  flags: ArrayLike<number>;
  tail: { stats: { colonies: number } };
}

export interface StageView {
  key: string;
  name: string;
  test: string;
  reached: boolean;
  tick: number | null;
  partial: number;
}

export interface StageProgress {
  stages: StageView[];
  reached: number;
  total: number;
  next: StageView | null;
  closest: StageView | null;
  value: number;
}

interface FlagCounts {
  land: number;
  mating: number;
  predator: number;
  signalling: number;
  total: number;
}

function countFlags(frame: PacingFrame): FlagCounts {
  const counts: FlagCounts = { land: 0, mating: 0, predator: 0, signalling: 0, total: 0 };
  const limit = Math.min(frame.count, frame.flags.length);
  for (let index = 0; index < limit; index += 1) {
    const flags = frame.flags[index] ?? 0;
    counts.total += 1;
    if (flags & ORGANISM_FLAGS.land) counts.land += 1;
    if (flags & ORGANISM_FLAGS.mating) counts.mating += 1;
    if (flags & ORGANISM_FLAGS.predator) counts.predator += 1;
    if (flags & ORGANISM_FLAGS.signalling) counts.signalling += 1;
  }
  return counts;
}

function ratio(value: number, target: number): number {
  if (!(target > 0) || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(UNREACHED_CEILING, value / target));
}

function share(part: number, total: number): number {
  return total > 0 ? part / total : 0;
}

export function partialFor(key: string, frame: PacingFrame | null): number {
  if (!frame) return 0;
  if (key === "multicellular") return ratio(frame.tail.stats.colonies, COLONY_TARGET);
  const counts = countFlags(frame);
  switch (key) {
    case "land":
      return ratio(counts.land, LAND_TARGET);
    case "sex":
      return ratio(share(counts.mating, counts.total), MATING_SHARE_TARGET);
    case "predation":
      return ratio(share(counts.predator, counts.total), PREDATOR_SHARE_TARGET);
    case "signalling":
      return ratio(share(counts.signalling, counts.total), SIGNAL_SHARE_TARGET);
    default:
      return 0;
  }
}

export function stageProgress(frame: PacingFrame | null, milestones: readonly OriginMilestone[]): StageProgress {
  const stages: StageView[] = MILESTONES.map((entry: MilestoneInfo) => {
    const hit = milestoneFor(milestones, entry.key);
    return {
      key: entry.key,
      name: entry.name,
      test: entry.test,
      reached: hit !== null,
      tick: hit?.tick ?? null,
      partial: hit !== null ? 1 : partialFor(entry.key, frame),
    };
  });
  const reached = stages.filter((stage) => stage.reached).length;
  const open = stages.filter((stage) => !stage.reached);
  const next = open[0] ?? null;
  let closest: StageView | null = null;
  for (const stage of open) if (!closest || stage.partial > closest.partial) closest = stage;
  return { stages, reached, total: stages.length, next, closest, value: reached + (next?.partial ?? 0) };
}

export function nearTransition(partial: number, threshold: number = NEAR_TRANSITION): boolean {
  return partial >= threshold && partial < 1;
}

const SPEED_STEPS: readonly number[] = ORIGIN_SPEEDS.map((entry) => entry.speed);

function nearestIndex(speed: number): number {
  let best = 0;
  for (let index = 1; index < SPEED_STEPS.length; index += 1) {
    const candidate = SPEED_STEPS[index] as number;
    const current = SPEED_STEPS[best] as number;
    if (Math.abs(Math.log(candidate) - Math.log(Math.max(1, speed))) < Math.abs(Math.log(current) - Math.log(Math.max(1, speed)))) best = index;
  }
  return best;
}

export function slower(speed: number): number {
  const index = nearestIndex(speed);
  return SPEED_STEPS[Math.max(0, index - 1)] as number;
}

export function faster(speed: number): number {
  const index = nearestIndex(speed);
  return SPEED_STEPS[Math.min(SPEED_STEPS.length - 1, index + 1)] as number;
}

export interface PassedStage {
  key: string;
  name: string;
  tick: number;
}

export function skipRecap(before: readonly OriginMilestone[], after: readonly OriginMilestone[]): PassedStage[] {
  const known = new Set(before.map((entry) => milestoneKey(entry.kind) ?? entry.kind));
  const passed: PassedStage[] = [];
  for (const entry of after) {
    const key = milestoneKey(entry.kind) ?? entry.kind;
    if (known.has(key)) continue;
    known.add(key);
    const info = MILESTONES.find((milestone) => milestone.key === key);
    passed.push({ key, name: info?.name ?? entry.kind, tick: entry.tick });
  }
  return passed.sort((a, b) => a.tick - b.tick);
}

export interface OwnedSpeed {
  restoreTo: number | null;
  mine: number | null;
}

export const NO_OWNED_SPEED: OwnedSpeed = { restoreTo: null, mine: null };

export function takeSpeed(owned: OwnedSpeed, current: number, next: number): OwnedSpeed {
  return { restoreTo: owned.restoreTo ?? current, mine: next };
}

export function userOverrode(owned: OwnedSpeed, current: number): boolean {
  return owned.mine !== null && current !== owned.mine;
}

export function restoreTarget(owned: OwnedSpeed, current: number): number | null {
  if (owned.restoreTo === null || userOverrode(owned, current)) return null;
  return owned.restoreTo === current ? null : owned.restoreTo;
}

export function showSpeedHint(speed: number, userPickedFaster: boolean): boolean {
  return !userPickedFaster && speed <= CALM_ORIGIN_SPEED;
}

import { TICKS_PER_DAY } from "../../sim/time";
import type { CitizenSummary, Frame } from "../../sim/types";
import {
  TRACE_CHOICES,
  TRACE_LIMIT_DEFAULT,
  TRACE_LIMIT_MAX,
  type StatBucket,
  type TraceOption,
  type TraceQuery,
  type TraceQueryResult,
  type TraceRecord,
  type TraceStats,
  type TraceStatsQuery,
  type TraceWindow,
} from "../contract";
import { mix32, unit } from "./genes";

export const PREVIEW_TRACE_WINDOW_TICKS = 720;
export const SAMPLE_ONE_IN = 8;
const FLIP_FLOP_TICKS = 12;
const BUCKET_TICKS: Record<StatBucket, number> = { Day: TICKS_PER_DAY, Season: 180, Year: 720 };

export interface PreviewTrace {
  all: TraceRecord[];
  sampled: TraceRecord[];
}

function goalText(citizen: CitizenSummary): string | null {
  const goal = citizen.goal;
  if (typeof goal === "string") return goal;
  return typeof goal?.type === "string" ? goal.type : null;
}

const WORK_GOALS = ["Gather", "Chop", "Mine", "Build", "Till", "Harvest"];

function choiceFor(citizen: CitizenSummary, tick: number, hunger: number, energy: number, night: boolean): string {
  const roll = unit(citizen.id, tick, 3);
  if (hunger > 70) return roll < 0.5 ? "WithdrawFood" : roll < 0.8 ? "Eat" : "Forage";
  if (energy < 25 || (night && roll < 0.6)) return roll < 0.85 ? "Rest" : "Shelter";
  if (roll < 0.45) return "Work";
  if (roll < 0.55) return "Deposit";
  if (roll < 0.65) return "Socialise";
  if (roll < 0.72) return citizen.occupation === "Scholar" ? "Research" : "Forage";
  if (roll < 0.8) return "Explore";
  if (roll < 0.97) return "Wander";
  return "Migrate";
}

function reasonFor(citizen: CitizenSummary, tick: number, alarm: boolean): string {
  if (citizen.agent) return "Agent";
  if (alarm) return "NeedInterrupt";
  const roll = unit(citizen.id, tick, 5);
  if (roll < 0.3) return "Committed";
  if (roll < 0.88) return "Rescore";
  if (roll < 0.97) return "Fallback";
  return "Directive";
}

function optionsFor(citizen: CitizenSummary, tick: number, chosen: string, reason: string): TraceOption[] {
  if (reason === "Committed" || reason === "Agent" || reason === "Directive") return [];
  const count = 3 + (mix32(citizen.id, tick, 7) % 4);
  const pool = TRACE_CHOICES.filter((choice) => choice !== chosen);
  const options: TraceOption[] = [{ choice: chosen, score: 120 + (mix32(citizen.id, tick, 8) % 120) }];
  let score = (options[0] as TraceOption).score;
  for (let index = 0; index < count - 1; index += 1) {
    const pick = pool.splice(mix32(citizen.id, tick, 9, index) % pool.length, 1)[0];
    if (!pick) break;
    score = Math.max(0, score - 4 - (mix32(citizen.id, tick, 10, index) % 50));
    options.push({ choice: pick, score });
  }
  return options;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function buildPreviewTrace(frame: Frame | null, pinned: ReadonlySet<number>): PreviewTrace {
  if (!frame) return { all: [], sampled: [] };
  const end = frame.tick;
  const start = Math.max(0, end - PREVIEW_TRACE_WINDOW_TICKS);
  const all: TraceRecord[] = [];
  for (const citizen of frame.citizens) {
    const period = 4 + (mix32(citizen.id, 1) % 6);
    const phase = mix32(citizen.id, 2) % period;
    const history: string[] = [];
    const ticks: number[] = [];
    const firstTick = start + ((phase - (start % period) + period) % period);
    for (let tick = firstTick; tick <= end; tick += period) {
      const hour = tick % TICKS_PER_DAY;
      const night = hour < 5 || hour >= 21;
      const drift = (end - tick) / PREVIEW_TRACE_WINDOW_TICKS;
      const hunger = clamp(Math.round(citizen.hunger + (unit(citizen.id, tick, 11) - 0.5) * 50 * drift), 0, 100);
      const energy = clamp(Math.round(citizen.energy + (unit(citizen.id, tick, 12) - 0.5) * 50 * drift), 0, 100);
      const warmth = clamp(Math.round(70 + unit(citizen.id, tick, 13) * 30), 0, 100);
      const hungerAlarm = hunger > 70;
      const tiredAlarm = energy < 25;
      const coldAlarm = warmth < 75;
      const choice = choiceFor(citizen, tick, hunger, energy, night);
      const reason = reasonFor(citizen, tick, hungerAlarm || tiredAlarm);
      const previous = history[history.length - 1];
      const twoBack = history[history.length - 2];
      const twoBackTick = ticks[ticks.length - 2];
      const switched = previous !== undefined && previous !== choice;
      const flipFlop = switched && twoBack === choice && twoBackTick !== undefined && tick - twoBackTick <= FLIP_FLOP_TICKS;
      history.push(choice);
      ticks.push(tick);
      const goal = choice === "Work" ? (WORK_GOALS[mix32(citizen.id, tick, 14) % WORK_GOALS.length] as string) : goalText(citizen);
      all.push({
        tick,
        citizen: citizen.id,
        name: citizen.name ?? null,
        settlement: citizen.settlement,
        choice,
        reason,
        goal,
        options: optionsFor(citizen, tick, choice, reason),
        hunger,
        energy,
        warmth,
        flags: {
          hunger_alarm: hungerAlarm,
          tired_alarm: tiredAlarm,
          cold_alarm: coldAlarm,
          night,
          adult: citizen.age >= 14,
          carrying_food: unit(citizen.id, tick, 15) < 0.35,
          switch: switched,
          flip_flop: flipFlop,
        },
        target: choice === "Rest" ? null : { x: citizen.x + (mix32(citizen.id, tick, 16) % 9) - 4, y: citizen.y + (mix32(citizen.id, tick, 17) % 9) - 4 },
      });
    }
  }
  all.sort((a, b) => a.tick - b.tick || a.citizen - b.citizen);
  const sampled = all.filter((record) => pinned.has(record.citizen) || mix32(record.citizen, record.tick, 99) % SAMPLE_ONE_IN === 0);
  return { all, sampled };
}

function matches(record: TraceRecord, query: TraceQuery | TraceStatsQuery): boolean {
  if (query.settlement !== undefined) {
    const settlement = record.settlement ?? 0;
    if (settlement !== query.settlement) return false;
  }
  if (query.from !== undefined && record.tick < query.from) return false;
  if (query.to !== undefined && record.tick > query.to) return false;
  return true;
}

export function applyTraceQuery(trace: PreviewTrace, query: TraceQuery): TraceQueryResult {
  const source = query.citizen === undefined ? trace.sampled : trace.all.filter((record) => record.citizen === query.citizen);
  const filtered = source.filter(
    (record) =>
      matches(record, query) &&
      (query.choice === undefined || record.choice === query.choice) &&
      (query.reason === undefined || record.reason === query.reason) &&
      (!query.switches_only || record.flags.switch),
  );
  const ordered = query.oldest_first ? filtered : filtered.slice().reverse();
  const limit = Math.min(TRACE_LIMIT_MAX, Math.max(1, Math.floor(query.limit ?? TRACE_LIMIT_DEFAULT)));
  const offset = Math.max(0, Math.floor(query.offset ?? 0));
  return { total: ordered.length, offset, limit, records: ordered.slice(offset, offset + limit) };
}

function shares(counts: Map<string, number>, total: number): Record<string, number> {
  const result: Record<string, number> = {};
  if (total === 0) return result;
  for (const [key, count] of counts) result[key] = count / total;
  return result;
}

function summarize(records: readonly TraceRecord[], start: number, end: number, citizens: number): TraceWindow {
  const choices = new Map<string, number>();
  const reasons = new Map<string, number>();
  let switches = 0;
  let flips = 0;
  for (const record of records) {
    choices.set(record.choice, (choices.get(record.choice) ?? 0) + 1);
    reasons.set(record.reason, (reasons.get(record.reason) ?? 0) + 1);
    if (record.flags.switch) switches += 1;
    if (record.flags.flip_flop) flips += 1;
  }
  const decisions = records.length;
  return {
    start_tick: start,
    end_tick: end,
    decisions,
    choice_share: shares(choices, decisions),
    reason_mix: shares(reasons, decisions),
    plan_length_hours: decisions === 0 ? null : (citizens * (end - start)) / decisions,
    switch_rate: decisions === 0 ? 0 : switches / decisions,
    flip_flop_rate: decisions === 0 ? 0 : flips / decisions,
  };
}

export function previewTraceStats(trace: PreviewTrace, query: TraceStatsQuery, pinned: readonly number[], now: number): TraceStats {
  const bucket = query.bucket ?? "Season";
  const width = BUCKET_TICKS[bucket];
  const records = trace.all.filter((record) => matches(record, query));
  const from = query.from ?? 0;
  const to = query.to ?? now;
  const citizens = new Set(records.map((record) => record.citizen)).size;
  const windows: TraceWindow[] = [];
  const firstBucket = Math.floor(from / width) * width;
  const byBucket = new Map<number, TraceRecord[]>();
  for (const record of records) {
    const key = Math.floor(record.tick / width) * width;
    const list = byBucket.get(key);
    if (list) list.push(record);
    else byBucket.set(key, [record]);
  }
  for (let start = firstBucket; start <= to; start += width) {
    const list = byBucket.get(start);
    if (!list) continue;
    windows.push(summarize(list, start, Math.min(start + width, to), citizens));
  }
  return {
    bucket_days: Math.max(1, Math.round(width / TICKS_PER_DAY)),
    pinned: pinned.slice(),
    total: summarize(records, from, to, citizens),
    windows,
  };
}

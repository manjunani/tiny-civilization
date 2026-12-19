import type { KPoint } from "./contract";

export const HISTORY_CAP = 512;
export const TIMELINE_MIN_YEAR = 1;

const UNITS: readonly { size: number; name: string }[] = [
  { size: 1e9, name: "billion" },
  { size: 1e6, name: "million" },
  { size: 1e3, name: "thousand" },
];

export function formatYears(years: number, bare = false): string {
  if (!Number.isFinite(years) || years < 0) return bare ? "0" : "0 years";
  for (const unit of UNITS) {
    if (years >= unit.size) {
      const value = years / unit.size;
      const shown = value >= 100 ? value.toFixed(0) : value.toFixed(1);
      return bare ? `${shown} ${unit.name}` : `${shown} ${unit.name} years`;
    }
  }
  const whole = Math.floor(years);
  if (bare) return String(whole);
  return `${whole} year${whole === 1 ? "" : "s"}`;
}

export interface LogDomain {
  min: number;
  max: number;
}

export function timelineDomain(points: readonly KPoint[], extraYears: readonly number[] = []): LogDomain {
  let max = 100;
  for (const point of points) max = Math.max(max, point.year);
  for (const year of extraYears) max = Math.max(max, year);
  return { min: TIMELINE_MIN_YEAR, max: 10 ** Math.ceil(Math.log10(max)) };
}

export function logX(year: number, domain: LogDomain, width: number): number {
  const lo = Math.log10(domain.min);
  const hi = Math.log10(Math.max(domain.min * 10, domain.max));
  const value = Math.log10(Math.max(domain.min, year));
  return ((value - lo) / (hi - lo)) * width;
}

export function decadeTicks(domain: LogDomain): number[] {
  const ticks: number[] = [];
  const first = Math.ceil(Math.log10(domain.min));
  const last = Math.floor(Math.log10(domain.max));
  const stride = Math.max(1, Math.ceil((last - first + 1) / 8));
  for (let power = first; power <= last; power += stride) ticks.push(10 ** power);
  return ticks;
}

function thin(history: readonly KPoint[], cap: number): KPoint[] {
  if (history.length <= cap) return history.slice();
  const first = history[0] as KPoint;
  const last = history[history.length - 1] as KPoint;
  const lo = Math.log10(Math.max(TIMELINE_MIN_YEAR, first.year));
  const hi = Math.log10(Math.max(TIMELINE_MIN_YEAR * 10, last.year));
  const buckets = new Map<number, KPoint>();
  for (const point of history) {
    const bucket = Math.floor(((Math.log10(Math.max(TIMELINE_MIN_YEAR, point.year)) - lo) / Math.max(1e-9, hi - lo)) * (cap - 1));
    buckets.set(bucket, point);
  }
  const result = Array.from(buckets.values());
  if (result[0] !== first) result.unshift(first);
  return result;
}

export function appendHistory(history: readonly KPoint[], point: KPoint, cap: number = HISTORY_CAP): KPoint[] {
  if (!Number.isFinite(point.year) || !Number.isFinite(point.milli)) return history as KPoint[];
  const last = history[history.length - 1];
  if (last && point.year < last.year) return [point];
  if (last && last.milli === point.milli && point.year <= last.year * 1.01 + 0.01) return history as KPoint[];
  if (last && last.year === point.year) return history.slice(0, -1).concat(point);
  return thin(history.concat(point), cap);
}

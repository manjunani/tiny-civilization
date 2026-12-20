import type { Season, Speed } from "./types";

export type PlaySpeed = Exclude<Speed, 0>;

export interface NamedSpeed {
  speed: PlaySpeed;
  name: string;
  hint: string;
}

export const NAMED_SPEEDS: readonly NamedSpeed[] = [
  { speed: 1, name: "Live", hint: "1 hour a second: watch every step" },
  { speed: 16, name: "Days", hint: "16 hours a second: days roll by" },
  { speed: 64, name: "Years", hint: "64 hours a second: seasons turn" },
  { speed: 256, name: "Ages", hint: "256 hours a second: eras pass" },
];

export const LIVE_SPEED: PlaySpeed = 1;
export const DEFAULT_SPEED: PlaySpeed = 16;
export const TICKS_PER_DAY = 24;
export const DAY_NIGHT_MAX_SPEED = 4;

export function speedName(speed: number): string {
  const named = NAMED_SPEEDS.find((entry) => entry.speed === speed);
  return named ? named.name : `${speed}x`;
}

export function speedForKey(key: string): PlaySpeed | null {
  const index = Number.parseInt(key, 10);
  if (!Number.isInteger(index) || String(index) !== key) return null;
  return NAMED_SPEEDS[index - 1]?.speed ?? null;
}

export function nearestNamedSpeed(speed: number): PlaySpeed {
  let best = NAMED_SPEEDS[0] as NamedSpeed;
  for (const entry of NAMED_SPEEDS) {
    if (Math.abs(Math.log2(entry.speed) - Math.log2(Math.max(1, speed))) < Math.abs(Math.log2(best.speed) - Math.log2(Math.max(1, speed)))) {
      best = entry;
    }
  }
  return best.speed;
}

export function dateInWords(season: string | null | undefined, year: number | null | undefined): string {
  const seasonText = season && season.length > 0 ? season : "Spring";
  const yearValue = typeof year === "number" && Number.isFinite(year) ? Math.max(1, Math.floor(year)) : 1;
  return `${seasonText}, Year ${yearValue}`;
}

export function hourOfDay(tick: number): number {
  return ((tick % TICKS_PER_DAY) + TICKS_PER_DAY) % TICKS_PER_DAY;
}

export function partOfDay(tick: number): "night" | "dawn" | "day" | "dusk" {
  const hour = hourOfDay(tick);
  if (hour < 5 || hour >= 21) return "night";
  if (hour < 7) return "dawn";
  if (hour >= 19) return "dusk";
  return "day";
}

export function nightAlpha(tick: number, maxAlpha = 0.42): number {
  const hour = hourOfDay(tick);
  if (hour >= 7 && hour < 19) return 0;
  if (hour >= 21 || hour < 5) return maxAlpha;
  if (hour < 7) return maxAlpha * (1 - (hour - 5) / 2);
  return maxAlpha * ((hour - 19) / 2);
}

export function dayNightVisible(speed: number): boolean {
  return speed <= DAY_NIGHT_MAX_SPEED;
}

export type LocalSeason = Season | "Wet" | "Dry";

const SEASON_ORDER: readonly Season[] = ["Spring", "Summer", "Autumn", "Winter"];

export function localSeason(season: string, latitude: number | null): LocalSeason {
  const index = SEASON_ORDER.indexOf(season as Season);
  if (index < 0 || latitude === null) return index < 0 ? "Spring" : (season as Season);
  const absLat = Math.abs(latitude);
  if (absLat < 23.5) {
    const northern = latitude >= 0;
    const wetHalf = index === 1 || index === 2;
    return wetHalf === northern ? "Wet" : "Dry";
  }
  const shifted = latitude < 0 ? SEASON_ORDER[(index + 2) % 4] : SEASON_ORDER[index];
  const local = shifted as Season;
  if (absLat > 60 && (local === "Spring" || local === "Autumn")) return "Winter";
  return local;
}

export const NIGHT_COLOR = 0x0a1230;
export const TWILIGHT_COLOR = 0x3a2a50;
export const DAWN_COLOR = 0xff9a5a;
export const DUSK_COLOR = 0xff8a4a;

export interface SkyTint {
  color: number;
  alpha: number;
}

export function skyTint(tick: number, maxAlpha = 0.42): SkyTint {
  const hour = hourOfDay(tick);
  if (hour >= 21 || hour < 5) return { color: NIGHT_COLOR, alpha: maxAlpha };
  if (hour === 5) return { color: TWILIGHT_COLOR, alpha: maxAlpha * 0.85 };
  if (hour === 6) return { color: DAWN_COLOR, alpha: 0.16 };
  if (hour === 19) return { color: DUSK_COLOR, alpha: 0.18 };
  if (hour === 20) return { color: TWILIGHT_COLOR, alpha: maxAlpha * 0.7 };
  return { color: NIGHT_COLOR, alpha: 0 };
}

export interface TickRateSample {
  tick: number;
  at: number;
  rate: number | null;
}

const RATE_SMOOTHING = 0.3;
const RATE_MIN_GAP_MS = 250;

export function nextTickRate(previous: TickRateSample | null, tick: number, at: number): TickRateSample {
  if (!previous || tick < previous.tick) return { tick, at, rate: null };
  const elapsed = at - previous.at;
  if (tick === previous.tick || elapsed < RATE_MIN_GAP_MS) return previous;
  const instant = ((tick - previous.tick) * 1000) / elapsed;
  const rate = previous.rate === null ? instant : previous.rate + (instant - previous.rate) * RATE_SMOOTHING;
  return { tick, at, rate };
}

export function dayNightShown(mode: "local" | "live", speed: number, liveRate: number | null): boolean {
  if (mode === "local") return dayNightVisible(speed);
  return liveRate !== null && liveRate <= DAY_NIGHT_MAX_SPEED;
}

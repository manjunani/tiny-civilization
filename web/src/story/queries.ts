import type { AlleleQuery, StatBucket, TraceQuery, TraceStatsQuery } from "./contract";
import type { TickWindow, TraceFilters } from "./storyStore";

export function traceQueryFrom(filters: TraceFilters, window: TickWindow | null, offset: number, limit: number): TraceQuery {
  const query: TraceQuery = { offset, limit };
  if (filters.citizen !== null) query.citizen = filters.citizen;
  if (filters.settlement !== null) query.settlement = filters.settlement;
  if (filters.choice !== null) query.choice = filters.choice;
  if (filters.reason !== null) query.reason = filters.reason;
  if (filters.switchesOnly) query.switches_only = true;
  if (window) {
    query.from = window.from;
    query.to = window.to;
  }
  return query;
}

export function statsQueryFrom(filters: TraceFilters, window: TickWindow | null, bucket: StatBucket): TraceStatsQuery {
  const query: TraceStatsQuery = { bucket };
  if (filters.settlement !== null) query.settlement = filters.settlement;
  if (window) {
    query.from = window.from;
    query.to = window.to;
  }
  return query;
}

export function alleleQueryFrom(filters: TraceFilters): AlleleQuery {
  return filters.settlement === null ? {} : { settlement: filters.settlement };
}

export function filtersKey(filters: TraceFilters, window: TickWindow | null): string {
  return JSON.stringify([filters.citizen, filters.settlement, filters.choice, filters.reason, filters.switchesOnly, window?.from ?? null, window?.to ?? null]);
}

export const CHOICE_COLORS: Record<string, string> = {
  Eat: "#c2410c",
  WithdrawFood: "#ea580c",
  Forage: "#a16207",
  Rest: "#64748b",
  Shelter: "#334155",
  Work: "#2563eb",
  Deposit: "#0369a1",
  Socialise: "#db2777",
  Research: "#7c3aed",
  Explore: "#0d9488",
  Wander: "#a1a1aa",
  Migrate: "#15803d",
};

export const REASON_COLORS: Record<string, string> = {
  NeedInterrupt: "#dc2626",
  Committed: "#2563eb",
  Rescore: "#0d9488",
  Fallback: "#a1a1aa",
  Agent: "#7c3aed",
  Directive: "#d97706",
};

export function seriesColor(palette: Record<string, string>, key: string): string {
  return palette[key] ?? "#71717a";
}

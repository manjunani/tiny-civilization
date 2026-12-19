import { populationOf } from "./aggregate";
import type { OriginEvent, SpeciesCounts } from "./types";

export const SPECIES_HISTORY_CAP = 160;
export const ORIGIN_EVENT_CAP = 150;

export interface SpeciesSample extends SpeciesCounts {
  tick: number;
}

export interface SpeciesHistory {
  gap: number;
  samples: SpeciesSample[];
}

export const EMPTY_SPECIES_HISTORY: SpeciesHistory = { gap: 0, samples: [] };

export function nextSpeciesHistory(history: SpeciesHistory, tick: number, counts: SpeciesCounts, cap = SPECIES_HISTORY_CAP): SpeciesHistory {
  const sample: SpeciesSample = { tick, species: counts.species, count: counts.count };
  const last = history.samples[history.samples.length - 1];
  if (last && tick < last.tick) return { gap: 0, samples: [sample] };
  if (last && (tick === last.tick || tick - last.tick < history.gap)) return history;
  const samples = history.samples.concat(sample);
  if (samples.length <= cap) return { gap: history.gap, samples };
  const thinned = samples.filter((_, index) => index % 2 === 0 || index === samples.length - 1);
  const span = thinned.length > 1 ? (thinned[thinned.length - 1] as SpeciesSample).tick - (thinned[0] as SpeciesSample).tick : 0;
  return { gap: Math.max(history.gap * 2, Math.ceil(span / cap)), samples: thinned };
}

export interface SeriesPoint {
  tick: number;
  population: number;
}

export function populationSeries(history: SpeciesHistory, species: number, from: number, to: number): SeriesPoint[] {
  const points: SeriesPoint[] = [];
  for (const sample of history.samples) {
    if (sample.tick < from || sample.tick > to) continue;
    points.push({ tick: sample.tick, population: populationOf(sample, species) });
  }
  return points;
}

function eventKey(event: OriginEvent): string {
  return `${event.tick}|${event.kind}|${event.text}`;
}

export function mergeOriginEvents(log: readonly OriginEvent[], incoming: readonly OriginEvent[], cap = ORIGIN_EVENT_CAP): OriginEvent[] {
  if (incoming.length === 0) return log as OriginEvent[];
  const lastTick = log.length > 0 ? (log[log.length - 1] as OriginEvent).tick : Number.NEGATIVE_INFINITY;
  const recent = new Set(log.filter((event) => event.tick >= lastTick).map(eventKey));
  const fresh = incoming.filter((event) => event.tick > lastTick || (event.tick === lastTick && !recent.has(eventKey(event))));
  if (fresh.length === 0) return log as OriginEvent[];
  const next = log.concat(fresh.slice().sort((a, b) => a.tick - b.tick));
  return next.length > cap ? next.slice(next.length - cap) : next;
}

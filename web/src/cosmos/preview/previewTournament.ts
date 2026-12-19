import type { UniverseSummary } from "../contract";
import { fixtureTournament } from "../fixtures";

let cache: UniverseSummary[] | null = null;

export function previewEonsSummary(seed: number, index: number): UniverseSummary {
  cache ??= fixtureTournament();
  const base = cache[index % cache.length] as UniverseSummary;
  return { ...base, seed };
}

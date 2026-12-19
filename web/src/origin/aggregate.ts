import { ORIGIN_SUB, type OrganismColumns, type SpeciesCounts, type TileSummary } from "./types";

export function summarizeTiles(columns: OrganismColumns, count: number, width: number, height: number, sub: number = ORIGIN_SUB): TileSummary {
  const tileCount = width * height;
  const density = new Uint8Array(tileCount);
  const dominantHue = new Uint8Array(tileCount);
  const dominantSpecies = new Uint16Array(tileCount);
  const tileOf = new Int32Array(count);
  const starts = new Uint32Array(tileCount + 1);
  for (let index = 0; index < count; index += 1) {
    const tx = Math.floor((columns.x[index] ?? 0) / sub);
    const ty = Math.floor((columns.y[index] ?? 0) / sub);
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) {
      tileOf[index] = -1;
      continue;
    }
    const tile = ty * width + tx;
    tileOf[index] = tile;
    starts[tile + 1] = (starts[tile + 1] ?? 0) + 1;
  }
  for (let tile = 0; tile < tileCount; tile += 1) starts[tile + 1] = (starts[tile + 1] ?? 0) + (starts[tile] ?? 0);
  const cursor = starts.slice(0, tileCount);
  const order = new Int32Array(starts[tileCount] ?? 0);
  for (let index = 0; index < count; index += 1) {
    const tile = tileOf[index] ?? -1;
    if (tile < 0) continue;
    const slot = cursor[tile] ?? 0;
    order[slot] = index;
    cursor[tile] = slot + 1;
  }
  for (let tile = 0; tile < tileCount; tile += 1) {
    const from = starts[tile] ?? 0;
    const to = starts[tile + 1] ?? 0;
    const members = to - from;
    if (members === 0) continue;
    density[tile] = Math.min(255, members);
    let bestSpecies = 0;
    let bestCount = 0;
    let bestHue = 0;
    for (let a = from; a < to; a += 1) {
      const organism = order[a] ?? 0;
      const species = columns.species[organism] ?? 0;
      let same = 0;
      for (let b = from; b < to; b += 1) if (columns.species[order[b] ?? 0] === species) same += 1;
      if (same > bestCount || (same === bestCount && species < bestSpecies)) {
        bestCount = same;
        bestSpecies = species;
        bestHue = columns.hue[organism] ?? 0;
      }
    }
    dominantSpecies[tile] = bestSpecies;
    dominantHue[tile] = bestHue;
  }
  return { width, height, density, dominantHue, dominantSpecies };
}

export function countSpecies(columns: Pick<OrganismColumns, "species">, count: number): SpeciesCounts {
  const tally = new Map<number, number>();
  for (let index = 0; index < count; index += 1) {
    const species = columns.species[index] ?? 0;
    tally.set(species, (tally.get(species) ?? 0) + 1);
  }
  const ids = Array.from(tally.keys()).sort((a, b) => a - b);
  const species = new Uint16Array(ids.length);
  const totals = new Uint32Array(ids.length);
  ids.forEach((id, index) => {
    species[index] = id;
    totals[index] = tally.get(id) ?? 0;
  });
  return { species, count: totals };
}

export function populationOf(counts: SpeciesCounts, species: number): number {
  let low = 0;
  let high = counts.species.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const value = counts.species[middle] ?? 0;
    if (value === species) return counts.count[middle] ?? 0;
    if (value < species) low = middle + 1;
    else high = middle - 1;
  }
  return 0;
}

export function densestTileOf(
  columns: Pick<OrganismColumns, "x" | "y" | "species">,
  count: number,
  species: number,
  sub: number = ORIGIN_SUB,
): { x: number; y: number } | null {
  const tally = new Map<number, number>();
  let best = -1;
  let bestCount = 0;
  for (let index = 0; index < count; index += 1) {
    if (columns.species[index] !== species) continue;
    const key = Math.floor((columns.y[index] ?? 0) / sub) * 65536 + Math.floor((columns.x[index] ?? 0) / sub);
    const next = (tally.get(key) ?? 0) + 1;
    tally.set(key, next);
    if (next > bestCount || (next === bestCount && key < best)) {
      bestCount = next;
      best = key;
    }
  }
  if (best < 0) return null;
  return { x: best % 65536, y: Math.floor(best / 65536) };
}

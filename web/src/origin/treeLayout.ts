import { populationSeries, type SeriesPoint, type SpeciesHistory } from "./history";
import type { OriginTree, SpeciesNode } from "./types";

export interface TreeRow {
  node: SpeciesNode;
  lane: number;
  depth: number;
  start: number;
  end: number;
  alive: boolean;
  parentLane: number | null;
  points: SeriesPoint[];
}

export interface TreeLayout {
  rows: TreeRow[];
  startTick: number;
  endTick: number;
  maxPopulation: number;
}

export function livingLineages(nodes: readonly SpeciesNode[]): SpeciesNode[] {
  const byId = new Map<number, SpeciesNode>();
  for (const node of nodes) byId.set(node.id, node);
  const keep = new Set<number>();
  for (const node of nodes) {
    if (node.extinct !== null) continue;
    let current: SpeciesNode | undefined = node;
    while (current && !keep.has(current.id)) {
      keep.add(current.id);
      current = current.parent === null ? undefined : byId.get(current.parent);
    }
  }
  return nodes.filter((node) => keep.has(node.id));
}

export function layoutTree(tree: OriginTree | null, history: SpeciesHistory, nowTick: number, livingOnly = false): TreeLayout {
  const nodes = livingOnly ? livingLineages(tree?.nodes ?? []) : (tree?.nodes ?? []);
  const byId = new Map<number, SpeciesNode>();
  for (const node of nodes) byId.set(node.id, node);
  const children = new Map<number, SpeciesNode[]>();
  const roots: SpeciesNode[] = [];
  for (const node of nodes) {
    if (node.parent === null || !byId.has(node.parent) || node.parent === node.id) {
      roots.push(node);
      continue;
    }
    const siblings = children.get(node.parent) ?? [];
    siblings.push(node);
    children.set(node.parent, siblings);
  }
  const byBirth = (a: SpeciesNode, b: SpeciesNode) => a.born - b.born || a.id - b.id;
  roots.sort(byBirth);
  for (const list of children.values()) list.sort(byBirth);
  const rows: TreeRow[] = [];
  const laneOf = new Map<number, number>();
  const visited = new Set<number>();
  let maxPopulation = 1;
  const stack: { node: SpeciesNode; depth: number }[] = roots
    .slice()
    .reverse()
    .map((node) => ({ node, depth: 0 }));
  while (stack.length > 0) {
    const { node, depth } = stack.pop() as { node: SpeciesNode; depth: number };
    if (visited.has(node.id)) continue;
    visited.add(node.id);
    const lane = rows.length;
    laneOf.set(node.id, lane);
    const end = node.extinct ?? nowTick;
    const points = populationSeries(history, node.id, node.born, end);
    for (const point of points) maxPopulation = Math.max(maxPopulation, point.population);
    maxPopulation = Math.max(maxPopulation, node.peak);
    rows.push({
      node,
      lane,
      depth,
      start: node.born,
      end: Math.max(node.born, end),
      alive: node.extinct === null,
      parentLane: node.parent !== null ? (laneOf.get(node.parent) ?? null) : null,
      points,
    });
    const kids = children.get(node.id) ?? [];
    for (let index = kids.length - 1; index >= 0; index -= 1) stack.push({ node: kids[index] as SpeciesNode, depth: depth + 1 });
  }
  const startTick = rows.reduce((min, row) => Math.min(min, row.start), Number.POSITIVE_INFINITY);
  return {
    rows,
    startTick: Number.isFinite(startTick) ? startTick : 0,
    endTick: Math.max(nowTick, ...rows.map((row) => row.end), 1),
    maxPopulation,
  };
}

export function bandThickness(population: number, maxPopulation: number, maxThickness: number, minThickness = 1.2): number {
  if (population <= 0) return minThickness * 0.6;
  return Math.max(minThickness, maxThickness * Math.sqrt(population / Math.max(1, maxPopulation)));
}

export function bandPath(
  row: TreeRow,
  xOf: (tick: number) => number,
  centerY: number,
  maxPopulation: number,
  maxThickness: number,
): string {
  const fallback = row.alive && row.node.population !== null ? row.node.population : row.node.peak;
  const points = row.points.length > 0 ? row.points : [{ tick: row.start, population: fallback }, { tick: row.end, population: fallback }];
  const series = points.slice();
  if ((series[0] as SeriesPoint).tick > row.start) series.unshift({ tick: row.start, population: (series[0] as SeriesPoint).population });
  const last = series[series.length - 1] as SeriesPoint;
  if (last.tick < row.end) series.push({ tick: row.end, population: last.population });
  const top: string[] = [];
  const bottom: string[] = [];
  for (const point of series) {
    const x = xOf(point.tick).toFixed(1);
    const half = bandThickness(point.population, maxPopulation, maxThickness) / 2;
    top.push(`${x},${(centerY - half).toFixed(1)}`);
    bottom.push(`${x},${(centerY + half).toFixed(1)}`);
  }
  return `M${top.join("L")}L${bottom.reverse().join("L")}Z`;
}

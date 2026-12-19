import { diffRules } from "./ruleDiff";
import type { OriginTree, SpeciesNode } from "./types";

export function nodeIndex(tree: OriginTree | null): Map<number, SpeciesNode> {
  const index = new Map<number, SpeciesNode>();
  for (const node of tree?.nodes ?? []) index.set(node.id, node);
  return index;
}

export function ancestorsOf(index: ReadonlyMap<number, SpeciesNode>, species: number): SpeciesNode[] {
  const chain: SpeciesNode[] = [];
  const seen = new Set<number>([species]);
  let parent = index.get(species)?.parent ?? null;
  while (parent !== null && !seen.has(parent)) {
    seen.add(parent);
    const node = index.get(parent);
    if (!node) break;
    chain.push(node);
    parent = node.parent;
  }
  return chain;
}

export interface Invention {
  species: SpeciesNode;
  rules: string[];
}

export function inventionsAlong(index: ReadonlyMap<number, SpeciesNode>, species: number): Invention[] {
  const self = index.get(species);
  if (!self) return [];
  const lineage = ancestorsOf(index, species).reverse();
  lineage.push(self);
  const inventions: Invention[] = [];
  let previous: string[] = [];
  for (const node of lineage) {
    if (!node.rules) continue;
    const added = diffRules(previous, node.rules)
      .filter((line) => line.op === "added")
      .map((line) => line.text);
    if (added.length > 0) inventions.push({ species: node, rules: added });
    previous = node.rules;
  }
  return inventions;
}

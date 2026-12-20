import type { GenealogyPerson, GenealogyView } from "../story/contract";

export const TREE_CELL_WIDTH = 120;
export const TREE_ROW_HEIGHT = 74;
export const TREE_NODE_WIDTH = 104;
export const TREE_NODE_HEIGHT = 40;
export const TREE_PADDING = 12;

export interface TreeNode {
  person: GenealogyPerson;
  root: boolean;
  row: number;
  x: number;
  y: number;
}

export interface TreeEdge {
  parent: number;
  child: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface TreeLayout {
  nodes: TreeNode[];
  edges: TreeEdge[];
  width: number;
  height: number;
  generations: number[];
}

const EMPTY_LAYOUT: TreeLayout = { nodes: [], edges: [], width: 0, height: 0, generations: [] };

function barycenter(ids: readonly number[], positions: ReadonlyMap<number, number>): number | null {
  let sum = 0;
  let count = 0;
  for (const id of ids) {
    const position = positions.get(id);
    if (position === undefined) continue;
    sum += position;
    count += 1;
  }
  return count === 0 ? null : sum / count;
}

function reorder(row: GenealogyPerson[], neighbours: (person: GenealogyPerson) => readonly number[], positions: ReadonlyMap<number, number>): GenealogyPerson[] {
  const keyed = row.map((person, index) => ({ person, index, key: barycenter(neighbours(person), positions) ?? index }));
  keyed.sort((a, b) => a.key - b.key || a.index - b.index);
  return keyed.map((entry) => entry.person);
}

function indexPositions(rows: readonly GenealogyPerson[][]): Map<number, number> {
  const positions = new Map<number, number>();
  for (const row of rows) row.forEach((person, index) => positions.set(person.id, index - (row.length - 1) / 2));
  return positions;
}

export function layoutFamilyTree(view: GenealogyView | null): TreeLayout {
  if (!view || view.people.length === 0) return EMPTY_LAYOUT;
  const unique = new Map<number, GenealogyPerson>();
  for (const person of view.people) if (!unique.has(person.id)) unique.set(person.id, person);
  const people = Array.from(unique.values());
  const generations = Array.from(new Set(people.map((person) => person.generation))).sort((a, b) => a - b);
  let rows = generations.map((generation) =>
    people.filter((person) => person.generation === generation).sort((a, b) => a.born - b.born || a.id - b.id),
  );
  const present = new Set(people.map((person) => person.id));
  const childrenOf = new Map<number, number[]>();
  for (const person of people) {
    for (const parent of person.parents) {
      if (!present.has(parent)) continue;
      const list = childrenOf.get(parent);
      if (list) list.push(person.id);
      else childrenOf.set(parent, [person.id]);
    }
  }
  const parentsOf = (person: GenealogyPerson) => person.parents;
  const kidsOf = (person: GenealogyPerson) => childrenOf.get(person.id) ?? [];
  for (let pass = 0; pass < 2; pass += 1) {
    for (let index = rows.length - 2; index >= 0; index -= 1) {
      rows[index] = reorder(rows[index] as GenealogyPerson[], kidsOf, indexPositions(rows));
    }
    for (let index = 1; index < rows.length; index += 1) {
      rows[index] = reorder(rows[index] as GenealogyPerson[], parentsOf, indexPositions(rows));
    }
  }
  rows = rows.filter((row) => row.length > 0);
  const widest = Math.max(1, ...rows.map((row) => row.length));
  const width = widest * TREE_CELL_WIDTH + TREE_PADDING * 2;
  const height = rows.length * TREE_ROW_HEIGHT + TREE_PADDING * 2 - (TREE_ROW_HEIGHT - TREE_NODE_HEIGHT);
  const nodes: TreeNode[] = [];
  const byId = new Map<number, TreeNode>();
  rows.forEach((row, rowIndex) => {
    const offset = TREE_PADDING + ((widest - row.length) * TREE_CELL_WIDTH) / 2;
    row.forEach((person, index) => {
      const node: TreeNode = {
        person,
        root: person.id === view.root,
        row: rowIndex,
        x: offset + index * TREE_CELL_WIDTH + TREE_CELL_WIDTH / 2,
        y: TREE_PADDING + rowIndex * TREE_ROW_HEIGHT + TREE_NODE_HEIGHT / 2,
      };
      nodes.push(node);
      byId.set(person.id, node);
    });
  });
  const edges: TreeEdge[] = [];
  for (const node of nodes) {
    for (const parentId of node.person.parents) {
      const parent = byId.get(parentId);
      if (!parent || parent.row >= node.row) continue;
      edges.push({
        parent: parentId,
        child: node.person.id,
        x1: parent.x,
        y1: parent.y + TREE_NODE_HEIGHT / 2,
        x2: node.x,
        y2: node.y - TREE_NODE_HEIGHT / 2,
      });
    }
  }
  return { nodes, edges, width, height, generations: rows.map((row) => (row[0] as GenealogyPerson).generation) };
}

export function edgePath(edge: TreeEdge): string {
  const middle = (edge.y1 + edge.y2) / 2;
  return `M${edge.x1},${edge.y1} C${edge.x1},${middle} ${edge.x2},${middle} ${edge.x2},${edge.y2}`;
}

export function personLabel(person: GenealogyPerson, ticksPerYear = 720): string {
  const sex = person.sex === "Female" ? "woman" : person.sex === "Male" ? "man" : "person";
  const born = Math.floor(Math.max(0, person.born) / ticksPerYear) + 1;
  if (person.alive) return `${person.name}, ${sex}, born Year ${born}, alive`;
  const died = person.died !== null ? `, died Year ${Math.floor(Math.max(0, person.died) / ticksPerYear) + 1}` : ", gone";
  return `${person.name}, ${sex}, born Year ${born}${died}`;
}

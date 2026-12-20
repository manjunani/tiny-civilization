import { describe, expect, it } from "vitest";
import type { GenealogyPerson, GenealogyView } from "../story/contract";
import { edgePath, layoutFamilyTree, personLabel, TREE_CELL_WIDTH } from "./familyLayout";

function person(id: number, generation: number, parents: number[] = [], alive = true): GenealogyPerson {
  return {
    id,
    name: `P${id}`,
    sex: id % 2 === 0 ? "Female" : "Male",
    born: id,
    died: alive ? null : 1500,
    alive,
    parents,
    settlement: null,
    generation,
    dna: [],
    mark: null,
    carrier: null,
  };
}

function view(people: GenealogyPerson[], root: number): GenealogyView {
  return { root, loci: [], people };
}

describe("layoutFamilyTree", () => {
  it("returns an empty layout for nothing", () => {
    expect(layoutFamilyTree(null).nodes).toEqual([]);
    expect(layoutFamilyTree(view([], 1)).width).toBe(0);
  });

  it("puts generations in rows from ancestors down", () => {
    const layout = layoutFamilyTree(view([person(5, 1, [3]), person(3, 0, [1, 2]), person(1, -1), person(2, -1)], 3));
    expect(layout.generations).toEqual([-1, 0, 1]);
    const rows = new Map(layout.nodes.map((node) => [node.person.id, node.row]));
    expect(rows.get(1)).toBe(0);
    expect(rows.get(3)).toBe(1);
    expect(rows.get(5)).toBe(2);
    expect(layout.nodes.find((node) => node.root)?.person.id).toBe(3);
    expect(layout.edges).toHaveLength(3);
  });

  it("keeps children under their own parents", () => {
    const people = [
      person(10, -1),
      person(11, -1),
      person(12, -1),
      person(13, -1),
      person(20, 0, [12, 13]),
      person(21, 0, [10, 11]),
    ];
    const layout = layoutFamilyTree(view(people, 20));
    const x = new Map(layout.nodes.map((node) => [node.person.id, node.x]));
    const leftCouple = ((x.get(10) as number) + (x.get(11) as number)) / 2;
    const rightCouple = ((x.get(12) as number) + (x.get(13) as number)) / 2;
    const child21 = x.get(21) as number;
    const child20 = x.get(20) as number;
    expect(Math.abs(child21 - leftCouple)).toBeLessThan(Math.abs(child21 - rightCouple));
    expect(Math.abs(child20 - rightCouple)).toBeLessThan(Math.abs(child20 - leftCouple));
    expect(Math.sign(child21 - child20)).toBe(Math.sign(leftCouple - rightCouple));
  });

  it("sizes the view to the widest row and ignores missing parents", () => {
    const layout = layoutFamilyTree(view([person(1, 0, [99]), person(2, 1, [1]), person(3, 1, [1]), person(4, 1, [1])], 1));
    expect(layout.width).toBeGreaterThanOrEqual(3 * TREE_CELL_WIDTH);
    expect(layout.edges.every((edge) => edge.parent === 1)).toBe(true);
    expect(edgePath(layout.edges[0]!)).toMatch(/^M[\d.]+,[\d.]+ C/);
  });

  it("labels the living and the dead", () => {
    expect(personLabel(person(2, 0))).toBe("P2, woman, born Year 1, alive");
    expect(personLabel(person(3, 0, [], false))).toBe("P3, man, born Year 1, died Year 3");
  });
});

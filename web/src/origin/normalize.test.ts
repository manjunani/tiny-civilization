import { describe, expect, it } from "vitest";
import { normalizeOrganismDetail, normalizeOriginTail, normalizeOriginTree } from "./normalize";

describe("normalizeOrganismDetail", () => {
  it("reads the D3 inspect shape with named body fields and rule records", () => {
    const detail = normalizeOrganismDetail({
      id: 812,
      species: 14,
      generation: 33,
      energy: 140,
      age: 61,
      body: { size: 40, pigment: 200, chemistry_uptake: 10, armour: 90, reserved: 0 },
      rules: [
        { text: "If light is dim, swim toward light", fired_count: 12, new_in_this_generation: false },
        { text: "If energy is high, divide", fired_count: 0, new_in_this_generation: true },
      ],
      parent_species: 9,
      colony_members: [812, 813],
    });
    expect(detail).toEqual({
      id: 812,
      species: 14,
      speciesName: null,
      generation: 33,
      energy: 140,
      age: 61,
      body: [
        { key: "size", label: "Size", value: 40 },
        { key: "pigment", label: "Pigment", value: 200 },
        { key: "chemistry", label: "Chemistry uptake", value: 10 },
        { key: "armour", label: "Armour", value: 90 },
      ],
      rules: [
        { text: "If light is dim, swim toward light", firedCount: 12, isNew: false },
        { text: "If energy is high, divide", firedCount: 0, isNew: true },
      ],
      parentSpecies: 9,
      colonyMembers: [812, 813],
      x: null,
      y: null,
    });
  });

  it("accepts a species object and returns null for nothing", () => {
    const detail = normalizeOrganismDetail({ id: 1, species: { id: 4, name: "Lux prima" }, x: 10, y: 20, rules: ["If hungry, eat"] });
    expect(detail?.species).toBe(4);
    expect(detail?.speciesName).toBe("Lux prima");
    expect(detail?.rules).toEqual([{ text: "If hungry, eat", firedCount: 0, isNew: false }]);
    expect(detail?.x).toBe(10);
    expect(normalizeOrganismDetail(null)).toBeNull();
    expect(normalizeOrganismDetail({ species: 1 })).toBeNull();
  });
});

describe("normalizeOriginTree", () => {
  const body = Array.from({ length: 16 }, (_, index) => index * 10);

  it("reads nodes and attaches living bodies from a separate map", () => {
    const tree = normalizeOriginTree({
      nodes: [
        { id: 2, parent: 1, born: 500, extinct: null, peak: 80, name: "Velum lentum" },
        { id: 1, parent: null, born: 0, extinct: 900, peak: 300, name: "Lux prima", type_genome: { body, rules: ["If dim, rise"] } },
      ],
      bodies: { "2": body },
    });
    expect(tree.nodes.map((node) => node.id)).toEqual([1, 2]);
    expect(tree.nodes[0]?.rules).toEqual(["If dim, rise"]);
    expect(Array.from(tree.nodes[0]?.body ?? [])).toEqual(body);
    expect(Array.from(tree.nodes[1]?.body ?? [])).toEqual(body);
    expect(tree.nodes[1]?.extinct).toBeNull();
  });

  it("accepts a bare array and alternative field names", () => {
    const tree = normalizeOriginTree([{ id: 3, parent_id: 1, born_tick: 7, extinct_tick: 9, peak_population: 22, body_block: body }]);
    expect(tree.nodes[0]).toMatchObject({ id: 3, parent: 1, born: 7, extinct: 9, peak: 22, name: "Species 3" });
    expect(tree.nodes[0]?.body?.length).toBe(16);
  });
});

describe("normalizeOriginTail", () => {
  it("survives a missing or odd tail", () => {
    expect(normalizeOriginTail(undefined).stats.organisms).toBe(0);
    const tail = normalizeOriginTail({ events: ["A cell divided", 4], milestones: ["Predation"], fields_dirty: ["light"] });
    expect(tail.events).toEqual([{ tick: 0, kind: "Event", text: "A cell divided", species: null }]);
    expect(tail.milestones[0]?.kind).toBe("Predation");
    expect(tail.fieldsDirty).toBe(true);
  });
});

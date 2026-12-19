import type { AllelePair, LocusGroup, LocusView } from "../contract";

export function mix32(...parts: number[]): number {
  let hash = 0x811c9dc5;
  for (const part of parts) {
    hash = Math.imul(hash ^ (part | 0), 0x01000193);
    hash ^= hash >>> 15;
    hash = Math.imul(hash, 0x2c1b3c6d);
    hash ^= hash >>> 12;
    hash = Math.imul(hash, 0x297a2d39);
    hash ^= hash >>> 15;
  }
  return hash >>> 0;
}

export function unit(...parts: number[]): number {
  return mix32(...parts) / 4294967296;
}

interface LocusSpec {
  locus: string;
  group: LocusGroup;
  acts_on: string;
  names: [string, string, string, string];
  effects: [number, number, number, number];
}

const SPECS: readonly LocusSpec[] = [
  { locus: "BOND", group: "personality", acts_on: "sociability", names: ["Warm", "Aloof", "Steady", "Kindred"], effects: [0.72, 0.3, 0.5, 0.97] },
  { locus: "DRIVE", group: "personality", acts_on: "ambition", names: ["Eager", "Easy", "Restless", "Relentless"], effects: [0.7, 0.32, 0.55, 0.96] },
  { locus: "WONDER", group: "personality", acts_on: "curiosity", names: ["Asking", "Settled", "Seeker", "Seer"], effects: [0.68, 0.3, 0.58, 0.98] },
  { locus: "FIRE", group: "personality", acts_on: "aggression", names: ["Calm", "Quick", "Ember", "Blaze"], effects: [0.25, 0.55, 0.42, 0.92] },
  { locus: "GIFT", group: "personality", acts_on: "generosity", names: ["Open", "Keeping", "Fair", "Boundless"], effects: [0.7, 0.3, 0.52, 0.97] },
  { locus: "TINKER", group: "policy", acts_on: "research_vs_food", names: ["Maker", "Hand", "Fiddler", "Inventor"], effects: [0.6, 0.35, 0.5, 0.92] },
  { locus: "HEARTH", group: "policy", acts_on: "share_vs_hoard", names: ["Shared", "Stored", "Kin", "Feast"], effects: [0.7, 0.32, 0.5, 0.95] },
  { locus: "VOICE", group: "policy", acts_on: "teach_vs_work", names: ["Teller", "Doer", "Singer", "Sage"], effects: [0.6, 0.3, 0.48, 0.9] },
  { locus: "ROAM", group: "policy", acts_on: "explore_vs_stay", names: ["Rooted", "Wander", "Drift", "Farfarer"], effects: [0.3, 0.7, 0.5, 0.96] },
  { locus: "MASON", group: "policy", acts_on: "build_vs_gather", names: ["Builder", "Forager", "Stacker", "Architect"], effects: [0.65, 0.32, 0.5, 0.94] },
  { locus: "HARDY", group: "body", acts_on: "cold", names: ["Thick", "Thin", "Tough", "Frostborn"], effects: [0.6, 0.3, 0.5, 0.95] },
  { locus: "THRIFT", group: "body", acts_on: "hunger", names: ["Lean", "Hungry", "Patient", "Camel"], effects: [0.6, 0.3, 0.5, 0.94] },
  { locus: "ELDER", group: "body", acts_on: "ageing", names: ["Long", "Brief", "Even", "Ancient"], effects: [0.6, 0.3, 0.5, 0.96] },
  { locus: "BLOOM", group: "body", acts_on: "fertility", names: ["Ripe", "Slow", "Steady", "Abundant"], effects: [0.62, 0.3, 0.5, 0.93] },
  { locus: "WARD", group: "body", acts_on: "immunity", names: ["Guard", "Open", "Sturdy", "Iron"], effects: [0.6, 0.28, 0.5, 0.95] },
  { locus: "MARK", group: "marker", acts_on: "colour", names: ["Ochre", "Slate", "Teal", "Rose"], effects: [0, 1, 2, 3] },
];

const FOUNDER_SHARES = [0.42, 0.33, 0.21, 0.04] as const;
const RANKS = [2, 1, 1, 0] as const;
export const PREVIEW_MUTATION_PER_10K = 40;

export const PREVIEW_LOCI: readonly LocusView[] = SPECS.map((spec) => ({
  locus: spec.locus,
  group: spec.group,
  acts_on: spec.acts_on,
  alleles: spec.names.map((name, index) => ({
    index,
    name,
    effect: spec.effects[index] as number,
    rank: RANKS[index] as number,
    founder_share: FOUNDER_SHARES[index] as number,
    rare_recessive: index === 3,
  })),
}));

function founderAllele(seed: number, id: number, locus: number, side: number): number {
  const roll = unit(seed, id, locus, side, 17);
  let cumulative = 0;
  for (let index = 0; index < FOUNDER_SHARES.length; index += 1) {
    cumulative += FOUNDER_SHARES[index] as number;
    if (roll < cumulative) return index;
  }
  return FOUNDER_SHARES.length - 1;
}

export function founderGenotype(seed: number, id: number): AllelePair[] {
  return PREVIEW_LOCI.map((_, locus) => [founderAllele(seed, id, locus, 0), founderAllele(seed, id, locus, 1)]);
}

function mutate(seed: number, id: number, locus: number, side: number, allele: number): number {
  if (mix32(seed, id, locus, side, 91) % 10000 >= PREVIEW_MUTATION_PER_10K) return allele;
  const up = mix32(seed, id, locus, side, 92) % 2 === 0;
  return Math.min(3, Math.max(0, allele + (up ? 1 : -1)));
}

export function inheritGenotype(seed: number, id: number, mother: readonly AllelePair[], father: readonly AllelePair[]): AllelePair[] {
  return PREVIEW_LOCI.map((_, locus) => {
    const fromMother = mother[locus] ?? [0, 0];
    const fromFather = father[locus] ?? [0, 0];
    const pick = mix32(seed, id, locus);
    const first = fromMother[pick & 1] as number;
    const second = fromFather[(pick >>> 1) & 1] as number;
    return [mutate(seed, id, locus, 0, first), mutate(seed, id, locus, 1, second)];
  });
}

export function locusIndex(name: string): number {
  const upper = name.toUpperCase();
  return PREVIEW_LOCI.findIndex((locus) => locus.locus === upper);
}

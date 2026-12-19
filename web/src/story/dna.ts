import type { AllelePair, AlleleView, DnaEntry, LocusView } from "./contract";

export const ALLELE_COLORS = ["#c2410c", "#64748b", "#0d9488", "#db2777"] as const;
export const ALLELE_TINTS = [0xc2410c, 0x64748b, 0x0d9488, 0xdb2777] as const;

export function alleleColor(index: number): string {
  return ALLELE_COLORS[((index % ALLELE_COLORS.length) + ALLELE_COLORS.length) % ALLELE_COLORS.length] as string;
}

export function alleleTint(index: number): number {
  return ALLELE_TINTS[((index % ALLELE_TINTS.length) + ALLELE_TINTS.length) % ALLELE_TINTS.length] as number;
}

function alleleAt(locus: LocusView, index: number): AlleleView | null {
  return locus.alleles.find((allele) => allele.index === index) ?? locus.alleles[index] ?? null;
}

export interface Expression {
  allele: number;
  name: string;
  value: number;
}

export function expressPair(locus: LocusView, pair: AllelePair): Expression {
  const first = alleleAt(locus, pair[0]);
  const second = alleleAt(locus, pair[1]);
  if (!first || !second) {
    const fallback = first ?? second;
    return { allele: fallback?.index ?? pair[0], name: fallback?.name ?? "?", value: fallback?.effect ?? 0.5 };
  }
  if (first.rank > second.rank) return { allele: first.index, name: first.name, value: first.effect };
  if (second.rank > first.rank) return { allele: second.index, name: second.name, value: second.effect };
  if (first.index === second.index) return { allele: first.index, name: first.name, value: first.effect };
  const leading = first.index <= second.index ? first : second;
  const trailing = leading === first ? second : first;
  return { allele: leading.index, name: `${leading.name}/${trailing.name}`, value: (first.effect + second.effect) / 2 };
}

export function dnaEntriesFromPairs(loci: readonly LocusView[], pairs: readonly AllelePair[]): DnaEntry[] {
  const entries: DnaEntry[] = [];
  loci.forEach((locus, index) => {
    const pair = pairs[index];
    if (!pair) return;
    const expressed = expressPair(locus, pair);
    entries.push({
      locus: locus.locus,
      alleles: [alleleAt(locus, pair[0])?.name ?? "?", alleleAt(locus, pair[1])?.name ?? "?"],
      pair: [pair[0], pair[1]],
      expressed: expressed.name,
      value: expressed.value,
    });
  });
  return entries;
}

export function isRareHomozygote(locus: LocusView | undefined, pair: AllelePair): boolean {
  if (!locus || pair[0] !== pair[1]) return false;
  return alleleAt(locus, pair[0])?.rare_recessive ?? false;
}

export function carriesRare(locus: LocusView | undefined, pair: AllelePair): boolean {
  if (!locus) return false;
  return (alleleAt(locus, pair[0])?.rare_recessive ?? false) || (alleleAt(locus, pair[1])?.rare_recessive ?? false);
}

export function alleleIndexByName(locus: LocusView, name: string): number | null {
  const lower = name.toLowerCase();
  return locus.alleles.find((allele) => allele.name.toLowerCase() === lower)?.index ?? null;
}

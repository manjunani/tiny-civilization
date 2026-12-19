import { CLIMBER_LABELS, formatK } from "./kardashev";
import { MAX_TIER, MULTIVERSE_LINK_CAP, TIER_NAMES, type KardashevTier, type UniverseSummary } from "./contract";
import { formatYears } from "./timeline";

export const ENDING_LABELS: Readonly<Record<UniverseSummary["ending"], string>> = {
  Running: "Still running",
  Plateau: "Plateau",
  Collapse: "Collapse",
  Stalled: "Ran out of time",
  Horizon: "Horizon closed",
  Fork: "Opened the Fork Gate",
};

export function universeKey(summary: UniverseSummary): string {
  return summary.parent ? `${summary.parent.seed}/${summary.parent.slot}@${summary.parent.tick}` : String(summary.seed);
}

export function peakTier(summary: UniverseSummary): KardashevTier {
  let tier = 0;
  for (const mark of summary.tier_turns) tier = Math.max(tier, mark.tier);
  return Math.max(0, Math.min(MAX_TIER, tier)) as KardashevTier;
}

export function yearOfTier(summary: UniverseSummary, tier: KardashevTier): number | null {
  const mark = summary.tier_turns.find((entry) => entry.tier === tier);
  return mark ? mark.year : null;
}

export function linkedUniverses(summaries: readonly UniverseSummary[]): number {
  const seen = new Set<string>();
  for (const summary of summaries) if (peakTier(summary) >= 4) seen.add(universeKey(summary));
  return Math.min(MULTIVERSE_LINK_CAP, seen.size);
}

export function multiverseMilli(linked: number): number {
  const bounded = Math.max(0, Math.min(MULTIVERSE_LINK_CAP, Math.floor(linked)));
  return 4000 + Math.round((1000 * Math.log(1 + bounded)) / Math.log(1 + MULTIVERSE_LINK_CAP));
}

export type Better = "a" | "b" | null;

export interface CompareRow {
  label: string;
  a: string;
  b: string;
  better: Better;
}

function higher(a: number, b: number): Better {
  if (a === b) return null;
  return a > b ? "a" : "b";
}

function earlier(a: number | null, b: number | null): Better {
  if (a === b) return null;
  if (a === null) return "b";
  if (b === null) return "a";
  return a < b ? "a" : "b";
}

function yearText(value: number | null): string {
  return value === null ? "never" : `year ${formatYears(value, true)}`;
}

export function compareSummaries(a: UniverseSummary, b: UniverseSummary): CompareRow[] {
  const rows: CompareRow[] = [
    { label: "Peak Kardashev", a: formatK(a.peak_milli), b: formatK(b.peak_milli), better: higher(a.peak_milli, b.peak_milli) },
    { label: "Peak type", a: TIER_NAMES[peakTier(a)], b: TIER_NAMES[peakTier(b)], better: higher(peakTier(a), peakTier(b)) },
  ];
  for (let tier = 1; tier <= MAX_TIER; tier += 1) {
    const typed = tier as KardashevTier;
    const yearA = yearOfTier(a, typed);
    const yearB = yearOfTier(b, typed);
    if (yearA === null && yearB === null) continue;
    rows.push({ label: `${TIER_NAMES[typed]} reached`, a: yearText(yearA), b: yearText(yearB), better: earlier(yearA, yearB) });
  }
  rows.push(
    { label: "Climber", a: CLIMBER_LABELS[a.climber], b: CLIMBER_LABELS[b.climber], better: null },
    { label: "Route", a: a.route ?? "none", b: b.route ?? "none", better: null },
    { label: "Ending", a: ENDING_LABELS[a.ending], b: ENDING_LABELS[b.ending], better: null },
    { label: "Years run", a: formatYears(a.years), b: formatYears(b.years), better: null },
    { label: "Heroes", a: String(a.heroes.length), b: String(b.heroes.length), better: null },
    {
      label: "Strongest allele",
      a: a.top_alleles[0] ? `${a.top_alleles[0].locus} ${a.top_alleles[0].allele}` : "none",
      b: b.top_alleles[0] ? `${b.top_alleles[0].locus} ${b.top_alleles[0].allele}` : "none",
      better: null,
    },
  );
  return rows;
}

export function sparkPath(values: readonly number[], width: number, height: number, pad = 2, maxValue?: number): string {
  if (values.length === 0) return "";
  const top = maxValue ?? Math.max(1, ...values);
  const span = Math.max(1, top);
  const step = values.length > 1 ? (width - pad * 2) / (values.length - 1) : 0;
  return values
    .map((value, index) => {
      const x = pad + index * step;
      const y = pad + (1 - Math.max(0, Math.min(span, value)) / span) * (height - pad * 2);
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

import {
  MAX_TIER,
  TIER_NAMES,
  type CapReason,
  type Climber,
  type EnergySource,
  type GateName,
  type Kardashev,
  type KardashevSourceShare,
  type KardashevTier,
  type NextGate,
} from "./contract";

export const SOURCE_LABELS: Readonly<Record<EnergySource, string>> = {
  Food: "Food eaten",
  Wood: "Wood burned",
  Farm: "Farm harvest",
  WindWater: "Wind and water",
  Generator: "Generators",
  Grid: "Grid nodes",
  Machine: "Machines",
  Mirrors: "Orbital mirrors",
  Swarm: "Sun swarm",
  Stars: "Star nodes",
  Galaxies: "Galaxies",
  Multiverse: "Linked universes",
};

export const GATE_LABELS: Readonly<Record<GateName, string>> = {
  Singularity: "A machine that improves itself (the Singularity)",
  TypeOne: "The whole planet's power",
  EnterEons: "Enter Eons",
  Rocketry: "Rocketry",
  FirstColony: "An off-world colony that lasts 50 years",
  Swarm: "A swarm around the Sun",
  InterstellarSail: "The interstellar sail",
  StarNodes: "Star nodes across the galaxy",
  Horizon: "Galaxies before the horizon closes",
  ForkGate: "The Fork Gate",
  Linked: "Universes linked in this session",
};

export const CAP_LABELS: Readonly<Record<CapReason, string>> = {
  EarthCeiling: "Earth's sources saturate at 0.85 without a Singularity",
  Climate: "Warming is eating the harvest",
  Plateau: "The machine was shut down by vote",
  Horizon: "The cosmic horizon is closing",
};

export const CLIMBER_LABELS: Readonly<Record<Climber, string>> = {
  Humans: "Humans",
  Concord: "Concord (humans with an aligned machine)",
  Machine: "Machine",
};

export interface EraTick {
  era: string;
  at: number;
}

export const ERA_TICKS: readonly EraTick[] = [
  { era: "Stone", at: 0.15 },
  { era: "Agrarian", at: 0.25 },
  { era: "Bronze", at: 0.35 },
  { era: "Classical", at: 0.45 },
  { era: "Industrial", at: 0.55 },
  { era: "Information", at: 0.65 },
];

export const EARTH_CEILING = 0.85;

const SUPERSCRIPT: Readonly<Record<string, string>> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "-": "⁻",
};

export function superscript(value: number): string {
  return String(value)
    .split("")
    .map((char) => SUPERSCRIPT[char] ?? char)
    .join("");
}

export function formatK(milli: number): string {
  if (!Number.isFinite(milli)) return "0.00";
  const hundredths = Math.floor(milli / 10);
  const sign = hundredths < 0 ? "-" : "";
  const magnitude = Math.abs(hundredths);
  return `${sign}${Math.floor(magnitude / 100)}.${String(magnitude % 100).padStart(2, "0")}`;
}

export function tierName(tier: KardashevTier): string {
  return TIER_NAMES[tier];
}

export function formatPower(millidex: number): string {
  if (!Number.isFinite(millidex)) return "0 W";
  const exponent = Math.floor(millidex / 1000);
  const mantissa = 10 ** ((millidex - exponent * 1000) / 1000);
  const rounded = Math.round(mantissa * 10) / 10;
  if (rounded >= 10) return `1.0 × 10${superscript(exponent + 1)} W`;
  return `${rounded.toFixed(1)} × 10${superscript(exponent)} W`;
}

export interface SourceSlice {
  kind: EnergySource;
  label: string;
  share: number;
}

export function sourceShares(sources: readonly KardashevSourceShare[], limit = 4): SourceSlice[] {
  if (sources.length === 0) return [];
  const top = Math.max(...sources.map((source) => source.millidex));
  const weights = sources.map((source) => ({ kind: source.kind, weight: 10 ** ((source.millidex - top) / 1000) }));
  const total = weights.reduce((sum, entry) => sum + entry.weight, 0);
  const sorted = weights
    .map((entry) => ({ kind: entry.kind, label: SOURCE_LABELS[entry.kind], share: entry.weight / total }))
    .sort((a, b) => b.share - a.share);
  if (sorted.length <= limit) return sorted;
  const kept = sorted.slice(0, limit - 1);
  const rest = sorted.slice(limit - 1).reduce((sum, entry) => sum + entry.share, 0);
  const other = sorted[limit - 1] as SourceSlice;
  return kept.concat({ kind: other.kind, label: "Other", share: rest });
}

export interface BarTick {
  at: number;
  label: string;
}

export interface BarModel {
  label: string;
  value: string;
  segmentStart: number;
  fill: number;
  ticks: BarTick[];
  ceiling: number | null;
  atTop: boolean;
}

export function barModel(kardashev: Kardashev): BarModel {
  const k = kardashev.milli / 1000;
  const segmentStart = Math.max(0, Math.min(MAX_TIER, Math.floor(Math.max(0, k))));
  const fill = Math.max(0, Math.min(1, k - segmentStart));
  const earth = segmentStart === 0;
  const ticks = earth ? ERA_TICKS.map((tick) => ({ at: tick.at, label: tick.era })) : [];
  const ceiling = earth && kardashev.climber === "Humans" ? EARTH_CEILING : null;
  return {
    label: tierName(kardashev.tier),
    value: formatK(kardashev.milli),
    segmentStart,
    fill,
    ticks,
    ceiling,
    atTop: kardashev.tier === MAX_TIER && kardashev.next_gate === null,
  };
}

export function gateText(gate: NextGate | null): string {
  if (!gate) return "No higher type exists in this game.";
  return `${GATE_LABELS[gate.name]} · ${Math.round(gate.progress_milli / 10)}%`;
}

export function kardashevSummary(kardashev: Kardashev): string {
  return `Kardashev ${formatK(kardashev.milli)}, ${tierName(kardashev.tier)}, ${formatPower(kardashev.millidex)}`;
}

export function canEnterEons(kardashev: Kardashev | null, preview: boolean): boolean {
  if (preview) return true;
  return kardashev !== null && kardashev.milli >= 1000;
}

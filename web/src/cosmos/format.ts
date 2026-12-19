import { superscript } from "./kardashev";
import { STAR_CLASSES } from "./contract";
import { lastHeardTurns } from "./codec";
import { formatYears } from "./timeline";

const POPULATION_UNITS: readonly { size: number; suffix: string }[] = [
  { size: 1e12, suffix: "T" },
  { size: 1e9, suffix: "B" },
  { size: 1e6, suffix: "M" },
  { size: 1e3, suffix: "K" },
];

export function formatPopulation(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1e15) {
    const exponent = Math.floor(Math.log10(value));
    return `${(value / 10 ** exponent).toFixed(1)} × 10${superscript(exponent)}`;
  }
  for (const unit of POPULATION_UNITS) {
    if (value >= unit.size) {
      const scaled = value / unit.size;
      return `${scaled >= 100 ? scaled.toFixed(0) : scaled.toFixed(1)}${unit.suffix}`;
    }
  }
  return String(Math.round(value));
}

export function starClassName(index: number): string {
  const name = STAR_CLASSES[index];
  if (!name) return "Unknown star";
  return name === "Remnant" ? "Stellar remnant" : `${name}-class star`;
}

export function lastHeardText(bucket: number, turnYears: number): string {
  const range = lastHeardTurns(bucket);
  if (!range) return "Never heard from";
  if (range.maxTurns === 0) return "Heard this turn";
  const years = Math.max(1, turnYears);
  const low = range.minTurns * years;
  const high = range.maxTurns * years;
  if (low === high) return `Last heard ${formatYears(low)} ago`;
  return `Last heard ${formatYears(low, true)} to ${formatYears(high)} ago`;
}

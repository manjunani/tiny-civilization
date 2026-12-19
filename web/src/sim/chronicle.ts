import type { ChronicleEntry, GameMode, ScenarioKind } from "./types";

export interface ChronicleMeta {
  seed: number | null;
  mode: GameMode | null;
  scenario: ScenarioKind | null;
  ticksPerYear: number;
  source: "local" | "live";
}

const TICKS_PER_DAY = 24;

export function escapeMarkdown(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/([\\`*_[\]<>#|])/g, "\\$1");
}

export function chronicleDate(tick: number, ticksPerYear: number): string {
  const perYear = ticksPerYear > 0 ? ticksPerYear : 720;
  const year = Math.floor(tick / perYear) + 1;
  const day = Math.floor((tick % perYear) / TICKS_PER_DAY) + 1;
  return `Year ${year}, day ${day}`;
}

export function chronicleToMarkdown(entries: readonly ChronicleEntry[], meta: ChronicleMeta): string {
  const lines: string[] = ["# Tiny Civilization chronicle", ""];
  const facts: string[] = [];
  if (meta.seed !== null) facts.push(`Seed ${meta.seed}`);
  if (meta.mode) facts.push(`${meta.mode} mode`);
  if (meta.scenario) facts.push(`scenario ${meta.scenario}`);
  facts.push(meta.source === "live" ? "shared live world" : "local world");
  lines.push(`${facts.join(" · ")}. Written in the browser; nothing was stored or sent.`, "");
  if (entries.length === 0) {
    lines.push("_The chronicle is empty: nothing worth recording has happened yet._", "");
    return lines.join("\n");
  }
  const ordered = entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => a.entry.tick - b.entry.tick || a.index - b.index)
    .map(({ entry }) => entry);
  let currentEra: string | null = null;
  for (const entry of ordered) {
    const era = String(entry.era || "Unknown");
    if (era !== currentEra) {
      if (currentEra !== null) lines.push("");
      lines.push(`## ${escapeMarkdown(era)} era`, "");
      currentEra = era;
    }
    const date = chronicleDate(entry.tick, meta.ticksPerYear);
    const title = escapeMarkdown(entry.title);
    const text = escapeMarkdown(entry.text);
    const body = text.length > 0 ? `: ${text}` : "";
    lines.push(`- **${date}** (tick ${entry.tick}) **${title}**${body}`);
  }
  lines.push("");
  return lines.join("\n");
}

export function chronicleFileName(meta: Pick<ChronicleMeta, "seed" | "source">): string {
  const suffix = meta.seed !== null ? `seed-${meta.seed}` : meta.source;
  return `tiny-civilization-chronicle-${suffix}.md`;
}

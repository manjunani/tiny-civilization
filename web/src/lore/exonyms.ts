import type { Settlement } from "../sim/types";

export const HOVER_EXONYMS = 3;

export interface ExonymUse {
  name: string;
  speakers: string[];
}

type Speaker = Pick<Settlement, "id" | "name" | "exonyms">;

export function exonymsFor(target: Pick<Settlement, "id" | "name">, settlements: readonly Speaker[]): ExonymUse[] {
  const own = target.name.trim().toLowerCase();
  const byName = new Map<string, ExonymUse>();
  for (const speaker of settlements) {
    if (speaker.id === target.id) continue;
    const entry = speaker.exonyms?.find((exonym) => exonym.id === target.id);
    if (!entry) continue;
    const name = entry.name.trim();
    if (name.length === 0 || name.toLowerCase() === own) continue;
    const use = byName.get(name) ?? { name, speakers: [] };
    use.speakers.push(speaker.name);
    byName.set(name, use);
  }
  return Array.from(byName.values()).sort((a, b) => b.speakers.length - a.speakers.length || a.name.localeCompare(b.name));
}

export function nameIn(target: Pick<Settlement, "id" | "name">, speaker: Speaker | null): string {
  if (speaker === null || speaker.id === target.id) return target.name;
  const entry = speaker.exonyms?.find((exonym) => exonym.id === target.id);
  return entry && entry.name.trim().length > 0 ? entry.name.trim() : target.name;
}

function listSpeakers(speakers: readonly string[]): string {
  if (speakers.length <= 2) return speakers.join(" and ");
  return `${speakers.slice(0, 2).join(", ")} and ${speakers.length - 2} more`;
}

export function exonymLine(uses: readonly ExonymUse[], limit: number = HOVER_EXONYMS): string | null {
  if (uses.length === 0) return null;
  const shown = uses.slice(0, limit).map((use) => `“${use.name}” in ${listSpeakers(use.speakers)}`);
  const more = uses.length - shown.length;
  return `Called ${shown.join(", ")}${more > 0 ? ` (+${more})` : ""}`;
}

export const GUILD_MARK = "⚒";

export function guildMarker(guilds: readonly unknown[] | undefined): string {
  const count = guilds?.length ?? 0;
  if (count === 0) return "";
  return count === 1 ? ` ${GUILD_MARK}` : ` ${GUILD_MARK}${count}`;
}

export function healthMarker(target: Pick<Settlement, "quarantine" | "sick">): string {
  if (target.quarantine) return " · quarantine";
  return (target.sick ?? 0) > 0 ? " · sick" : "";
}

export function settlementLabelText(target: Pick<Settlement, "id" | "name" | "population" | "guilds" | "quarantine" | "sick">, settlements: readonly Speaker[], hovered: boolean): string {
  const base = `${target.name} · ${target.population}${guildMarker(target.guilds)}${healthMarker(target)}`;
  if (!hovered) return base;
  const line = exonymLine(exonymsFor(target, settlements));
  return line === null ? base : `${base}\n${line}`;
}

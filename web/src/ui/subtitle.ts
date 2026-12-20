import { eventTier } from "../sim/eventTiers";
import type { CivEvent } from "../sim/types";
import { yearOfTick } from "../story/chronicleText";

const QUIET_KINDS: ReadonlySet<string> = new Set(["Season", "WeatherChange", "AgentSaid", "AgentsTalked"]);
const MAX_SUBTITLE_CHARS = 140;

export interface Subtitle {
  key: string;
  text: string;
}

function clip(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > MAX_SUBTITLE_CHARS ? `${flat.slice(0, MAX_SUBTITLE_CHARS - 1)}…` : flat;
}

export function subtitleFor(events: readonly CivEvent[], chronicleLine: string | null): Subtitle | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index] as CivEvent;
    if (QUIET_KINDS.has(event.kind)) continue;
    const tier = eventTier(event.kind);
    if (tier === null || tier > 2) continue;
    const text = clip(event.text);
    if (text.length === 0) continue;
    return { key: `event:${event.id}`, text: `Year ${yearOfTick(event.tick)}: ${text}` };
  }
  return chronicleLine ? { key: `chronicle:${chronicleLine}`, text: clip(chronicleLine) } : null;
}

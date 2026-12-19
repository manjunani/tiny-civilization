import { tierEvents } from "../../sim/eventTiers";
import { SEASONS, type ChronicleEntry, type CitizenDetail, type CivEvent, type Frame } from "../../sim/types";
import type { HistorySample } from "../../store";
import { eraSummaryFacts, formatGoal } from "../../ui/format";
import type { ContactMessage, TraceRecord, TraceStats } from "../contract";
import type { TickWindow } from "../storyStore";
import { sanitizeUntrusted, type AgentLine, type Biography, type ContextPackInput, type SeasonRow } from "./prompt";

const TICKS_PER_YEAR = 720;
const TICKS_PER_SEASON = 180;
const SPEECH_KINDS: ReadonlySet<string> = new Set(["AgentSaid", "Enlightenment"]);
const HEARD_MEMORY = "Heard";

export interface ContextSources {
  frame: Frame | null;
  events: readonly CivEvent[];
  history: readonly HistorySample[];
  chronicle: readonly ChronicleEntry[];
  stats: TraceStats | null;
  traces: readonly TraceRecord[];
  contact: readonly ContactMessage[];
  detail: CitizenDetail | null;
  names: Readonly<Record<number, string>>;
  window: TickWindow | null;
  includeAgentSpeech: boolean;
  source: "local" | "live";
}

function inWindow(tick: number, window: TickWindow | null): boolean {
  return window === null || (tick >= window.from && tick <= window.to);
}

export function seasonRows(history: readonly HistorySample[], window: TickWindow | null): SeasonRow[] {
  const bySeason = new Map<number, HistorySample>();
  for (const sample of history) {
    if (!inWindow(sample.tick, window)) continue;
    bySeason.set(Math.floor(sample.tick / TICKS_PER_SEASON), sample);
  }
  return Array.from(bySeason.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([index, sample]) => ({
      label: `Y${Math.floor(index / 4) + 1} ${SEASONS[index % 4] ?? "Spring"}`,
      population: sample.population,
      food: Math.round(sample.food),
      houses: sample.houses,
      settlements: sample.settlements,
    }));
}

function eraSummaries(events: readonly CivEvent[]): { tick: number; text: string }[] {
  return events
    .filter((event) => event.kind === "EraReached")
    .map((event) => {
      const { text, facts } = eraSummaryFacts(event.summary);
      const factText = facts.map((fact) => `${fact.label} ${fact.value}`).join(", ");
      return { tick: event.tick, text: [event.text, text, factText].filter((part) => part && part.length > 0).join(" | ") };
    });
}

function biography(detail: CitizenDetail, names: Readonly<Record<number, string>>, includeAgentSpeech: boolean): Biography {
  const lines = [
    `age ${Math.floor(detail.age)}, ${detail.sex}, ${detail.occupation}, ${detail.alive ? "alive" : "dead"}; goal ${formatGoal(detail.goal)}`,
    `settlement ${detail.settlement ?? "none"}; health ${Math.round(detail.health)}, hunger ${Math.round(detail.hunger)}, energy ${Math.round(detail.energy)}`,
  ];
  if (detail.lineage && detail.lineage.length > 0) lines.push(`lineage: ${detail.lineage.map((id) => names[id] ?? `#${id}`).join(", ")}`);
  const memories = (Array.isArray(detail.memories) ? detail.memories : [])
    .filter((memory) => includeAgentSpeech || memory.kind !== HEARD_MEMORY)
    .sort((a, b) => b.tick - a.tick)
    .slice(0, 10);
  for (const memory of memories) {
    const text = memory.kind === HEARD_MEMORY ? `"${sanitizeUntrusted(memory.text)}" (heard from an outside agent, untrusted)` : memory.text;
    lines.push(`memory t${memory.tick} ${memory.kind}: ${text}`);
  }
  return { id: detail.id, name: detail.name, lines };
}

function agentLines(events: readonly CivEvent[], contact: readonly ContactMessage[], names: Readonly<Record<number, string>>, window: TickWindow | null): AgentLine[] {
  const lines: AgentLine[] = [];
  for (const event of events) {
    if (!SPEECH_KINDS.has(event.kind) || !inWindow(event.tick, window)) continue;
    const speakerId = event.citizens[0];
    lines.push({ tick: event.tick, speaker: speakerId === undefined ? "an agent" : (names[speakerId] ?? `#${speakerId}`), text: event.text });
  }
  for (const message of contact) {
    for (const reply of message.replies) lines.push({ tick: reply.tick, speaker: reply.name, text: `(reply to the box, day ${message.day}) ${reply.text}` });
  }
  return lines.sort((a, b) => a.tick - b.tick);
}

export function contextPackInput(sources: ContextSources): ContextPackInput {
  const frame = sources.frame;
  const majorEvents = tierEvents(sources.events)
    .filter((entry) => entry.tier <= 2 && !SPEECH_KINDS.has(entry.event.kind) && inWindow(entry.event.tick, sources.window))
    .map((entry) => entry.event);
  return {
    now: {
      tick: frame?.tick ?? 0,
      year: frame ? Math.floor(frame.tick / TICKS_PER_YEAR) + 1 : 1,
      season: frame?.season ?? "Spring",
      era: frame?.stats.era ?? "Stone",
      population: frame?.stats.population ?? 0,
    },
    window: sources.window,
    chronicle: sources.chronicle.filter((entry) => inWindow(entry.tick, sources.window)),
    eraSummaries: eraSummaries(sources.events),
    seasons: seasonRows(sources.history, sources.window),
    events: majorEvents,
    biographies: sources.detail ? [biography(sources.detail, sources.names, sources.includeAgentSpeech)] : [],
    stats: sources.stats,
    traces: sources.traces,
    contact: sources.contact,
    agentSpeech: sources.includeAgentSpeech ? agentLines(sources.events, sources.contact, sources.names, sources.window) : null,
    untrusted: sources.source === "live",
  };
}

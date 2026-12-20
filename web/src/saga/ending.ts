import { create } from "zustand";
import { ENDING_KINDS, type CapsuleSite, type CivEvent, type Ending, type EndingKind } from "../sim/types";

export type CeremonyKind = "ending" | "capsule";

export interface CeremonyMoment {
  key: string;
  kind: CeremonyKind;
  event: CivEvent;
}

const ENDING_TEXT = /^Ending:\s*([A-Za-z]+)/;

export function endingKindOf(event: Pick<CivEvent, "text">): EndingKind | null {
  const match = ENDING_TEXT.exec(event.text.trim());
  const word = match?.[1];
  return word !== undefined && (ENDING_KINDS as readonly string[]).includes(word) ? (word as EndingKind) : null;
}

export function momentKey(event: CivEvent): string | null {
  if (event.kind === "Ending") return `ending:${endingKindOf(event) ?? event.id}`;
  if (event.kind === "CapsuleFound") return "capsule";
  return null;
}

export function newMoments(fresh: readonly CivEvent[], seen: ReadonlySet<string>): CeremonyMoment[] {
  const moments: CeremonyMoment[] = [];
  const taken = new Set(seen);
  for (const event of fresh) {
    const key = momentKey(event);
    if (key === null || taken.has(key)) continue;
    taken.add(key);
    moments.push({ key, kind: event.kind === "Ending" ? "ending" : "capsule", event });
  }
  return moments;
}

export function endingFor(event: CivEvent, endings: readonly Ending[]): Ending | null {
  const kind = endingKindOf(event);
  return endings.find((entry) => entry.tick === event.tick) ?? (kind ? endings.find((entry) => entry.kind === kind) : undefined) ?? null;
}

export function epitaphOf(event: CivEvent): string | null {
  const at = event.text.indexOf("epitaph:");
  if (at < 0) return null;
  const text = event.text.slice(at + "epitaph:".length).trim().replace(/^["“]|["”]$/g, "");
  return text.length > 0 ? text : null;
}

export function capsuleWords(event: CivEvent, site: CapsuleSite | null | undefined): { epitaph: string | null; places: string[]; fromYear: number | null } {
  const inside = /Inside:\s*(.+)$/.exec(event.text)?.[1]?.trim().replace(/^["“]|["”]$/g, "") ?? null;
  return {
    epitaph: site?.epitaph ?? (inside && inside.length > 0 ? inside : null),
    places: site?.places ?? [],
    fromYear: site?.from_year ?? null,
  };
}

export function otherEndings(current: Ending | null, endings: readonly Ending[]): Ending[] {
  return endings.filter((entry) => current === null || entry.tick !== current.tick || entry.kind !== current.kind);
}

interface CeremonyStore {
  queue: CeremonyMoment[];
  seen: string[];
  push(fresh: readonly CivEvent[]): void;
  dismiss(): void;
  reset(): void;
}

export const useCeremonyStore = create<CeremonyStore>()((set, get) => ({
  queue: [],
  seen: [],
  push: (fresh) => {
    const state = get();
    const moments = newMoments(fresh, new Set(state.seen));
    if (moments.length === 0) return;
    set({ queue: state.queue.concat(moments).slice(-6), seen: state.seen.concat(moments.map((moment) => moment.key)) });
  },
  dismiss: () => set((state) => ({ queue: state.queue.slice(1) })),
  reset: () => set({ queue: [], seen: [] }),
}));

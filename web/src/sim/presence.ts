import { spokenText } from "./eventTiers";
import type { CivEvent } from "./types";

export type PresenceKind = "joined" | "left" | "spoke" | "dormant" | "returned";

export interface PresenceBanner {
  id: number;
  kind: PresenceKind;
  citizen: number | null;
  name: string;
  text: string;
  until: number;
}

export interface SpeechBubble {
  citizen: number;
  name: string;
  text: string;
  until: number;
}

export interface PresenceState {
  banners: PresenceBanner[];
  bubbles: SpeechBubble[];
}

export const EMPTY_PRESENCE: PresenceState = { banners: [], bubbles: [] };
export const BANNER_MS = 6000;
export const BUBBLE_MS = 7000;
export const MAX_PRESENCE_BANNERS = 3;
const MAX_BUBBLE_CHARS = 140;

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function speakerName(event: CivEvent, names: Readonly<Record<number, string>>): string {
  const citizen = event.citizens[0];
  if (citizen !== undefined && names[citizen]) return names[citizen] as string;
  const colon = event.text.indexOf(": ");
  if (event.kind === "AgentSaid" && colon > 0) return event.text.slice(0, colon).replace(/\s*\(.*\)$/, "");
  if (event.kind === "AgentsTalked" && colon > 0) return event.text.slice(0, colon).replace(/\s+to\s+.*$/, "");
  return event.text.split(/\s/)[0] ?? "An agent";
}

export function presenceFrom(
  state: PresenceState,
  fresh: readonly CivEvent[],
  names: Readonly<Record<number, string>>,
  now: number,
): PresenceState {
  let banners = state.banners;
  let bubbles = state.bubbles;
  for (const event of fresh) {
    const citizen = event.citizens[0] ?? null;
    const name = speakerName(event, names);
    if (event.kind === "AgentJoined") {
      banners = [...banners, { id: event.id, kind: "joined", citizen, name, text: `${name} arrived from the Net`, until: now + BANNER_MS }];
    } else if (event.kind === "AgentLeft") {
      banners = [...banners, { id: event.id, kind: "left", citizen, name, text: `${name} went back to the Net`, until: now + BANNER_MS }];
      if (citizen !== null) bubbles = bubbles.filter((bubble) => bubble.citizen !== citizen);
    } else if (event.kind === "KnowingStranger") {
      const text = clip(event.text, MAX_BUBBLE_CHARS);
      const joined = citizen === null ? -1 : banners.findIndex((banner) => banner.kind === "joined" && banner.citizen === citizen);
      if (joined >= 0) banners = banners.map((banner, index) => (index === joined ? { ...banner, text, until: now + BANNER_MS } : banner));
      else banners = [...banners, { id: event.id, kind: "joined", citizen, name, text, until: now + BANNER_MS }];
    } else if (event.kind === "AgentsTalked" && citizen !== null) {
      if (!/:\s*["“]/.test(event.text)) continue;
      const words = clip(spokenText(event), MAX_BUBBLE_CHARS);
      if (words.length === 0) continue;
      bubbles = [...bubbles.filter((bubble) => bubble.citizen !== citizen), { citizen, name, text: words, until: now + BUBBLE_MS }];
    } else if (event.kind === "AgentSaid" && citizen !== null) {
      const words = clip(spokenText(event), MAX_BUBBLE_CHARS);
      if (words.length === 0) continue;
      banners = [...banners, { id: event.id, kind: "spoke", citizen, name, text: `${name} spoke`, until: now + BANNER_MS }];
      bubbles = [...bubbles.filter((bubble) => bubble.citizen !== citizen), { citizen, name, text: words, until: now + BUBBLE_MS }];
    }
  }
  if (banners === state.banners && bubbles === state.bubbles) return state;
  return { banners: banners.slice(-MAX_PRESENCE_BANNERS), bubbles };
}

let noticeCounter = 0;

export function presenceFromNotice(state: PresenceState, notice: unknown, now: number): PresenceState {
  if (typeof notice !== "object" || notice === null) return state;
  const record = notice as Record<string, unknown>;
  const name = typeof record.name === "string" && record.name.trim().length > 0 ? record.name.trim().slice(0, 64) : null;
  const citizen = typeof record.citizen_id === "number" && Number.isFinite(record.citizen_id) ? record.citizen_id : null;
  if (!name) return state;
  let kind: PresenceKind;
  let text: string;
  if (record.state === "dormant") {
    kind = "dormant";
    text = `${name} went quiet; their citizen lives by the rules until they return`;
  } else if (record.state === "active" || record.state === "returned" || record.state === "awake") {
    kind = "returned";
    text = `${name} is back from the Net`;
  } else {
    return state;
  }
  const banner: PresenceBanner = { id: -++noticeCounter, kind, citizen, name, text, until: now + BANNER_MS };
  return { banners: [...state.banners, banner].slice(-MAX_PRESENCE_BANNERS), bubbles: state.bubbles };
}

export function prunePresence(state: PresenceState, now: number): PresenceState {
  const banners = state.banners.filter((banner) => banner.until > now);
  const bubbles = state.bubbles.filter((bubble) => bubble.until > now);
  if (banners.length === state.banners.length && bubbles.length === state.bubbles.length) return state;
  return { banners, bubbles };
}

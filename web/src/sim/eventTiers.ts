import { COSMOS_EVENT_TIERS } from "../cosmos/banners";
import { STORY_EVENT_TIERS } from "../story/banners";
import type { CivEvent, EventKind } from "./types";

export type EventTier = 1 | 2 | 3;

const TIERS: Partial<Record<EventKind, EventTier>> = {
  EraReached: 1,
  RungReached: 1,
  RungLost: 1,
  Shock: 1,
  Escape: 1,
  Schism: 1,
  SettlementFounded: 2,
  LeaderChosen: 2,
  Raid: 2,
  Discovery: 2,
  AgentSaid: 2,
  Enlightenment: 2,
  ScenarioWon: 2,
  ScenarioLost: 2,
  FamineDilemma: 1,
  TabooBroken: 1,
  WonderCompleted: 2,
  WonderRuined: 2,
  NemesisSworn: 2,
  Reconciled: 2,
  ProphecyKept: 2,
  ProphecyBroken: 2,
  RuinsFound: 2,
  FirstTranslator: 2,
  WonderBegun: 3,
  HouseFounded: 3,
  GuildFounded: 3,
  MemorialRaised: 3,
  ProphecyMade: 3,
  Duel: 3,
  Birth: 3,
  Season: 3,
  WeatherChange: 3,
  Omen: 1,
  Battle: 1,
  War: 1,
  FirstContact: 1,
  Exodus: 1,
  FaithSchism: 1,
  FaithBorn: 2,
  TempleBuilt: 2,
  FaithSpread: 2,
  CurrencyAdopted: 2,
  MarketOpened: 2,
  RichAndPoor: 2,
  Alliance: 2,
  Peace: 2,
  Tribute: 2,
  League: 2,
  CraftInvented: 2,
  CraftLost: 2,
  EpicSung: 2,
  Flood: 2,
  Wildfire: 2,
  Earthquake: 2,
  DroughtBegan: 2,
  ClimateShift: 2,
  HerdTamed: 2,
  Nomads: 2,
  DistantCradle: 2,
  Outbreak: 2,
  Quarantine: 2,
  Blame: 2,
  HolyDay: 3,
  Pilgrimage: 3,
  RoadWorn: 3,
  DefenseBuilt: 3,
  DroughtEnded: 3,
  OutbreakEnded: 3,
  Ending: 1,
  NetCeremony: 1,
  CapsuleFound: 1,
  KnowingStranger: 1,
  SkyDecided: 1,
  NetFolly: 2,
  OracleTrusted: 2,
  Charlatan: 2,
  InstitutionFounded: 2,
  CouncilFormed: 2,
  DiaryFound: 2,
  Reading: 2,
  AgentsTalked: 2,
  Pressure: 2,
  CapsuleBuried: 2,
  LetterDelivered: 3,
  LetterLost: 3,
  DoctrineRetold: 3,
  Bequest: 3,
  ...COSMOS_EVENT_TIERS,
  ...STORY_EVENT_TIERS,
};

export function eventTier(kind: EventKind): EventTier | null {
  return TIERS[kind] ?? null;
}

export const FAST_SPEED_THRESHOLD = 64;
export const EFFECTS_PER_SECOND = 8;
export const MAX_TOASTS = 2;
export const TOAST_MS = 6000;
export const AUTO_SLOW_MS = 5000;

export function effectAllowedAtSpeed(tier: EventTier, speed: number, playing: boolean): boolean {
  if (!playing) return true;
  return speed < FAST_SPEED_THRESHOLD || tier <= 2;
}

export interface EffectLimiter {
  allow(now: number, tier: EventTier): boolean;
}

export function createEffectLimiter(perSecond: number = EFFECTS_PER_SECOND): EffectLimiter {
  const stamps: number[] = [];
  return {
    allow(now: number, tier: EventTier): boolean {
      while (stamps.length > 0 && now - (stamps[0] as number) >= 1000) stamps.shift();
      if (stamps.length >= perSecond && tier > 1) return false;
      stamps.push(now);
      return true;
    },
  };
}

export interface TieredEvent {
  event: CivEvent;
  tier: EventTier;
}

export function tierEvents(events: readonly CivEvent[]): TieredEvent[] {
  const result: TieredEvent[] = [];
  for (const event of events) {
    const tier = eventTier(event.kind);
    if (tier !== null) result.push({ event, tier });
  }
  return result;
}

export function hasLocation(event: CivEvent): boolean {
  return Number.isFinite(event.x) && Number.isFinite(event.y) && (event.x !== 0 || event.y !== 0);
}

export function spokenText(event: CivEvent): string {
  const split = event.text.indexOf(": ");
  if (split < 0) return event.text;
  return event.text.slice(split + 2).replace(/^["“]|["”]$/g, "");
}

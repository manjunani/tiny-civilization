import { TIER_NAMES, type CosmosEventKind, type KardashevTier } from "./contract";

export type CosmosEventTier = 1 | 2 | 3;

export const COSMOS_EVENT_TIERS: Readonly<Record<CosmosEventKind, CosmosEventTier>> = {
  TypeReached: 1,
  ClimateCrisis: 1,
  Secession: 1,
  ForkGate: 1,
  KardashevStep: 2,
  LaunchFailed: 2,
  ColonyFounded: 2,
  ColonyLost: 2,
  SwarmMilestone: 2,
  FirstSignal: 2,
  HeroMoment: 2,
  Launch: 3,
};

export function cosmosEventTier(kind: CosmosEventKind): CosmosEventTier {
  return COSMOS_EVENT_TIERS[kind];
}

export interface CosmosBannerView {
  overline: string;
  title: string;
  text: string;
  tone: "gold" | "bad" | "neutral";
}

export function cosmosBannerView(kind: string, text: string, tier: KardashevTier | null): CosmosBannerView | null {
  switch (kind) {
    case "TypeReached":
      return { overline: "Kardashev scale", title: tier === null ? "A new type" : `${TIER_NAMES[tier]} reached`, text, tone: "gold" };
    case "ClimateCrisis":
      return { overline: "Climate", title: "A climate crisis", text, tone: "bad" };
    case "Secession":
      return { overline: "Colonies", title: "A colony breaks away", text, tone: "bad" };
    case "ForkGate":
      return { overline: "Kardashev scale", title: "The Fork Gate opens", text, tone: "gold" };
    default:
      return null;
  }
}

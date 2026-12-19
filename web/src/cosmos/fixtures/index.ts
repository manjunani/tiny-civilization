import { decodeCosmosFrame, decodeStars } from "../codec";
import type { BodyTable, CosmosFrameView, CosmosView, KardashevTier, StarTable, UniverseSummary } from "../contract";
import { normalizeBodies, normalizeCosmos, normalizeUniverseSummary } from "../normalize";
import bodiesText from "./bodies.json?raw";
import tier0Text from "./cosmos-tier0.json?raw";
import tier1Text from "./cosmos-tier1.json?raw";
import tier2Text from "./cosmos-tier2.json?raw";
import tier3Text from "./cosmos-tier3.json?raw";
import tier4Text from "./cosmos-tier4.json?raw";
import tier5Text from "./cosmos-tier5.json?raw";
import tournamentText from "./eons-tournament.json?raw";
import frameKardashevText from "./frame-kardashev.json?raw";
import galaxyFrameUrl from "./galaxy-frame.bin?inline";
import starsUrl from "./stars.bin?inline";
import summaryText from "./universe-summary.json?raw";

const TIER_TEXTS: Readonly<Record<KardashevTier, string>> = {
  0: tier0Text,
  1: tier1Text,
  2: tier2Text,
  3: tier3Text,
  4: tier4Text,
  5: tier5Text,
};

export function dataUrlBytes(url: string): Uint8Array {
  const marker = "base64,";
  const at = url.indexOf(marker);
  if (!url.startsWith("data:") || at < 0) throw new Error(`Fixture is not an inline data URL: ${url.slice(0, 40)}`);
  const binary = atob(url.slice(at + marker.length));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function fixtureCosmosJson(tier: KardashevTier): unknown {
  return JSON.parse(TIER_TEXTS[tier]) as unknown;
}

export function fixtureCosmos(tier: KardashevTier): CosmosView {
  return normalizeCosmos(fixtureCosmosJson(tier));
}

export function fixtureBodies(): BodyTable {
  return normalizeBodies(JSON.parse(bodiesText) as unknown);
}

export function fixtureStarBytes(): Uint8Array {
  return dataUrlBytes(starsUrl);
}

export function fixtureStars(): StarTable {
  return decodeStars(fixtureStarBytes());
}

export function fixtureGalaxyFrameBytes(): Uint8Array {
  return dataUrlBytes(galaxyFrameUrl);
}

export function fixtureGalaxyFrame(): CosmosFrameView {
  return decodeCosmosFrame(fixtureGalaxyFrameBytes());
}

export function fixtureSummary(): UniverseSummary {
  return normalizeUniverseSummary(JSON.parse(summaryText) as unknown);
}

export function fixtureTournament(): UniverseSummary[] {
  const parsed = JSON.parse(tournamentText) as unknown;
  return Array.isArray(parsed) ? parsed.map(normalizeUniverseSummary) : [];
}

export function fixtureFrameAdditions(): unknown {
  return JSON.parse(frameKardashevText) as unknown;
}

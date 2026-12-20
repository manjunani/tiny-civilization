import type { CivEvent } from "../sim/types";

export const DRAMA_HALF_LIFE_MS = 45_000;
export const DRAMA_CELL_TILES = 6;
export const DRAMA_FORGET_MS = DRAMA_HALF_LIFE_MS * 6;
export const DEFAULT_DRAMA = 1;

export const DRAMA_WEIGHTS: Readonly<Record<string, number>> = {
  Death: 6,
  Birth: 3,
  Pairing: 2,
  Built: 0.5,
  SettlementFounded: 7,
  LeaderChosen: 5,
  RuleSet: 2,
  Discovery: 6,
  Learned: 1.5,
  Migration: 3,
  Trade: 1.5,
  Famine: 7,
  WeatherChange: 0,
  Season: 0,
  AgentJoined: 6,
  AgentLeft: 4,
  AgentSaid: 5,
  Influence: 2,
  DirectiveIssued: 2,
  DirectiveDone: 3,
  DirectiveFailed: 4,
  EraReached: 8,
  QuestionAsked: 4,
  Enlightenment: 6,
  RungReached: 9,
  RungLost: 9,
  Escape: 10,
  TechLost: 6,
  Shock: 7,
  ProphetRose: 5,
  Schism: 8,
  Raid: 8,
  Truce: 5,
  Exiled: 7,
  Festival: 4,
  ScenarioWon: 7,
  ScenarioLost: 7,
  Reincarnated: 5,
  KardashevStep: 6,
  TypeReached: 9,
  ClimateCrisis: 8,
  Launch: 7,
  LaunchFailed: 8,
  ColonyFounded: 7,
  ColonyLost: 8,
  Secession: 7,
  SwarmMilestone: 5,
  FirstSignal: 8,
  HeroMoment: 7,
  ForkGate: 6,
  MachineStage: 7,
  Singularity: 10,
  Tripwire: 7,
  MachineShutdown: 6,
  Breakout: 10,
  Contact: 8,
  FaithBorn: 6,
  TempleBuilt: 4,
  HolyDay: 2.5,
  Pilgrimage: 3,
  FaithSpread: 4,
  FaithSchism: 6.5,
  Omen: 4.5,
  CurrencyAdopted: 4,
  MarketOpened: 3.5,
  RoadWorn: 2.5,
  RichAndPoor: 4,
  Alliance: 5,
  War: 8.5,
  Battle: 7,
  Peace: 6,
  Tribute: 4,
  League: 7,
  CraftInvented: 4.5,
  CraftLost: 5.5,
  EpicSung: 3.5,
  Flood: 7,
  Wildfire: 7,
  Earthquake: 7.5,
  DroughtBegan: 6,
  DroughtEnded: 3.5,
  ClimateShift: 4.5,
  Exodus: 8,
  DefenseBuilt: 2.5,
  HerdTamed: 3.5,
  Nomads: 4,
  DistantCradle: 6,
  FirstContact: 9,
  Outbreak: 6.5,
  OutbreakEnded: 3,
  Quarantine: 4,
  Blame: 5.5,
  KnowingStranger: 5,
  LetterDelivered: 3,
  LetterLost: 2,
  DiaryFound: 5,
  Reading: 4,
  NetCeremony: 7,
  NetFolly: 6,
  OracleTrusted: 5,
  Charlatan: 5.5,
  InstitutionFounded: 6,
  DoctrineRetold: 2.5,
  CouncilFormed: 4.5,
  SkyDecided: 6.5,
  AgentsTalked: 3.5,
  Bequest: 3,
  Pressure: 5,
  Ending: 9.5,
  CapsuleBuried: 4,
  CapsuleFound: 8,
};

const PATTERN_WEIGHTS: readonly { pattern: RegExp; weight: number }[] = [
  { pattern: /Season|Weather|Tick|Day/i, weight: 0 },
  { pattern: /Death|Died|Killed|Lost|Fail|Raid|War|Battle|Famine|Crisis|Feud|Duel|Rival|Nemesis|Taboo|Plague|Flood|Fire|Quake|Drought|Collapse|Ruin|Schism|Exile|Theft|Grudge/i, weight: 7 },
  { pattern: /Found|Wonder|Temple|Festival|Prophecy|Prophet|Discover|Invent|Faith|God|Omen|Shrine|School|Guild|House|Alliance|Marriage|Treaty|Peace|Fulfil/i, weight: 5 },
  { pattern: /Agent|Said|Say|Letter|Diary|Answer|Question/i, weight: 4 },
];

export function kindWeight(kind: string): number {
  const exact = DRAMA_WEIGHTS[kind];
  if (exact !== undefined) return exact;
  for (const entry of PATTERN_WEIGHTS) if (entry.pattern.test(kind)) return entry.weight;
  return DEFAULT_DRAMA;
}

export const CORE_DRAMA_SCALE = 10;
export const CORE_DRAMA_MAX = 100;

export function coreDrama(event: Pick<CivEvent, "drama">): number | null {
  const supplied = event.drama;
  if (typeof supplied !== "number" || !Number.isFinite(supplied) || supplied <= 0) return null;
  return Math.min(CORE_DRAMA_MAX, supplied) / CORE_DRAMA_SCALE;
}

export function eventDrama(event: Pick<CivEvent, "kind" | "drama">): number {
  return coreDrama(event) ?? kindWeight(event.kind);
}

export function dramaTag(event: Pick<CivEvent, "drama_tag">): string | null {
  const tag = event.drama_tag;
  if (typeof tag !== "string") return null;
  const trimmed = tag.trim().toLowerCase();
  return trimmed.length > 0 && trimmed.length <= 32 ? trimmed : null;
}

const TAG_WORDS: Readonly<Record<string, string>> = {
  death: "A death",
  "leader-death": "A leader dies",
  "child-death": "A child dies",
  raid: "A raid",
  taboo: "A taboo",
  wonder: "A wonder",
  feud: "A feud",
  duel: "A duel",
  prophecy: "A prophecy",
  memorial: "In memory",
  ruins: "Ruins",
  language: "Language",
  house: "A house",
  guild: "A guild",
  apprentice: "Master and student",
  faith: "A faith",
  temple: "A temple",
  "holy-day": "A holy day",
  pilgrims: "Pilgrims",
  schism: "A schism",
  omen: "An omen",
  currency: "Money",
  market: "A market",
  road: "A road",
  wealth: "Rich and poor",
  alliance: "An alliance",
  war: "War",
  battle: "A battle",
  peace: "Peace",
  tribute: "Tribute",
  league: "A league",
  craft: "A craft",
  loss: "A craft lost",
  epic: "An epic",
  flood: "Flood",
  fire: "Wildfire",
  quake: "Earthquake",
  drought: "Drought",
  climate: "The climate",
  exodus: "Exodus",
  defence: "Defences",
  herd: "A herd",
  nomads: "Nomads",
  cradle: "Another cradle",
  contact: "First contact",
  sickness: "Sickness",
  quarantine: "Quarantine",
  blame: "Blame",
  passport: "A stranger who knows things",
  letter: "A letter",
  diary: "A diary",
  reading: "Words read aloud",
  ceremony: "The Net ceremony",
  folly: "A false answer",
  oracle: "A trusted oracle",
  charlatan: "A charlatan",
  institution: "An institution",
  doctrine: "Doctrine",
  council: "A council",
  poll: "The sky has decided",
  agents: "Strangers talk",
  bequest: "A bequest",
  pressure: "Pressure",
  ending: "The end",
  capsule: "A time capsule",
};

export function tagWords(tag: string | null): string | null {
  if (tag === null) return null;
  return TAG_WORDS[tag] ?? `${tag.charAt(0).toUpperCase()}${tag.slice(1).replace(/-/g, " ")}`;
}

export function decayFactor(ageMs: number, halfLifeMs: number = DRAMA_HALF_LIFE_MS): number {
  if (!(halfLifeMs > 0)) return 0;
  return Math.pow(0.5, Math.max(0, ageMs) / halfLifeMs);
}

export interface Located {
  x: number;
  y: number;
}

export interface Hotspot {
  key: string;
  x: number;
  y: number;
  score: number;
  event: CivEvent;
  agent: boolean;
}

export interface CitizenDrama {
  id: number;
  score: number;
}

interface Entry {
  event: CivEvent;
  at: number;
  weight: number;
  x: number;
  y: number;
  cell: string;
}

export function cellKey(x: number, y: number, worldWidth: number | null, cellTiles: number = DRAMA_CELL_TILES): string {
  const wrappedX = worldWidth && worldWidth > 0 ? ((Math.floor(x) % worldWidth) + worldWidth) % worldWidth : Math.floor(x);
  const columns = worldWidth && worldWidth > 0 ? Math.ceil(worldWidth / cellTiles) : null;
  let column = Math.floor(wrappedX / cellTiles);
  if (columns !== null) column %= columns;
  return `${column}:${Math.floor(Math.floor(y) / cellTiles)}`;
}

export function isAgentEvent(event: Pick<CivEvent, "kind">): boolean {
  return /^Agent|Reincarnated|KnowingStranger|NetCeremony|OracleTrusted|Charlatan/.test(event.kind);
}

export class DramaLedger {
  private entries: Entry[] = [];
  private readonly seen = new Set<number>();

  constructor(
    private readonly worldWidth: number | null = null,
    private readonly halfLifeMs: number = DRAMA_HALF_LIFE_MS,
  ) {}

  add(events: readonly CivEvent[], now: number, locate: (event: CivEvent) => Located | null): number {
    let total = 0;
    for (const event of events) {
      if (this.seen.has(event.id)) continue;
      this.seen.add(event.id);
      const weight = eventDrama(event);
      if (weight <= 0) continue;
      const place = locate(event);
      if (!place) continue;
      total += weight;
      this.entries.push({ event, at: now, weight, x: place.x, y: place.y, cell: cellKey(place.x, place.y, this.worldWidth) });
    }
    if (this.seen.size > 4096) {
      const keep = Array.from(this.seen).slice(-2048);
      this.seen.clear();
      for (const id of keep) this.seen.add(id);
    }
    this.prune(now);
    return total;
  }

  prune(now: number): void {
    const limit = this.halfLifeMs * 6;
    if (this.entries.length > 0 && now - (this.entries[0] as Entry).at > limit) this.entries = this.entries.filter((entry) => now - entry.at <= limit);
  }

  clear(): void {
    this.entries = [];
    this.seen.clear();
  }

  size(): number {
    return this.entries.length;
  }

  hotspots(now: number): Hotspot[] {
    const cells = new Map<string, { score: number; best: Entry; bestValue: number; agent: boolean }>();
    for (const entry of this.entries) {
      const value = entry.weight * decayFactor(now - entry.at, this.halfLifeMs);
      const cell = cells.get(entry.cell);
      if (!cell) {
        cells.set(entry.cell, { score: value, best: entry, bestValue: value, agent: isAgentEvent(entry.event) });
        continue;
      }
      cell.score += value;
      cell.agent ||= isAgentEvent(entry.event);
      if (value >= cell.bestValue) {
        cell.best = entry;
        cell.bestValue = value;
      }
    }
    return Array.from(cells.entries())
      .map(([key, cell]) => ({
        key,
        x: cell.best.x,
        y: cell.best.y,
        score: cell.score,
        event: cell.best.event,
        agent: cell.agent,
      }))
      .sort((a, b) => b.score - a.score);
  }

  citizens(now: number): CitizenDrama[] {
    const scores = new Map<number, number>();
    for (const entry of this.entries) {
      const value = entry.weight * decayFactor(now - entry.at, this.halfLifeMs);
      for (const id of entry.event.citizens) scores.set(id, (scores.get(id) ?? 0) + value);
    }
    return Array.from(scores.entries())
      .map(([id, score]) => ({ id, score }))
      .sort((a, b) => b.score - a.score);
  }
}

export function batchDrama(events: readonly Pick<CivEvent, "kind" | "drama">[]): number {
  let total = 0;
  for (const event of events) total += eventDrama(event);
  return total;
}

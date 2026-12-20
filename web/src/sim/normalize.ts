import { normalizeKardashev, normalizeSettlementEnergy } from "../cosmos/normalize";
import { coldListsOf, normalizeCulture, normalizeExonyms, normalizeFaith, normalizeGuilds } from "../lore/normalize";
import { readColdLists } from "./coldLists";
import { normalizeRealm, realmSettlementFields } from "../realm/normalize";
import { netCeremonyFields, normalizeSaga } from "../saga/normalize";
import { normalizeContactList, normalizeEscapeRoute, normalizeKnown, normalizeMachine, normalizeProgress } from "../story/normalize";
import {
  GEO_LABEL_KINDS,
  MAP_KINDS,
  type Frame,
  type GameMode,
  type GeoLabel,
  type GeoLabelKind,
  type MapKind,
  type NetQuestion,
  type NetStatus,
  type PolicyWeights,
  type Settlement,
  type Stats,
  type TerrainView,
} from "./types";

type Loose<T> = { [K in keyof T]?: T[K] | null | undefined };

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizePolicy(policy: Loose<PolicyWeights> | null | undefined): PolicyWeights | null {
  if (typeof policy !== "object" || policy === null) return null;
  return {
    research_vs_food: numberOr(policy.research_vs_food, 0.5),
    share_vs_hoard: numberOr(policy.share_vs_hoard, 0.5),
    teach_vs_work: numberOr(policy.teach_vs_work, 0.5),
    explore_vs_stay: numberOr(policy.explore_vs_stay, 0.5),
    build_vs_gather: numberOr(policy.build_vs_gather, 0.5),
  };
}

function normalizeNetQuestion(question: Loose<NetQuestion> & Pick<NetQuestion, "id" | "topic">): NetQuestion {
  return {
    id: question.id,
    settlement: numberOrNull(question.settlement),
    topic: question.topic,
    tick: numberOr(question.tick, 0),
    answered: question.answered ?? null,
    answered_by: numberOrNull(question.answered_by),
    text: typeof question.text === "string" && question.text.trim().length > 0 ? question.text.slice(0, 280) : undefined,
    oracle_due_tick: typeof question.oracle_due_tick === "number" && question.oracle_due_tick > 0 ? question.oracle_due_tick : undefined,
    ...netCeremonyFields(question as Record<string, unknown>),
  };
}

export function normalizeNetStatus(value: unknown): NetStatus | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const status = value as Record<string, unknown>;
  if (typeof status.asking !== "boolean") return undefined;
  const waiting = Array.isArray(status.waiting_for) ? status.waiting_for.filter((entry): entry is string => typeof entry === "string").map((entry) => entry.slice(0, 200)).slice(0, 8) : [];
  return {
    asking: status.asking,
    waiting_for: waiting,
    next_question_tick: typeof status.next_question_tick === "number" ? status.next_question_tick : null,
    oracle_patience_days: typeof status.oracle_patience_days === "number" ? status.oracle_patience_days : null,
  };
}

function normalizeStats(stats: Loose<Stats>, fallbackMode: GameMode): Stats {
  return {
    population: numberOr(stats.population, 0),
    births: numberOr(stats.births, 0),
    deaths: numberOr(stats.deaths, 0),
    food_total: numberOr(stats.food_total, 0),
    houses: numberOr(stats.houses, 0),
    technologies: stats.technologies ?? [],
    agents: numberOr(stats.agents, 0),
    era: stats.era ?? "Stone",
    escape_rung: numberOr(stats.escape_rung, 0),
    max_rung: numberOr(stats.max_rung, numberOr(stats.escape_rung, 0)),
    escape_tick: numberOrNull(stats.escape_tick),
    scenario: stats.scenario ?? null,
    scenario_status: stats.scenario_status ?? null,
    mode: stats.mode ?? fallbackMode,
    firewall: numberOr(stats.firewall, 0),
    handshake_days: numberOr(stats.handshake_days, 0),
    net_answers: numberOr(stats.net_answers, 0),
    escape_route: normalizeEscapeRoute(stats.escape_route),
    machine: normalizeMachine(stats.machine),
  };
}

function normalizeSettlement(settlement: Loose<Settlement> & Pick<Settlement, "id" | "name">): Settlement {
  return {
    id: settlement.id,
    name: settlement.name,
    leader: settlement.leader ?? null,
    rule: settlement.rule ?? null,
    population: numberOr(settlement.population, 0),
    food: numberOr(settlement.food, 0),
    wood: numberOr(settlement.wood, 0),
    stone: numberOr(settlement.stone, 0),
    x: numberOr(settlement.x, 0),
    y: numberOr(settlement.y, 0),
    awareness: numberOr(settlement.awareness, 0),
    factions: {
      prophets: numberOr(settlement.factions?.prophets, 0),
      contrarians: numberOr(settlement.factions?.contrarians, 0),
    },
    culture: normalizeCulture(settlement.culture),
    relations: Array.isArray(settlement.relations) ? settlement.relations : [],
    policy: normalizePolicy(settlement.policy as Loose<PolicyWeights> | null | undefined),
    records: numberOr(settlement.records, 0),
    library: Array.isArray(settlement.library) ? settlement.library : [],
    parent: numberOrNull(settlement.parent),
    energy: normalizeSettlementEnergy(settlement.energy),
    known: normalizeKnown(settlement.known),
    progress: normalizeProgress(settlement.progress),
    faith: normalizeFaith(settlement.faith),
    founded_year: Math.max(0, Math.floor(numberOr(settlement.founded_year, 0))),
    peak_population: Math.max(numberOr(settlement.peak_population, 0), numberOr(settlement.population, 0)),
    translators: Math.max(0, Math.floor(numberOr(settlement.translators, 0))),
    exonyms: normalizeExonyms(settlement.exonyms),
    guilds: normalizeGuilds(settlement.guilds),
    ...realmSettlementFields(settlement as Record<string, unknown>),
  };
}

function normalizeLabel(raw: unknown): GeoLabel | null {
  if (typeof raw !== "object" || raw === null) return null;
  const label = raw as Record<string, unknown>;
  if (typeof label.name !== "string" || label.name.length === 0) return null;
  const kind = GEO_LABEL_KINDS.includes(label.kind as GeoLabelKind) ? (label.kind as GeoLabelKind) : "Region";
  return {
    name: label.name,
    kind,
    x: numberOr(label.x, 0),
    y: numberOr(label.y, 0),
    radius: Math.max(0, numberOr(label.radius, 0)),
  };
}

export function normalizeTerrain(raw: unknown): TerrainView {
  const loose = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const width = Math.max(0, Math.floor(numberOr(loose.width, 0)));
  const height = Math.max(0, Math.floor(numberOr(loose.height, 0)));
  const tiles = Array.isArray(loose.tiles) ? (loose.tiles as number[]) : [];
  const flagsRaw = Array.isArray(loose.flags) ? (loose.flags as unknown[]) : [];
  const flags = tiles.map((_, index) => {
    const value = flagsRaw[index];
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  });
  const map: MapKind = MAP_KINDS.includes(loose.map as MapKind) ? (loose.map as MapKind) : "Island";
  const labels = Array.isArray(loose.labels)
    ? loose.labels.map(normalizeLabel).filter((label): label is GeoLabel => label !== null)
    : [];
  return {
    width,
    height,
    tiles,
    map,
    flags,
    labels,
    lat_top: numberOr(loose.lat_top, 0),
    lon0: numberOr(loose.lon0, 0),
    deg_per_tile: numberOr(loose.deg_per_tile, 0),
  };
}

export function normalizeFrame(frame: Frame, fallbackMode: GameMode = "Freedom"): Frame {
  const loose = frame as Loose<Frame> & Pick<Frame, "tick">;
  const cold = loose.cold && typeof loose.cold === "object" && "split" in loose.cold ? { lists: coldListsOf(frame), meta: loose.cold } : readColdLists(frame);
  return {
    ...frame,
    ...cold.lists,
    ...normalizeRealm(frame as unknown as Record<string, unknown>),
    ...normalizeSaga(frame as unknown as Record<string, unknown>),
    cold: cold.meta,
    citizens: loose.citizens ?? [],
    buildings: loose.buildings ?? [],
    settlements: (loose.settlements ?? []).map(normalizeSettlement),
    tile_changes: loose.tile_changes ?? [],
    events: loose.events ?? [],
    stats: normalizeStats((loose.stats ?? {}) as Loose<Stats>, fallbackMode),
    directives: loose.directives ?? [],
    shock: loose.shock ?? null,
    net_questions: (loose.net_questions ?? []).map(normalizeNetQuestion),
    net_status: normalizeNetStatus(loose.net_status),
    weather_cells: Array.isArray(loose.weather_cells) ? loose.weather_cells.map(String) : undefined,
    local_season: typeof loose.local_season === "string" ? loose.local_season : undefined,
    kardashev: normalizeKardashev(loose.kardashev) ?? undefined,
    contact: Array.isArray(loose.contact) ? normalizeContactList(loose.contact) : undefined,
  };
}

import { coldListsOf } from "../lore/normalize";
import { COLD_LIST_KEYS, type Frame } from "../sim/types";

export const WEIRD_WORLDS = 10;
export const WEIRD_YEARS = 30;
export const PODIUM_SIZE = 3;
export const MAX_REASONS = 3;
const Z_CAP = 5;
const RARITY_BONUS = 3;
const REASON_MIN_STRENGTH = 1;
const IGNORED_KINDS: ReadonlySet<string> = new Set(["Season", "WeatherChange", "Birth", "Death"]);

export interface WorldMetrics {
  seed: number;
  years: number;
  kinds: Record<string, number>;
  populationPeak: number;
  populationFinal: number;
  births: number;
  deaths: number;
  settlementsPeak: number;
  writingYear: number | null;
  agricultureYear: number | null;
  maxRung: number;
  era: string;
  longestFamineStreak: number;
  extinctYear: number | null;
  firstYears?: Record<string, number>;
  feudYears?: number;
  hungerDeaths?: number;
  wonders?: number;
  tabooFamines?: number;
  propheciesKept?: number;
  houses?: number;
  extras?: Record<string, number>;
}

export interface WeirdReason {
  text: string;
  strength: number;
}

export interface WeirdScore {
  world: WorldMetrics;
  score: number;
  reasons: WeirdReason[];
}

export interface MetricsCollector {
  observe(frame: Frame, year: number, raw?: unknown): void;
  result(): WorldMetrics;
}

export const FEUD_KINDS = /Feud|Nemesis|Rival|Grudge|Duel|Vendetta/;
export const HUNGER_TEXT = /taboo|famine|starv|hunger/i;
export const WONDER_DONE = /Wonder/;
const WONDER_UNDONE = /Ruin|Fell|Fall|Collapse|Abandon|Begun|Started|Progress|Lost|Phase|Rising/;
export const TABOO_FAMINE_KINDS = /FamineDilemma|TabooFamine/;
const KNOWN_FRAME_KEYS: ReadonlySet<string> = new Set([
  "tick",
  "day",
  "season",
  "year",
  "weather",
  "citizens",
  "buildings",
  "settlements",
  "tile_changes",
  "stats",
  "events",
  "directives",
  "shock",
  "net_questions",
  "net_status",
  "weather_cells",
  "local_season",
  "sim_version",
  "kardashev",
  "contact",
  "cold",
  "religions",
  "caravans",
  "roads",
  "ties",
  "leagues",
  "herds",
  "hazards",
  "outbreaks",
  "climate",
  "cradle",
  "institutions",
  "councils",
  "writings",
  "endings",
  "capsule",
  "scenario_brief",
  ...COLD_LIST_KEYS,
]);
const KNOWN_STAT_KEYS: ReadonlySet<string> = new Set([
  "population",
  "births",
  "deaths",
  "food_total",
  "houses",
  "agents",
  "escape_rung",
  "max_rung",
  "escape_tick",
  "firewall",
  "handshake_days",
  "net_answers",
]);
const MAX_EXTRAS = 64;

function recordExtra(extras: Record<string, number>, key: string, value: number): void {
  if (!Number.isFinite(value)) return;
  const known = extras[key];
  if (known === undefined && Object.keys(extras).length >= MAX_EXTRAS) return;
  extras[key] = known === undefined ? value : Math.max(known, value);
}

export function observeExtras(extras: Record<string, number>, raw: unknown): void {
  if (typeof raw !== "object" || raw === null) return;
  const loose = raw as Record<string, unknown>;
  for (const [key, value] of Object.entries(loose)) {
    if (KNOWN_FRAME_KEYS.has(key)) continue;
    if (typeof value === "number") recordExtra(extras, key, value);
    else if (Array.isArray(value)) recordExtra(extras, key, value.length);
  }
  const stats = loose.stats;
  if (typeof stats !== "object" || stats === null) return;
  for (const [key, value] of Object.entries(stats as Record<string, unknown>)) {
    if (KNOWN_STAT_KEYS.has(key)) continue;
    if (typeof value === "number") recordExtra(extras, `stats.${key}`, value);
    else if (Array.isArray(value)) recordExtra(extras, `stats.${key}`, value.length);
  }
}

function feudKey(kind: string, citizens: readonly number[]): string {
  if (citizens.length >= 2) return citizens.slice(0, 2).sort((a, b) => a - b).join("-");
  return `${kind}:${citizens[0] ?? "?"}`;
}

export function isHungerDeath(kind: string, text: string): boolean {
  if (kind === "Death") return HUNGER_TEXT.test(text);
  return /Taboo|Famine|Starv/.test(kind) && /Death|Died|Starv/.test(kind);
}

export function isWonderDone(kind: string, text: string): boolean {
  if (!WONDER_DONE.test(kind) && !/\bwonder\b/i.test(text)) return false;
  return !WONDER_UNDONE.test(kind);
}

export function createMetricsCollector(seed: number): MetricsCollector {
  const seen = new Set<number>();
  const kinds: Record<string, number> = {};
  const firstYears: Record<string, number> = {};
  const feuds = new Map<string, { first: number; last: number }>();
  const extras: Record<string, number> = {};
  let feudYears = 0;
  let hungerDeaths = 0;
  let wonders = 0;
  let tabooFamines = 0;
  const completedWonders = new Set<number>();
  const keptProphecies = new Set<number>();
  let houses = 0;
  let years = 0;
  let populationPeak = 0;
  let populationFinal = 0;
  let births = 0;
  let deaths = 0;
  let settlementsPeak = 0;
  let writingYear: number | null = null;
  let agricultureYear: number | null = null;
  let maxRung = 0;
  let era = "Stone";
  let famineStreak = 0;
  let longestFamineStreak = 0;
  let extinctYear: number | null = null;
  return {
    observe(frame, year, raw) {
      years = Math.max(years, year);
      let famineThisYear = false;
      for (const event of frame.events) {
        if (seen.has(event.id)) continue;
        seen.add(event.id);
        const kind = String(event.kind);
        kinds[kind] = (kinds[kind] ?? 0) + 1;
        if (firstYears[kind] === undefined) firstYears[kind] = year;
        if (kind === "Famine") famineThisYear = true;
        const text = typeof event.text === "string" ? event.text : "";
        if (isHungerDeath(kind, text)) hungerDeaths += 1;
        if (isWonderDone(kind, text)) wonders += 1;
        if (TABOO_FAMINE_KINDS.test(kind)) tabooFamines += 1;
        if (FEUD_KINDS.test(kind)) {
          const key = feudKey(kind, Array.isArray(event.citizens) ? event.citizens : []);
          const tick = Number.isFinite(event.tick) ? event.tick : 0;
          const span = feuds.get(key) ?? { first: tick, last: tick };
          span.first = Math.min(span.first, tick);
          span.last = Math.max(span.last, tick);
          feuds.set(key, span);
          feudYears = Math.max(feudYears, (span.last - span.first) / 720);
        }
      }
      if (raw !== undefined) observeExtras(extras, raw);
      const lore = coldListsOf(frame);
      for (const wonder of lore.wonders) if (wonder.completed_year !== null || wonder.phase === "Complete") completedWonders.add(wonder.id);
      for (const prophecy of lore.prophecies) if (prophecy.status === "Kept") keptProphecies.add(prophecy.id);
      houses = Math.max(houses, lore.houses.length);
      const nowYear = Number.isFinite(frame.year) && frame.year > 0 ? frame.year : year;
      for (const rivalry of lore.rivalries) feudYears = Math.max(feudYears, nowYear - rivalry.since_year);
      famineStreak = famineThisYear ? famineStreak + 1 : 0;
      longestFamineStreak = Math.max(longestFamineStreak, famineStreak);
      const stats = frame.stats;
      populationFinal = stats.population;
      populationPeak = Math.max(populationPeak, stats.population);
      births = Math.max(births, stats.births, kinds.Birth ?? 0);
      deaths = Math.max(deaths, stats.deaths, kinds.Death ?? 0);
      settlementsPeak = Math.max(settlementsPeak, frame.settlements.length);
      maxRung = Math.max(maxRung, stats.max_rung, stats.escape_rung);
      era = String(stats.era);
      const known = new Set<string>(stats.technologies.map(String));
      if (writingYear === null && known.has("Writing")) writingYear = year;
      if (agricultureYear === null && known.has("Agriculture")) agricultureYear = year;
      if (extinctYear === null && stats.population === 0) extinctYear = year;
    },
    result() {
      return {
        seed,
        years,
        kinds: { ...kinds },
        populationPeak,
        populationFinal,
        births,
        deaths,
        settlementsPeak,
        writingYear,
        agricultureYear,
        maxRung,
        era,
        longestFamineStreak,
        extinctYear,
        firstYears: { ...firstYears },
        feudYears: Math.round(feudYears * 10) / 10,
        hungerDeaths,
        wonders: Math.max(wonders, completedWonders.size),
        tabooFamines,
        propheciesKept: Math.max(keptProphecies.size, kinds.ProphecyKept ?? 0),
        houses,
        extras: { ...extras },
      };
    },
  };
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] as number) : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

export function robustZ(value: number, cohort: readonly number[]): number {
  const center = median(cohort);
  const mad = median(cohort.map((entry) => Math.abs(entry - center)));
  return (value - center) / (mad + 1);
}

const KIND_PLURALS: Record<string, string> = {
  Famine: "famines",
  Raid: "raids",
  Schism: "schisms",
  Exiled: "exiles",
  TechLost: "lost techs",
  Shock: "shocks",
  Discovery: "discoveries",
  Migration: "migrations",
  Festival: "festivals",
  Pairing: "pairings",
  LeaderChosen: "new leaders",
  SettlementFounded: "settlements founded",
  Truce: "truces",
  ProphetRose: "prophets",
  AgentSaid: "agent words",
  War: "wars",
  Battle: "battles",
  Flood: "floods",
  Wildfire: "wildfires",
  Earthquake: "earthquakes",
  Outbreak: "outbreaks",
  FaithBorn: "faiths born",
  FaithSchism: "schisms of faith",
  Omen: "omens",
  CraftLost: "lost crafts",
  Exodus: "exoduses",
  Alliance: "marriage alliances",
  NetCeremony: "Net ceremonies",
  NetFolly: "false answers followed",
  InstitutionFounded: "institutions founded",
  DiaryFound: "diaries found",
  Reading: "readings aloud",
  Pressure: "pressures",
  LetterDelivered: "letters delivered",
  AgentsTalked: "talks between strangers",
  CouncilFormed: "councils",
  DoctrineRetold: "doctrines retold",
};

const KIND_SINGULARS: Record<string, string> = {
  Famine: "a famine",
  Raid: "a raid",
  Schism: "a schism",
  Exiled: "an exile",
  TechLost: "lost knowledge",
  Shock: "a shock",
  Truce: "a truce",
  ProphetRose: "a prophet",
  Escape: "an escape",
  ClimateCrisis: "a climate crisis",
  War: "a war",
  Battle: "a battle",
  FirstContact: "first contact",
  Exodus: "an exodus",
  League: "a confederation",
  FaithSchism: "a schism of faith",
  CraftLost: "a lost craft",
  Earthquake: "an earthquake",
  Outbreak: "an outbreak",
  DistantCradle: "a distant cradle",
  Ending: "an ending",
  CapsuleFound: "a time capsule dug up",
  CapsuleBuried: "a buried time capsule",
  Charlatan: "a charlatan",
  OracleTrusted: "a trusted oracle",
  Pressure: "a pressure",
  KnowingStranger: "a stranger who knew things",
  SkyDecided: "a sky decision",
  NetFolly: "a false answer",
  NetCeremony: "a Net ceremony",
};

export function humanizeKind(kind: string): string {
  return kind.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}

function kindPlural(kind: string): string {
  return KIND_PLURALS[kind] ?? `${humanizeKind(kind)} events`;
}

function kindSingular(kind: string): string {
  return KIND_SINGULARS[kind] ?? `${humanizeKind(kind)} events`;
}

interface ScalarMetric {
  key: string;
  value(world: WorldMetrics): number;
  most(value: number): string;
  fewest: ((value: number) => string) | null;
}

const SCALARS: readonly ScalarMetric[] = [
  { key: "deaths", value: (world) => world.deaths, most: (value) => `most deaths: ${value}`, fewest: (value) => `fewest deaths: ${value}` },
  { key: "births", value: (world) => world.births, most: (value) => `most births: ${value}`, fewest: (value) => `fewest births: ${value}` },
  { key: "populationPeak", value: (world) => world.populationPeak, most: (value) => `biggest crowd: ${value} at the peak`, fewest: (value) => `smallest peak: ${value} people` },
  { key: "populationFinal", value: (world) => world.populationFinal, most: (value) => `most people at the end: ${value}`, fewest: (value) => `fewest left at the end: ${value}` },
  { key: "settlementsPeak", value: (world) => world.settlementsPeak, most: (value) => `most settlements: ${value}`, fewest: null },
  { key: "maxRung", value: (world) => world.maxRung, most: (value) => `highest Escape rung: ${value}`, fewest: null },
  {
    key: "longestFamineStreak",
    value: (world) => world.longestFamineStreak,
    most: (value) => `longest famine streak: ${value} ${value === 1 ? "year" : "years"}`,
    fewest: null,
  },
];

interface YearMetric {
  key: string;
  tech: string;
  value(world: WorldMetrics): number | null;
}

const YEAR_METRICS: readonly YearMetric[] = [
  { key: "writingYear", tech: "Writing", value: (world) => world.writingYear },
  { key: "agricultureYear", tech: "Agriculture", value: (world) => world.agricultureYear },
];

function cohortKinds(worlds: readonly WorldMetrics[]): string[] {
  const kinds = new Set<string>();
  for (const world of worlds) for (const kind of Object.keys(world.kinds)) if (!IGNORED_KINDS.has(kind)) kinds.add(kind);
  return Array.from(kinds).sort();
}

function capped(z: number): number {
  return Math.min(Z_CAP, Math.abs(z));
}

function uniqueExtreme(values: readonly number[], index: number, pick: "max" | "min"): boolean {
  const own = values[index] as number;
  const target = pick === "max" ? Math.max(...values) : Math.min(...values);
  if (own !== target) return false;
  return values.filter((value) => value === target).length === 1;
}

function scoreWorld(worlds: readonly WorldMetrics[], index: number, kinds: readonly string[]): WeirdScore {
  const world = worlds[index] as WorldMetrics;
  const reasons: WeirdReason[] = [];
  let score = 0;
  const solo = worlds.length > 1;

  for (const metric of SCALARS) {
    const values = worlds.map(metric.value);
    const own = values[index] as number;
    const z = robustZ(own, values);
    score += capped(z);
    if (!solo || capped(z) < REASON_MIN_STRENGTH) continue;
    if (metric.key === "populationFinal" && world.extinctYear !== null) continue;
    if (z > 0 && uniqueExtreme(values, index, "max")) reasons.push({ text: metric.most(own), strength: capped(z) });
    else if (z < 0 && metric.fewest && uniqueExtreme(values, index, "min")) reasons.push({ text: metric.fewest(own), strength: capped(z) });
  }

  for (const metric of YEAR_METRICS) {
    const neverValue = Math.max(1, ...worlds.map((entry) => entry.years)) + 5;
    const raw = worlds.map(metric.value);
    const values = raw.map((value) => value ?? neverValue);
    const own = raw[index] ?? null;
    const z = robustZ(values[index] as number, values);
    score += capped(z);
    if (!solo || capped(z) < REASON_MIN_STRENGTH) continue;
    const learned = raw.filter((value): value is number => value !== null);
    if (own !== null && z < 0 && uniqueExtreme(values, index, "min")) {
      reasons.push({ text: `${metric.tech} in year ${own}, fastest`, strength: capped(z) });
    } else if (own === null && learned.length * 2 > worlds.length) {
      reasons.push({ text: `never found ${metric.tech}`, strength: capped(z) });
    }
  }

  for (const kind of kinds) {
    const values = worlds.map((entry) => entry.kinds[kind] ?? 0);
    const own = values[index] as number;
    const z = robustZ(own, values);
    score += capped(z);
    const holders = values.filter((value) => value > 0).length;
    if (solo && own > 0 && holders === 1) {
      score += RARITY_BONUS;
      reasons.push({ text: `only world with ${kindSingular(kind)}`, strength: RARITY_BONUS + capped(z) });
      continue;
    }
    if (solo && own > 0 && z >= REASON_MIN_STRENGTH && uniqueExtreme(values, index, "max")) {
      reasons.push({ text: `most ${kindPlural(kind)}: ${own}`, strength: capped(z) });
    }
  }

  if (world.extinctYear !== null) {
    const extinctions = worlds.filter((entry) => entry.extinctYear !== null).length;
    if (solo && extinctions * 2 <= worlds.length) {
      score += RARITY_BONUS;
      reasons.push({ text: `everyone was gone by year ${world.extinctYear}`, strength: Z_CAP + RARITY_BONUS });
    }
  }

  reasons.sort((a, b) => b.strength - a.strength || a.text.localeCompare(b.text));
  return { world, score: Math.round(score * 10) / 10, reasons: reasons.slice(0, MAX_REASONS) };
}

export function scoreWeirdness(worlds: readonly WorldMetrics[]): WeirdScore[] {
  const kinds = cohortKinds(worlds);
  return worlds
    .map((_, index) => scoreWorld(worlds, index, kinds))
    .sort((a, b) => b.score - a.score || a.world.seed - b.world.seed);
}

export interface Podium {
  podium: WeirdScore[];
  rest: WeirdScore[];
}

export function podiumOf(worlds: readonly WorldMetrics[]): Podium {
  const ranked = scoreWeirdness(worlds);
  return { podium: ranked.slice(0, PODIUM_SIZE), rest: ranked.slice(PODIUM_SIZE) };
}

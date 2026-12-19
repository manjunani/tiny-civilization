import {
  BODY_KINDS,
  CAP_REASONS,
  CLIMBERS,
  COSMOS_EVENT_KINDS,
  ENDINGS,
  ENERGY_SOURCES,
  GATES,
  HOME_KINDS,
  LAUNCH_STATUSES,
  LINK_KINDS,
  LOCI,
  MAX_TIER,
  PHASES,
  PULSE_KINDS,
  ROUTES,
  SITE_STATUSES,
  type AlleleShare,
  type Body,
  type BodyTable,
  type Colony,
  type CosmosEvent,
  type CosmosFrameTail,
  type CosmosView,
  type GalaxyView,
  type Hero,
  type HeroSummary,
  type Kardashev,
  type KardashevSourceShare,
  type KardashevTier,
  type KPoint,
  type Launch,
  type Locus,
  type PlanetLink,
  type PlanetView,
  type Pulse,
  type SettlementEnergy,
  type Signal,
  type SystemSite,
  type SystemView,
  type TierMark,
  type UniverseSummary,
  type UniverseView,
  type ViewDetail,
} from "./contract";

type Raw = Record<string, unknown>;

function record(value: unknown): Raw | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function numOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

function oneOfOrNull<T extends string>(options: readonly T[], value: unknown): T | null {
  return options.includes(value as T) ? (value as T) : null;
}

function mapList<T>(value: unknown, map: (raw: Raw) => T | null): T[] {
  const result: T[] = [];
  for (const entry of list(value)) {
    const raw = record(entry);
    if (!raw) continue;
    const mapped = map(raw);
    if (mapped !== null) result.push(mapped);
  }
  return result;
}

export function tierOf(value: unknown): KardashevTier {
  const tier = Math.floor(num(value, 0));
  return Math.max(0, Math.min(MAX_TIER, tier)) as KardashevTier;
}

function detailOf(value: unknown): ViewDetail {
  return value === "summary" ? "summary" : "full";
}

export function normalizeKardashev(value: unknown): Kardashev | null {
  const raw = record(value);
  if (!raw || typeof raw.milli !== "number" || !Number.isFinite(raw.milli)) return null;
  const sources = mapList<KardashevSourceShare>(raw.sources, (source) => {
    const kind = oneOfOrNull(ENERGY_SOURCES, source.kind);
    return kind ? { kind, millidex: num(source.millidex) } : null;
  }).sort((a, b) => b.millidex - a.millidex);
  const gate = record(raw.next_gate);
  const gateName = gate ? oneOfOrNull(GATES, gate.name) : null;
  return {
    milli: Math.round(raw.milli),
    tier: tierOf(raw.tier),
    millidex: num(raw.millidex),
    climber: oneOf(CLIMBERS, raw.climber, "Humans"),
    capped_by: oneOfOrNull(CAP_REASONS, raw.capped_by),
    sources,
    next_gate: gate && gateName ? { name: gateName, progress_milli: Math.max(0, Math.min(1000, num(gate.progress_milli))) } : null,
  };
}

export function normalizeSettlementEnergy(value: unknown): SettlementEnergy | undefined {
  const raw = record(value);
  if (!raw) return undefined;
  return { capture: num(raw.capture), use: num(raw.use) };
}

export function normalizeCosmosEvent(raw: Raw): CosmosEvent | null {
  const kind = oneOfOrNull(COSMOS_EVENT_KINDS, raw.kind);
  if (!kind || typeof raw.id !== "number") return null;
  return {
    id: raw.id,
    turn: num(raw.turn),
    year: num(raw.year),
    kind,
    tier: tierOf(raw.tier),
    text: text(raw.text),
    colony: numOrNull(raw.colony),
    hero: numOrNull(raw.hero),
    body: numOrNull(raw.body),
    star: numOrNull(raw.star),
  };
}

function normalizeColony(raw: Raw): Colony | null {
  if (typeof raw.id !== "number") return null;
  const home = record(raw.home);
  return {
    id: raw.id,
    name: text(raw.name, `Colony ${raw.id}`),
    home: { kind: oneOf(HOME_KINDS, home?.kind, "Body"), id: num(home?.id) },
    parent: numOrNull(raw.parent),
    population: num(raw.population),
    millidex: num(raw.millidex),
    alleles: list(raw.alleles).map((locus) => list(locus).map((value) => num(value))),
    known: list(raw.known).filter((entry): entry is string => typeof entry === "string"),
    culture: mapList(raw.culture, (entry) => (typeof entry.name === "string" ? { name: entry.name, weight_milli: num(entry.weight_milli) } : null)),
    loyalty_milli: num(raw.loyalty_milli, 1000),
    founder: numOrNull(raw.founder),
    founded_turn: num(raw.founded_turn),
  };
}

function normalizeHero(raw: Raw): Hero | null {
  if (typeof raw.id !== "number") return null;
  const ancestor = record(raw.ancestor);
  return {
    id: raw.id,
    name: text(raw.name, `Hero ${raw.id}`),
    colony: numOrNull(raw.colony),
    tier: tierOf(raw.tier),
    turn: num(raw.turn),
    year: num(raw.year),
    deed: text(raw.deed),
    locus: oneOf(LOCI, raw.locus, "MARK"),
    allele: text(raw.allele),
    ancestor: ancestor && typeof ancestor.id === "number" ? { id: ancestor.id, name: text(ancestor.name, `#${ancestor.id}`) } : null,
  };
}

function normalizePlanet(value: unknown): PlanetView | undefined {
  const raw = record(value);
  if (!raw) return undefined;
  return {
    detail: detailOf(raw.detail),
    population: num(raw.population),
    grid_share_milli: num(raw.grid_share_milli),
    clean_milli: num(raw.clean_milli),
    carbon_ppm: num(raw.carbon_ppm, 280),
    warming_milli_c: num(raw.warming_milli_c),
    flooded_tiles: num(raw.flooded_tiles),
    mirrors: num(raw.mirrors),
    links: mapList<PlanetLink>(raw.links, (link) =>
      typeof link.a === "number" && typeof link.b === "number" ? { a: link.a, b: link.b, kind: oneOf(LINK_KINDS, link.kind, "Grid") } : null,
    ),
  };
}

function normalizeSystem(value: unknown): SystemView | undefined {
  const raw = record(value);
  if (!raw) return undefined;
  return {
    detail: detailOf(raw.detail),
    swarm_share_milli: num(raw.swarm_share_milli),
    swarm_collectors: num(raw.swarm_collectors),
    sites: mapList<SystemSite>(raw.sites, (site) =>
      typeof site.body === "number"
        ? { body: site.body, colony: numOrNull(site.colony), population: num(site.population), status: oneOf(SITE_STATUSES, site.status, "Empty") }
        : null,
    ),
    launches: mapList<Launch>(raw.launches, (launch) =>
      typeof launch.id === "number"
        ? {
            id: launch.id,
            from: num(launch.from),
            to: num(launch.to),
            launched_turn: num(launch.launched_turn),
            arrive_turn: num(launch.arrive_turn),
            status: oneOf(LAUNCH_STATUSES, launch.status, "InFlight"),
            hero: numOrNull(launch.hero),
          }
        : null,
    ),
  };
}

function normalizeGalaxy(value: unknown): GalaxyView | undefined {
  const raw = record(value);
  if (!raw) return undefined;
  return {
    detail: detailOf(raw.detail),
    home_star: num(raw.home_star),
    stars_total: num(raw.stars_total),
    stars_reached: num(raw.stars_reached),
    ships_in_flight: num(raw.ships_in_flight),
    messages_in_flight: num(raw.messages_in_flight),
    owners: mapList(raw.owners, (owner) =>
      typeof owner.owner === "number"
        ? { owner: owner.owner, colony: num(owner.colony), name: text(owner.name, `Front ${owner.owner}`), hue: num(owner.hue) }
        : null,
    ),
  };
}

function normalizeMarks(value: unknown): TierMark[] {
  return mapList<TierMark>(value, (mark) => ({ tier: tierOf(mark.tier), turn: num(mark.turn), year: num(mark.year) })).sort(
    (a, b) => a.tier - b.tier,
  );
}

function normalizeUniverse(value: unknown): UniverseView | undefined {
  const raw = record(value);
  if (!raw) return undefined;
  return {
    detail: detailOf(raw.detail),
    galaxies_total: num(raw.galaxies_total),
    galaxies_reached: num(raw.galaxies_reached),
    galaxies_reachable: num(raw.galaxies_reachable),
    captured_milli: num(raw.captured_milli),
    horizon_milli: num(raw.horizon_milli),
    k_curve: mapList<KPoint>(raw.k_curve, (point) => ({ year: num(point.year), milli: num(point.milli) })),
    marks: normalizeMarks(raw.marks),
  };
}

const EMPTY_KARDASHEV: Kardashev = {
  milli: 0,
  tier: 0,
  millidex: 0,
  climber: "Humans",
  capped_by: null,
  sources: [],
  next_gate: null,
};

export function normalizeCosmos(value: unknown): CosmosView {
  const raw = record(value) ?? {};
  const view: CosmosView = {
    phase: oneOf(PHASES, raw.phase, "Earth"),
    tier: tierOf(raw.tier),
    turn: num(raw.turn),
    turn_years: num(raw.turn_years),
    year: num(raw.year),
    kardashev: normalizeKardashev(raw.kardashev) ?? EMPTY_KARDASHEV,
    colonies: mapList(raw.colonies, normalizeColony),
    heroes: mapList(raw.heroes, normalizeHero),
    events: mapList(raw.events, normalizeCosmosEvent),
  };
  const planet = normalizePlanet(raw.planet);
  const system = normalizeSystem(raw.system);
  const galaxy = normalizeGalaxy(raw.galaxy);
  const universe = normalizeUniverse(raw.universe);
  if (planet) view.planet = planet;
  if (system) view.system = system;
  if (galaxy) view.galaxy = galaxy;
  if (universe) view.universe = universe;
  return view;
}

export function normalizeBodies(value: unknown): BodyTable {
  const raw = record(value) ?? {};
  const bodies = mapList<Body>(raw.bodies, (body) =>
    typeof body.id === "number"
      ? {
          id: body.id,
          name: text(body.name, `Body ${body.id}`),
          kind: oneOf(BODY_KINDS, body.kind, "Planet"),
          parent: numOrNull(body.parent),
          orbit_micro_au: Math.max(0, num(body.orbit_micro_au)),
          period_hours: Math.max(0, num(body.period_hours)),
          phase_milli: num(body.phase_milli),
          radius_km: Math.max(0, num(body.radius_km)),
          gravity_milli: num(body.gravity_milli),
        }
      : null,
  );
  return { version: num(raw.version, 1), bodies };
}

export function normalizeFrameTail(value: unknown): CosmosFrameTail {
  const raw = record(value) ?? {};
  return {
    signals: mapList<Signal>(raw.signals, (signal) =>
      typeof signal.star === "number" ? { star: signal.star, born_turn: num(signal.born_turn), speed_milli_c: num(signal.speed_milli_c, 1000) } : null,
    ),
    pulses: mapList<Pulse>(raw.pulses, (pulse) =>
      typeof pulse.from === "number" && typeof pulse.to === "number"
        ? {
            from: pulse.from,
            to: pulse.to,
            sent_turn: num(pulse.sent_turn),
            arrive_turn: num(pulse.arrive_turn),
            kind: oneOf(PULSE_KINDS, pulse.kind, "News"),
          }
        : null,
    ),
    events: mapList(raw.events, normalizeCosmosEvent),
  };
}

export function normalizeUniverseSummary(value: unknown): UniverseSummary {
  const raw = record(value) ?? {};
  const parent = record(raw.parent);
  const summary: UniverseSummary = {
    seed: num(raw.seed),
    peak_milli: num(raw.peak_milli),
    tier_turns: normalizeMarks(raw.tier_turns),
    climber: oneOf(CLIMBERS, raw.climber, "Humans"),
    route: oneOfOrNull(ROUTES, raw.route),
    top_alleles: mapList<AlleleShare>(raw.top_alleles, (entry) => {
      const locus = oneOfOrNull<Locus>(LOCI, entry.locus);
      return locus ? { locus, allele: text(entry.allele), freq_milli: num(entry.freq_milli) } : null;
    }),
    heroes: mapList<HeroSummary>(raw.heroes, (hero) => ({ name: text(hero.name), deed: text(hero.deed), tier: tierOf(hero.tier), year: num(hero.year) })),
    ending: oneOf(ENDINGS, raw.ending, "Running"),
    years: num(raw.years),
    k_curve: list(raw.k_curve).map((value) => num(value)),
  };
  if (parent && typeof parent.seed === "number") summary.parent = { seed: parent.seed, slot: num(parent.slot), tick: num(parent.tick) };
  return summary;
}

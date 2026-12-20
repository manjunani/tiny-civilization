type Loose = Record<string, unknown>;

export const SPECTATOR_COLD_KEYS = [
  "legend",
  "names",
  "buildings",
  "settlements",
  "weather_cells",
  "kardashev",
  "wonders",
  "houses",
  "rivalries",
  "prophecies",
  "graves",
  "stones",
  "ruins",
  "religions",
  "roads",
  "ties",
  "leagues",
  "herds",
  "hazards",
  "outbreaks",
  "climate",
  "cradle",
  "net_questions",
  "institutions",
  "councils",
  "writings",
  "endings",
  "capsule",
  "scenario_brief",
] as const;
export type SpectatorColdKey = (typeof SPECTATOR_COLD_KEYS)[number];

const OBJECT_KEYS: ReadonlySet<SpectatorColdKey> = new Set(["legend", "kardashev", "climate", "cradle", "capsule", "scenario_brief"]);
const FRAME_KEYS: readonly SpectatorColdKey[] = SPECTATOR_COLD_KEYS.filter((key) => key !== "legend" && key !== "names");
const COMPACT_ONLY_KEYS = ["cold", "cold_versions", "settlement_stats", "compact", "versions", "list_versions"] as const;

export interface Legend {
  citizenFields: string[];
  settlementFields: string[];
  occupations: string[];
  goals: string[];
  flags: { agent: number; dormant: number; sick: number };
}

export const DEFAULT_LEGEND: Legend = {
  citizenFields: ["id", "x", "y", "occupation", "goal", "health", "hunger", "energy", "age", "settlement", "flags"],
  settlementFields: ["id", "population", "food", "wood", "stone", "awareness", "faith", "sick"],
  occupations: ["Gatherer", "Farmer", "Woodcutter", "Miner", "Builder", "Scholar", "Leader", "Child", "Elder", "Translator", "Priest", "Merchant", "Bard", "Herder"],
  goals: ["Idle", "Wander", "Explore", "Gather", "Eat", "Rest", "Chop", "Mine", "Till", "Plant", "Harvest", "Build", "Deposit", "Withdraw", "Socialise", "Teach", "Research", "Migrate", "GoHome", "MoveTo", "Give"],
  flags: { agent: 1, dormant: 2, sick: 4 },
};

const STAT_FIELDS: ReadonlySet<string> = new Set(["population", "food", "wood", "stone", "awareness", "faith", "sick"]);
const NAME_CHARS = 80;
const MAX_NAMES = 20_000;

interface NameEntry {
  name: string;
  mark: number;
  house: number | null;
}

function isRecord(value: unknown): value is Loose {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function version(value: unknown): number | null {
  const number = finite(value);
  return number === null || number < 0 ? null : number;
}

function stringList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value) || value.length === 0) return fallback;
  return value.map((entry) => (typeof entry === "string" ? entry.slice(0, 40) : ""));
}

export function readLegend(value: unknown): Legend {
  if (!isRecord(value)) return DEFAULT_LEGEND;
  const flags = isRecord(value.flags) ? value.flags : {};
  return {
    citizenFields: stringList(value.citizen_fields, DEFAULT_LEGEND.citizenFields),
    settlementFields: stringList(value.settlement_fields, DEFAULT_LEGEND.settlementFields),
    occupations: stringList(value.occupations, DEFAULT_LEGEND.occupations),
    goals: stringList(value.goals, DEFAULT_LEGEND.goals),
    flags: {
      agent: finite(flags.agent) ?? DEFAULT_LEGEND.flags.agent,
      dormant: finite(flags.dormant) ?? DEFAULT_LEGEND.flags.dormant,
      sick: finite(flags.sick) ?? DEFAULT_LEGEND.flags.sick,
    },
  };
}

function positions(fields: readonly string[]): Map<string, number> {
  const map = new Map<string, number>();
  fields.forEach((field, index) => {
    if (!map.has(field)) map.set(field, index);
  });
  return map;
}

function namesFromRows(rows: unknown): Map<number, NameEntry> {
  const names = new Map<number, NameEntry>();
  if (!Array.isArray(rows)) return names;
  for (const row of rows) {
    if (names.size >= MAX_NAMES) break;
    if (!Array.isArray(row)) continue;
    const id = finite(row[0]);
    if (id === null) continue;
    const house = finite(row[3]);
    names.set(id, {
      name: typeof row[1] === "string" ? row[1].slice(0, NAME_CHARS) : "",
      mark: finite(row[2]) ?? 0,
      house: house === null || house <= 0 ? null : house,
    });
  }
  return names;
}

function namesFromCitizens(citizens: unknown): Map<number, NameEntry> {
  const names = new Map<number, NameEntry>();
  if (!Array.isArray(citizens)) return names;
  for (const citizen of citizens) {
    if (names.size >= MAX_NAMES) break;
    if (!isRecord(citizen)) continue;
    const id = finite(citizen.id);
    if (id === null) continue;
    const house = finite(citizen.house);
    names.set(id, {
      name: typeof citizen.name === "string" ? citizen.name.slice(0, NAME_CHARS) : "",
      mark: finite(citizen.mark) ?? 0,
      house: house === null || house <= 0 ? null : house,
    });
  }
  return names;
}

function payloadOf(value: unknown): { version: number | null; items: unknown } | null {
  if (!isRecord(value) || !("items" in value)) return null;
  return { version: version(value.version), items: value.items };
}

export interface DecodeResult {
  frame: Loose;
  gaps: SpectatorColdKey[];
}

export class CompactDecoder {
  private readonly lists = new Map<SpectatorColdKey, unknown>();
  private readonly versions = new Map<SpectatorColdKey, number>();
  private legend: Legend = DEFAULT_LEGEND;
  private citizenAt = positions(DEFAULT_LEGEND.citizenFields);
  private settlementAt = positions(DEFAULT_LEGEND.settlementFields);
  private names = new Map<number, NameEntry>();

  reset(): void {
    this.lists.clear();
    this.versions.clear();
    this.setLegend(DEFAULT_LEGEND);
    this.names = new Map();
  }

  heldVersion(key: SpectatorColdKey): number | undefined {
    return this.versions.get(key);
  }

  acceptFull(raw: Loose): Loose {
    this.reset();
    this.adopt(raw, true);
    return stripCompactKeys(raw);
  }

  adoptCold(raw: Loose): void {
    this.adopt(raw, false);
  }

  decodeCompact(raw: Loose): DecodeResult {
    const cold = isRecord(raw.cold) ? raw.cold : {};
    for (const key of SPECTATOR_COLD_KEYS) {
      const payload = payloadOf(cold[key]);
      if (payload === null) continue;
      const held = this.versions.get(key);
      if (payload.version !== null && held !== undefined && payload.version < held) continue;
      this.store(key, payload.items);
      if (payload.version !== null) this.versions.set(key, payload.version);
    }
    const gaps: SpectatorColdKey[] = [];
    const offered = isRecord(raw.cold_versions) ? raw.cold_versions : {};
    for (const key of SPECTATOR_COLD_KEYS) {
      const value = version(offered[key]);
      if (value === null) continue;
      const held = this.versions.get(key);
      if (held === undefined ? key !== "legend" : value > held) gaps.push(key);
    }
    const frame = stripCompactKeys(raw);
    frame.citizens = this.decodeCitizens(raw.citizens);
    for (const key of FRAME_KEYS) {
      const value = key === "settlements" ? this.overlayStats(raw.settlement_stats) : this.lists.get(key);
      if (value === undefined || value === null) {
        if (OBJECT_KEYS.has(key)) delete frame[key];
        else frame[key] = [];
        continue;
      }
      frame[key] = value;
    }
    return { frame, gaps };
  }

  private adopt(raw: Loose, everything: boolean): void {
    const offered = isRecord(raw.cold_versions) ? raw.cold_versions : {};
    for (const key of SPECTATOR_COLD_KEYS) {
      if (key === "legend") continue;
      const incoming = version(offered[key]);
      const held = this.versions.get(key);
      if (!everything && incoming !== null && held !== undefined && incoming < held) continue;
      if (!everything && incoming === null) continue;
      if (key === "names") this.names = namesFromCitizens(raw.citizens);
      else this.lists.set(key, key in raw ? raw[key] : OBJECT_KEYS.has(key) ? null : []);
      if (incoming !== null) this.versions.set(key, incoming);
    }
    const legendVersion = version(offered.legend);
    if (legendVersion !== null && !this.versions.has("legend")) this.versions.set("legend", legendVersion);
  }

  private store(key: SpectatorColdKey, items: unknown): void {
    if (key === "legend") {
      this.setLegend(readLegend(items));
      return;
    }
    if (key === "names") {
      this.names = namesFromRows(items);
      return;
    }
    this.lists.set(key, items);
  }

  private setLegend(legend: Legend): void {
    this.legend = legend;
    this.citizenAt = positions(legend.citizenFields);
    this.settlementAt = positions(legend.settlementFields);
  }

  private decodeCitizens(rows: unknown): Loose[] {
    if (!Array.isArray(rows)) return [];
    const at = this.citizenAt;
    const read = (row: unknown[], field: string): unknown => {
      const index = at.get(field);
      return index === undefined ? undefined : row[index];
    };
    const number = (row: unknown[], field: string, fallback = 0): number => finite(read(row, field)) ?? fallback;
    const { occupations, goals, flags } = this.legend;
    const citizens: Loose[] = [];
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const id = finite(read(row, "id"));
      if (id === null) continue;
      const occupation = occupations[number(row, "occupation", -1)] ?? DEFAULT_LEGEND.occupations[0];
      const goal = goals[number(row, "goal", -1)] ?? DEFAULT_LEGEND.goals[0];
      const settlement = number(row, "settlement");
      const bits = number(row, "flags");
      const named = this.names.get(id);
      const citizen: Loose = {
        id,
        x: number(row, "x"),
        y: number(row, "y"),
        occupation: occupation || DEFAULT_LEGEND.occupations[0],
        goal: goal || DEFAULT_LEGEND.goals[0],
        health: number(row, "health"),
        hunger: number(row, "hunger"),
        energy: number(row, "energy"),
        age: number(row, "age"),
        settlement: settlement > 0 ? settlement : null,
        agent: (bits & flags.agent) !== 0,
      };
      if ((bits & flags.dormant) !== 0) citizen.dormant = true;
      if ((bits & flags.sick) !== 0) citizen.sick = true;
      if (named !== undefined) {
        if (named.name.length > 0) citizen.name = named.name;
        citizen.mark = named.mark;
        if (named.house !== null) citizen.house = named.house;
      }
      citizens.push(citizen);
    }
    return citizens;
  }

  private overlayStats(rows: unknown): unknown {
    const settlements = this.lists.get("settlements");
    if (!Array.isArray(settlements)) return settlements;
    if (!Array.isArray(rows) || rows.length === 0) return settlements;
    const idAt = this.settlementAt.get("id");
    if (idAt === undefined) return settlements;
    const byId = new Map<number, unknown[]>();
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const id = finite(row[idAt]);
      if (id !== null) byId.set(id, row);
    }
    const overlaid = settlements.map((settlement) => {
      if (!isRecord(settlement)) return settlement;
      const id = finite(settlement.id);
      const row = id === null ? undefined : byId.get(id);
      if (row === undefined) return settlement;
      const next: Loose = { ...settlement };
      for (const [field, index] of this.settlementAt) {
        if (!STAT_FIELDS.has(field)) continue;
        const value = finite(row[index]);
        if (value !== null) next[field] = value;
      }
      return next;
    });
    this.lists.set("settlements", overlaid);
    return overlaid;
  }
}

function stripCompactKeys(raw: Loose): Loose {
  const copy: Loose = { ...raw };
  for (const key of COMPACT_ONLY_KEYS) delete copy[key];
  return copy;
}

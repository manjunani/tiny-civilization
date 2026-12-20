import type { CitizenSummary, Frame, Settlement, Stats } from "./types";

type Loose = Record<string, unknown>;

const ALWAYS_KEYS: ReadonlySet<string> = new Set(["tick", "day", "season", "year", "weather", "sim_version", "events", "tile_changes", "contact"]);
const SPECIAL_KEYS: ReadonlySet<string> = new Set(["citizens", "stats", "settlements"]);

export const CITIZEN_INT_FIELDS = ["id", "x", "y", "occupation", "goal", "health", "hunger", "energy", "age", "settlement", "mark", "house", "flags"] as const;
const STRIDE = CITIZEN_INT_FIELDS.length;
const KNOWN_CITIZEN_KEYS: ReadonlySet<string> = new Set(["id", "x", "y", "occupation", "goal", "health", "hunger", "energy", "age", "settlement", "agent", "dormant", "name", "mark", "house", "sick"]);

const FLAG_AGENT = 1;
const FLAG_DORMANT_SET = 2;
const FLAG_DORMANT = 4;
const FLAG_SICK_SET = 8;
const FLAG_SICK = 16;
const FLAG_NAMED = 32;
const FLAG_MARK_SET = 64;
const FLAG_HOUSE_SET = 128;
const FLAG_NO_SETTLEMENT = 256;
const FLAG_EXTRA = 512;

export interface CitizenWire {
  count: number;
  ints: Int32Array;
  dict: string[] | null;
  names: [number, string][];
  extras: Loose[];
}

export interface SettlementPatch {
  id: number;
  set: Loose;
  unset: string[];
}

export interface KeyedPatch {
  set: Loose;
  same: string[];
}

export interface FrameWire {
  seq: number;
  base: number | null;
  head: Loose;
  same: string[];
  stats: KeyedPatch;
  settlements: SettlementPatch[];
  citizens: CitizenWire;
}

function isInt32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
}

function optionalInt(value: unknown): boolean {
  return value === undefined || isInt32(value);
}

function optionalBool(value: unknown): boolean {
  return value === undefined || typeof value === "boolean";
}

function fitsColumns(citizen: Loose): boolean {
  for (const key of Object.keys(citizen)) {
    if (!KNOWN_CITIZEN_KEYS.has(key) && citizen[key] !== undefined) return false;
  }
  return (
    isInt32(citizen.id) &&
    isInt32(citizen.x) &&
    isInt32(citizen.y) &&
    isInt32(citizen.health) &&
    isInt32(citizen.hunger) &&
    isInt32(citizen.energy) &&
    isInt32(citizen.age) &&
    typeof citizen.occupation === "string" &&
    typeof citizen.goal === "string" &&
    (citizen.settlement === null || isInt32(citizen.settlement)) &&
    typeof citizen.agent === "boolean" &&
    optionalBool(citizen.dormant) &&
    optionalBool(citizen.sick) &&
    optionalInt(citizen.mark) &&
    optionalInt(citizen.house) &&
    (citizen.name === undefined || typeof citizen.name === "string")
  );
}

function json(value: unknown): string {
  return JSON.stringify(value) ?? "";
}

export class FrameEncoder {
  private seq = 0;
  private hasBase = false;
  private readonly topJson = new Map<string, string>();
  private readonly statsJson = new Map<string, string>();
  private readonly settlementJson = new Map<number, Map<string, string>>();
  private readonly dict: string[] = [];
  private readonly dictIndex = new Map<string, number>();
  private dictSent = 0;
  private readonly names = new Map<number, string>();

  reset(): void {
    this.hasBase = false;
    this.topJson.clear();
    this.statsJson.clear();
    this.settlementJson.clear();
    this.dictSent = 0;
    this.names.clear();
  }

  get lastSeq(): number {
    return this.seq;
  }

  encode(frame: Frame): { wire: FrameWire; transfer: Transferable[] } {
    const base = this.hasBase ? this.seq : null;
    if (!this.hasBase) {
      this.topJson.clear();
      this.statsJson.clear();
      this.settlementJson.clear();
      this.dictSent = 0;
      this.names.clear();
    }
    this.seq += 1;
    this.hasBase = true;
    const loose = frame as unknown as Loose;
    const head: Loose = {};
    const same: string[] = [];
    const present = new Set<string>();
    for (const key of Object.keys(loose)) {
      const value = loose[key];
      if (value === undefined || SPECIAL_KEYS.has(key)) continue;
      present.add(key);
      if (ALWAYS_KEYS.has(key)) {
        head[key] = value;
        continue;
      }
      const text = json(value);
      if (this.topJson.get(key) === text) same.push(key);
      else {
        head[key] = value;
        this.topJson.set(key, text);
      }
    }
    for (const key of Array.from(this.topJson.keys())) if (!present.has(key)) this.topJson.delete(key);
    const citizens = this.encodeCitizens(frame.citizens);
    return {
      wire: {
        seq: this.seq,
        base,
        head,
        same,
        stats: this.encodeStats(frame.stats),
        settlements: this.encodeSettlements(frame.settlements),
        citizens,
      },
      transfer: [citizens.ints.buffer],
    };
  }

  private encodeStats(stats: Stats): KeyedPatch {
    const loose = stats as unknown as Loose;
    const set: Loose = {};
    const same: string[] = [];
    const present = new Set<string>();
    for (const key of Object.keys(loose)) {
      const value = loose[key];
      if (value === undefined) continue;
      present.add(key);
      const text = json(value);
      if (this.statsJson.get(key) === text) same.push(key);
      else {
        set[key] = value;
        this.statsJson.set(key, text);
      }
    }
    for (const key of Array.from(this.statsJson.keys())) if (!present.has(key)) this.statsJson.delete(key);
    return { set, same };
  }

  private encodeSettlements(settlements: readonly Settlement[]): SettlementPatch[] {
    const seen = new Set<number>();
    const patches = settlements.map((settlement) => {
      const loose = settlement as unknown as Loose;
      seen.add(settlement.id);
      let known = this.settlementJson.get(settlement.id);
      if (!known) {
        known = new Map();
        this.settlementJson.set(settlement.id, known);
      }
      const set: Loose = {};
      const present = new Set<string>();
      for (const key of Object.keys(loose)) {
        const value = loose[key];
        if (value === undefined) continue;
        present.add(key);
        const text = json(value);
        if (known.get(key) === text) continue;
        set[key] = value;
        known.set(key, text);
      }
      const unset: string[] = [];
      for (const key of Array.from(known.keys())) {
        if (present.has(key)) continue;
        unset.push(key);
        known.delete(key);
      }
      return { id: settlement.id, set, unset };
    });
    for (const id of Array.from(this.settlementJson.keys())) if (!seen.has(id)) this.settlementJson.delete(id);
    return patches;
  }

  private wordIndex(word: string): number {
    let index = this.dictIndex.get(word);
    if (index === undefined) {
      index = this.dict.length;
      this.dict.push(word);
      this.dictIndex.set(word, index);
    }
    return index;
  }

  private encodeCitizens(citizens: readonly CitizenSummary[]): CitizenWire {
    const ints = new Int32Array(citizens.length * STRIDE);
    const names: [number, string][] = [];
    const extras: Loose[] = [];
    citizens.forEach((citizen, row) => {
      const loose = citizen as unknown as Loose;
      const offset = row * STRIDE;
      if (!fitsColumns(loose)) {
        ints[offset] = isInt32(loose.id) ? loose.id : 0;
        ints[offset + 12] = FLAG_EXTRA | extras.length;
        extras.push(loose);
        return;
      }
      let flags = 0;
      if (citizen.agent) flags |= FLAG_AGENT;
      if (citizen.dormant !== undefined) flags |= FLAG_DORMANT_SET | (citizen.dormant ? FLAG_DORMANT : 0);
      if (citizen.sick !== undefined) flags |= FLAG_SICK_SET | (citizen.sick ? FLAG_SICK : 0);
      if (citizen.mark !== undefined) flags |= FLAG_MARK_SET;
      if (citizen.house !== undefined) flags |= FLAG_HOUSE_SET;
      if (citizen.settlement === null) flags |= FLAG_NO_SETTLEMENT;
      if (citizen.name !== undefined) {
        flags |= FLAG_NAMED;
        if (this.names.get(citizen.id) !== citizen.name) {
          this.names.set(citizen.id, citizen.name);
          names.push([citizen.id, citizen.name]);
        }
      }
      ints[offset] = citizen.id;
      ints[offset + 1] = citizen.x;
      ints[offset + 2] = citizen.y;
      ints[offset + 3] = this.wordIndex(citizen.occupation as string);
      ints[offset + 4] = this.wordIndex(citizen.goal as string);
      ints[offset + 5] = citizen.health;
      ints[offset + 6] = citizen.hunger;
      ints[offset + 7] = citizen.energy;
      ints[offset + 8] = citizen.age;
      ints[offset + 9] = citizen.settlement ?? 0;
      ints[offset + 10] = citizen.mark ?? 0;
      ints[offset + 11] = citizen.house ?? 0;
      ints[offset + 12] = flags;
    });
    const dict = this.dict.length > this.dictSent ? this.dict.slice() : null;
    this.dictSent = this.dict.length;
    return { count: citizens.length, ints, dict, names, extras };
  }
}

export class FrameDecoder {
  private previous: Frame | null = null;
  private seq: number | null = null;
  private dict: string[] = [];
  private readonly names = new Map<number, string>();
  private readonly citizenById = new Map<number, CitizenSummary>();

  reset(): void {
    this.previous = null;
    this.seq = null;
    this.dict = [];
    this.names.clear();
    this.citizenById.clear();
  }

  decode(wire: FrameWire): Frame | null {
    if (wire.base === null) this.reset();
    else if (wire.base !== this.seq || this.previous === null) return null;
    const previous = this.previous;
    const prevLoose = (previous ?? {}) as unknown as Loose;
    const frame: Loose = {};
    for (const key of wire.same) frame[key] = prevLoose[key];
    Object.assign(frame, wire.head);
    frame.stats = this.decodeStats(wire.stats, previous?.stats ?? null);
    frame.settlements = this.decodeSettlements(wire.settlements, previous?.settlements ?? null);
    frame.citizens = this.decodeCitizens(wire.citizens);
    const decoded = frame as unknown as Frame;
    this.previous = decoded;
    this.seq = wire.seq;
    return decoded;
  }

  private decodeStats(patch: KeyedPatch, previous: Stats | null): Stats {
    const before = (previous ?? {}) as unknown as Loose;
    if (previous && Object.keys(patch.set).length === 0 && patch.same.length === Object.keys(before).filter((key) => before[key] !== undefined).length) {
      return previous;
    }
    const stats: Loose = {};
    for (const key of patch.same) stats[key] = before[key];
    Object.assign(stats, patch.set);
    return stats as unknown as Stats;
  }

  private decodeSettlements(patches: readonly SettlementPatch[], previous: readonly Settlement[] | null): Settlement[] {
    const byId = new Map<number, Settlement>();
    for (const settlement of previous ?? []) byId.set(settlement.id, settlement);
    let unchanged = previous !== null && previous.length === patches.length;
    const next = patches.map((patch, index) => {
      const before = byId.get(patch.id);
      if (before && Object.keys(patch.set).length === 0 && patch.unset.length === 0) {
        if (previous?.[index] !== before) unchanged = false;
        return before;
      }
      unchanged = false;
      const merged: Loose = before ? { ...(before as unknown as Loose) } : {};
      for (const key of patch.unset) delete merged[key];
      Object.assign(merged, patch.set);
      return merged as unknown as Settlement;
    });
    return unchanged && previous ? (previous as Settlement[]) : next;
  }

  private decodeCitizens(wire: CitizenWire): CitizenSummary[] {
    if (wire.dict) this.dict = wire.dict;
    for (const [id, name] of wire.names) this.names.set(id, name);
    const ints = wire.ints;
    const result: CitizenSummary[] = new Array(wire.count);
    const alive = new Set<number>();
    for (let row = 0; row < wire.count; row += 1) {
      const offset = row * STRIDE;
      const flags = ints[offset + 12] as number;
      if (flags & FLAG_EXTRA) {
        const extra = wire.extras[flags & ~FLAG_EXTRA] as unknown as CitizenSummary;
        result[row] = extra;
        alive.add(extra.id);
        this.citizenById.set(extra.id, extra);
        continue;
      }
      const id = ints[offset] as number;
      alive.add(id);
      const before = this.citizenById.get(id);
      const citizen = this.citizenAt(ints, offset, flags, before);
      if (citizen !== before) this.citizenById.set(id, citizen);
      result[row] = citizen;
    }
    if (this.citizenById.size > alive.size) {
      for (const id of Array.from(this.citizenById.keys())) if (!alive.has(id)) this.citizenById.delete(id);
    }
    return result;
  }

  private citizenAt(ints: Int32Array, offset: number, flags: number, before: CitizenSummary | undefined): CitizenSummary {
    const id = ints[offset] as number;
    const occupation = this.dict[ints[offset + 3] as number] ?? "";
    const goal = this.dict[ints[offset + 4] as number] ?? "";
    const settlement = flags & FLAG_NO_SETTLEMENT ? null : (ints[offset + 9] as number);
    const name = flags & FLAG_NAMED ? this.names.get(id) : undefined;
    const mark = flags & FLAG_MARK_SET ? (ints[offset + 10] as number) : undefined;
    const house = flags & FLAG_HOUSE_SET ? (ints[offset + 11] as number) : undefined;
    const dormant = flags & FLAG_DORMANT_SET ? (flags & FLAG_DORMANT) !== 0 : undefined;
    const sick = flags & FLAG_SICK_SET ? (flags & FLAG_SICK) !== 0 : undefined;
    const agent = (flags & FLAG_AGENT) !== 0;
    if (
      before &&
      before.x === ints[offset + 1] &&
      before.y === ints[offset + 2] &&
      before.occupation === occupation &&
      before.goal === goal &&
      before.health === ints[offset + 5] &&
      before.hunger === ints[offset + 6] &&
      before.energy === ints[offset + 7] &&
      before.age === ints[offset + 8] &&
      before.settlement === settlement &&
      before.agent === agent &&
      before.name === name &&
      before.mark === mark &&
      before.house === house &&
      before.dormant === dormant &&
      before.sick === sick
    ) {
      return before;
    }
    const citizen: CitizenSummary = {
      id,
      x: ints[offset + 1] as number,
      y: ints[offset + 2] as number,
      occupation: occupation as CitizenSummary["occupation"],
      goal: goal as CitizenSummary["goal"],
      health: ints[offset + 5] as number,
      hunger: ints[offset + 6] as number,
      energy: ints[offset + 7] as number,
      age: ints[offset + 8] as number,
      settlement,
      agent,
    };
    if (dormant !== undefined) citizen.dormant = dormant;
    if (name !== undefined) citizen.name = name;
    if (mark !== undefined) citizen.mark = mark;
    if (house !== undefined) citizen.house = house;
    if (sick !== undefined) citizen.sick = sick;
    return citizen;
  }
}

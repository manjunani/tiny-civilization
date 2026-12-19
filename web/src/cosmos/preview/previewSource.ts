import type { Era, Frame, Settlement } from "../../sim/types";
import {
  TURN_YEARS,
  type BodyTable,
  type CosmosEvent,
  type CosmosFrameView,
  type CosmosView,
  type EnergySource,
  type Kardashev,
  type KardashevTier,
  type PlanetLink,
  type StarTable,
  type UniverseSummary,
} from "../contract";
import { fixtureBodies, fixtureCosmos, fixtureGalaxyFrame, fixtureStars, fixtureSummary } from "../fixtures";
import type { CosmosSource } from "../source";

const ERA_BASE_MILLI: Readonly<Record<Era, number>> = {
  Stone: 180,
  Agrarian: 290,
  Bronze: 400,
  Classical: 500,
  Industrial: 600,
  Information: 690,
};

const ERA_SOURCES: Readonly<Record<Era, readonly [EnergySource, number][]>> = {
  Stone: [
    ["Food", 0.72],
    ["Wood", 0.28],
  ],
  Agrarian: [
    ["Farm", 0.5],
    ["Food", 0.3],
    ["Wood", 0.2],
  ],
  Bronze: [
    ["Farm", 0.45],
    ["Wood", 0.35],
    ["Food", 0.2],
  ],
  Classical: [
    ["Farm", 0.4],
    ["WindWater", 0.3],
    ["Wood", 0.2],
    ["Food", 0.1],
  ],
  Industrial: [
    ["Generator", 0.62],
    ["Wood", 0.14],
    ["Farm", 0.12],
    ["WindWater", 0.08],
    ["Food", 0.04],
  ],
  Information: [
    ["Grid", 0.55],
    ["Generator", 0.3],
    ["Farm", 0.08],
    ["WindWater", 0.05],
    ["Food", 0.02],
  ],
};

export const PREVIEW_TIER_STARTS: readonly { tier: KardashevTier; from: number }[] = [
  { tier: 2, from: 0 },
  { tier: 3, from: 300 },
  { tier: 4, from: 700 },
  { tier: 5, from: 1000 },
];

const EARTH_CEILING_MILLI = 849;
const TYPE_ONE_YEAR = 112.6;
const EVENT_ID_BASE = 500_000;

function eraOf(value: string | undefined): Era {
  const eras = Object.keys(ERA_BASE_MILLI) as Era[];
  return eras.find((era) => value === era || (value ?? "").startsWith(era)) ?? "Stone";
}

export function estimateKardashev(frame: Frame): Kardashev {
  const era = eraOf(frame.stats.era);
  const population = frame.stats.population;
  const buildings = frame.buildings.length;
  const milli = Math.min(EARTH_CEILING_MILLI, ERA_BASE_MILLI[era] + Math.min(40, Math.floor(population / 5)) + Math.min(20, buildings));
  const millidex = 6000 + milli * 10;
  return {
    milli,
    tier: 0,
    millidex,
    climber: "Humans",
    capped_by: milli >= EARTH_CEILING_MILLI ? "EarthCeiling" : null,
    sources: ERA_SOURCES[era].map(([kind, share]) => ({ kind, millidex: Math.round(millidex + 1000 * Math.log10(share)) })),
    next_gate: { name: "Singularity", progress_milli: Math.min(1000, Math.round((frame.stats.escape_rung / 6) * 1000)) },
  };
}

function withEnergy(settlements: readonly Settlement[], millidex: number): Settlement[] {
  const total = settlements.reduce((sum, settlement) => sum + Math.max(1, settlement.population), 0);
  return settlements.map((settlement) => {
    if (settlement.energy) return settlement;
    const share = Math.max(1, settlement.population) / Math.max(1, total);
    const use = Math.round(millidex + 1000 * Math.log10(share));
    return { ...settlement, energy: { capture: use + 40, use } };
  });
}

export function linksFor(settlements: readonly Pick<Settlement, "id" | "x" | "y">[]): PlanetLink[] {
  const links: PlanetLink[] = [];
  const seen = new Set<string>();
  settlements.forEach((settlement, index) => {
    let best: Pick<Settlement, "id" | "x" | "y"> | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const other of settlements) {
      if (other.id === settlement.id) continue;
      const distance = Math.hypot(other.x - settlement.x, other.y - settlement.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = other;
      }
    }
    if (!best) return;
    const key = settlement.id < best.id ? `${settlement.id}-${best.id}` : `${best.id}-${settlement.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    links.push({ a: settlement.id, b: best.id, kind: index % 3 === 0 ? "Tower" : index % 3 === 1 ? "Relay" : "Grid" });
  });
  return links;
}

export function previewTierAt(turn: number): KardashevTier {
  let tier: KardashevTier = 2;
  for (const start of PREVIEW_TIER_STARTS) if (turn >= start.from) tier = start.tier;
  return tier;
}

function tierWindow(tier: KardashevTier): { from: number; to: number } {
  const index = PREVIEW_TIER_STARTS.findIndex((start) => start.tier === tier);
  const from = PREVIEW_TIER_STARTS[index]?.from ?? 0;
  const to = PREVIEW_TIER_STARTS[index + 1]?.from ?? from + 300;
  return { from, to };
}

export class PreviewCosmosSource implements CosmosSource {
  readonly preview = true;
  private readonly fixtures = ([0, 1, 2, 3, 4, 5] as const).map((tier) => fixtureCosmos(tier));
  private readonly bodyTable = fixtureBodies();
  private readonly starTable = fixtureStars();
  private readonly galaxy = fixtureGalaxyFrame();
  private readonly revealRank: Uint32Array;
  private readonly ownedCount: number;
  private lastFrame: Frame | null = null;
  private earth: Kardashev | null = null;
  private eons = false;
  private turn = 0;
  private year = TYPE_ONE_YEAR;
  private tier: KardashevTier = 0;
  private pending: CosmosEvent[] = [];
  private nextEventId = EVENT_ID_BASE;

  constructor() {
    const home = this.fixtures[3]?.galaxy?.home_star ?? 0;
    const hx = this.starTable.x[home] ?? 0;
    const hy = this.starTable.y[home] ?? 0;
    const owned = Array.from({ length: this.galaxy.count }, (_, index) => index).filter((index) => (this.galaxy.owner[index] ?? 0) > 0);
    owned.sort((a, b) => Math.hypot((this.starTable.x[a] ?? 0) - hx, (this.starTable.y[a] ?? 0) - hy) - Math.hypot((this.starTable.x[b] ?? 0) - hx, (this.starTable.y[b] ?? 0) - hy));
    this.revealRank = new Uint32Array(this.galaxy.count).fill(0xffffffff);
    owned.forEach((star, rank) => {
      this.revealRank[star] = rank;
    });
    this.ownedCount = owned.length;
  }

  decorateFrame(frame: Frame): Frame {
    this.lastFrame = frame;
    if (frame.kardashev) {
      this.earth = frame.kardashev;
      return frame;
    }
    const kardashev = estimateKardashev(frame);
    this.earth = kardashev;
    return { ...frame, kardashev, settlements: withEnergy(frame.settlements, kardashev.millidex) };
  }

  private fixture(tier: KardashevTier): CosmosView {
    return this.fixtures[tier] as CosmosView;
  }

  private eonsKardashev(): Kardashev {
    const base = this.fixture(this.tier).kardashev;
    if (this.tier >= 5) return base;
    const next = this.fixture((this.tier + 1) as KardashevTier).kardashev;
    const window = tierWindow(this.tier);
    const progress = Math.max(0, Math.min(1, (this.turn - window.from) / Math.max(1, window.to - window.from)));
    const milli = Math.round(base.milli + (next.milli - 20 - base.milli) * progress);
    const gate = base.next_gate ? { ...base.next_gate, progress_milli: Math.round(progress * 1000) } : null;
    return { ...base, milli, millidex: 6000 + milli * 10, next_gate: gate };
  }

  private planetLinks(): PlanetLink[] {
    const settlements = this.lastFrame?.settlements ?? [];
    return settlements.length >= 2 ? linksFor(settlements) : (this.fixture(1).planet?.links ?? []);
  }

  private systemFor(turn: number): CosmosView["system"] {
    const system = this.fixture(2).system;
    if (!system) return undefined;
    const launches = system.launches.map((launch, index) => {
      const span = Math.max(4, launch.arrive_turn - launch.launched_turn);
      const cycle = span + 10;
      const launched = turn - ((turn + index * 11) % cycle);
      return { ...launch, launched_turn: launched, arrive_turn: launched + span, status: launch.status === "Failed" ? ("Failed" as const) : ("InFlight" as const) };
    });
    return { ...system, detail: "full", launches };
  }

  cosmos(): CosmosView {
    const tier: KardashevTier = this.eons ? this.tier : (this.earth?.tier ?? 0);
    const base = this.fixture(Math.max(tier, 3) as KardashevTier);
    const kardashev = this.eons ? this.eonsKardashev() : (this.earth ?? this.fixture(0).kardashev);
    const planetFixture = this.fixture(1).planet;
    const universeFixture = this.fixture(tier >= 5 ? 5 : 4).universe;
    const view: CosmosView = {
      phase: this.eons ? "Eons" : "Earth",
      tier,
      turn: this.eons ? this.turn : 0,
      turn_years: this.eons ? TURN_YEARS[tier] : 0,
      year: this.eons ? this.year : (this.lastFrame?.year ?? 1),
      kardashev,
      colonies: base.colonies,
      heroes: base.heroes,
      events: this.pending,
    };
    this.pending = [];
    if (planetFixture) view.planet = { ...planetFixture, detail: this.eons ? "summary" : "full", links: this.planetLinks() };
    const system = this.systemFor(this.turn);
    if (system) view.system = system;
    const galaxy = this.fixture(3).galaxy;
    if (galaxy) view.galaxy = { ...galaxy, stars_reached: this.revealedCount() };
    if (universeFixture) view.universe = universeFixture;
    return view;
  }

  bodies(): BodyTable {
    return this.bodyTable;
  }

  stars(): StarTable {
    return {
      count: this.starTable.count,
      x: this.starTable.x.slice(),
      y: this.starTable.y.slice(),
      starClass: this.starTable.starClass.slice(),
      flags: this.starTable.flags.slice(),
      sector: this.starTable.sector.slice(),
    };
  }

  private revealedCount(): number {
    if (!this.eons || this.tier !== 3) return this.ownedCount;
    const window = tierWindow(3);
    const progress = Math.max(0, Math.min(1, (this.turn - window.from) / (window.to - window.from)));
    return Math.max(1, Math.round(this.ownedCount * (0.2 + 0.8 * progress)));
  }

  frame(): CosmosFrameView | null {
    const visible = this.revealedCount();
    const count = this.galaxy.count;
    const owner = new Uint8Array(count);
    const development = new Uint8Array(count);
    const flags = new Uint8Array(count);
    const lastHeard = new Uint8Array(count).fill(255);
    for (let index = 0; index < count; index += 1) {
      if ((this.revealRank[index] ?? 0xffffffff) >= visible) continue;
      owner[index] = this.galaxy.owner[index] ?? 0;
      development[index] = this.galaxy.development[index] ?? 0;
      flags[index] = this.galaxy.flags[index] ?? 0;
      lastHeard[index] = this.galaxy.lastHeard[index] ?? 255;
    }
    const turn = this.eons ? this.turn : this.galaxy.turn;
    const signals = this.galaxy.tail.signals.map((signal, index) => ({ ...signal, born_turn: turn - ((turn + index * 9) % 24) }));
    const pulses = this.galaxy.tail.pulses.map((pulse, index) => {
      const span = Math.max(1, pulse.arrive_turn - pulse.sent_turn);
      const sent = turn - ((turn + index * 5) % span);
      return { ...pulse, sent_turn: sent, arrive_turn: sent + span };
    });
    return { ...this.galaxy, turn, owner, development, flags, lastHeard, tail: { signals, pulses, events: [] } };
  }

  step(turns: number): void {
    if (!this.eons) return;
    const count = Math.max(0, Math.floor(turns));
    for (let index = 0; index < count; index += 1) {
      this.year += TURN_YEARS[this.tier];
      this.turn += 1;
      const tier = previewTierAt(this.turn);
      if (tier !== this.tier) this.reach(tier);
    }
  }

  private reach(tier: KardashevTier): void {
    this.tier = tier;
    this.pending.push(this.event("TypeReached", tier, `Preview: this run reaches ${["Type 0", "Type I", "Type II", "Type III", "Type IV", "Type V"][tier]}.`));
    for (const event of this.fixture(tier).events) this.pending.push({ ...event, id: this.nextEventId++, turn: this.turn, year: this.year });
  }

  private event(kind: CosmosEvent["kind"], tier: KardashevTier, text: string): CosmosEvent {
    return { id: this.nextEventId++, turn: this.turn, year: this.year, kind, tier, text, colony: null, hero: null, body: null, star: null };
  }

  enterEons(): string | null {
    if (this.eons) return "Eons has already begun.";
    this.eons = true;
    this.turn = 0;
    this.year = Math.max(TYPE_ONE_YEAR, this.lastFrame?.year ?? TYPE_ONE_YEAR);
    this.reach(2);
    return null;
  }

  universeSummary(): UniverseSummary {
    return fixtureSummary();
  }

  slotCosmos(): CosmosView | null {
    return null;
  }
}

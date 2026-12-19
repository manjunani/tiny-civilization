import { cosmosBannerView } from "../../cosmos/banners";
import { TIER_NAMES, type CosmosView, type Hero, type Kardashev, type KardashevTier } from "../../cosmos/contract";
import { formatPopulation } from "../../cosmos/format";
import { barModel, formatK } from "../../cosmos/kardashev";
import { SCALE_INFO, type ScaleView } from "../../cosmos/scale";
import { formatYears } from "../../cosmos/timeline";
import type { OrganismDetail, OriginEvent } from "../../origin/types";
import { storyBannerView } from "../../story/banners";
import type { DnaEntry } from "../../story/contract";
import { alleleColor } from "../../story/dna";
import { eventTier, type EventTier } from "../../sim/eventTiers";
import { dateInWords } from "../../sim/time";
import type { CivEvent } from "../../sim/types";
import { formatInteger, splitWords } from "../../ui/format";

export type PanelMode = "earth" | "origin" | "eons";
export type PanelTone = "gold" | "bad" | "neutral";

export interface StatChip {
  label: string;
  value: string;
}

export interface PanelBar {
  label: string;
  value: string;
  segmentStart: number;
  fill: number;
  ceiling: number | null;
  ticks: number[];
}

export interface TimePanelModel {
  heading: string;
  date: string;
  speed: string;
  bar: PanelBar | null;
  chips: StatChip[];
  note: string | null;
}

export interface OriginClock {
  tick: number;
  generation: number;
  organisms: number;
  species: number;
  colonies: number;
}

export interface EarthStats {
  population: number;
  food: number;
  houses: number;
  settlements: number;
}

export interface TimeInput {
  mode: PanelMode;
  scaleView: ScaleView;
  playing: boolean;
  speedLabel: string;
  season: string | null;
  year: number | null;
  earth: EarthStats | null;
  kardashev: Kardashev | null;
  cosmos: CosmosView | null;
  universes: number;
  origin: OriginClock | null;
  note: string | null;
}

export const MAX_STAT_CHIPS = 4;

function chip(label: string, value: string): StatChip {
  return { label, value };
}

function percent(milli: number): string {
  return `${Math.round(milli / 10)}%`;
}

function scaleChips(view: ScaleView, cosmos: CosmosView | null, universes: number): StatChip[] | null {
  if (!cosmos) return view === "multiverse" ? [chip("Universes", formatInteger(universes))] : null;
  switch (view) {
    case "planet": {
      const planet = cosmos.planet;
      if (!planet) return null;
      return [
        chip("People", formatPopulation(planet.population)),
        chip("On the grid", percent(planet.grid_share_milli)),
        chip("Clean power", percent(planet.clean_milli)),
        chip("Warming", `+${(planet.warming_milli_c / 1000).toFixed(1)} °C`),
      ];
    }
    case "system": {
      const system = cosmos.system;
      if (!system) return null;
      const colonies = system.sites.filter((site) => site.status === "Colony").length;
      const inFlight = system.launches.filter((launch) => launch.status === "InFlight").length;
      return [
        chip("Colonies", formatInteger(colonies)),
        chip("Swarm", percent(system.swarm_share_milli)),
        chip("In flight", formatInteger(inFlight)),
        chip("Collectors", formatPopulation(system.swarm_collectors)),
      ];
    }
    case "galaxy": {
      const galaxy = cosmos.galaxy;
      if (!galaxy) return null;
      return [
        chip("Stars reached", `${formatInteger(galaxy.stars_reached)} of ${formatInteger(galaxy.stars_total)}`),
        chip("Ships", formatInteger(galaxy.ships_in_flight)),
        chip("Messages", formatInteger(galaxy.messages_in_flight)),
        chip("Powers", formatInteger(galaxy.owners.length)),
      ];
    }
    case "universe": {
      const universe = cosmos.universe;
      if (!universe) return null;
      return [
        chip("Galaxies", `${formatInteger(universe.galaxies_reached)} of ${formatInteger(universe.galaxies_reachable)}`),
        chip("Captured", percent(universe.captured_milli)),
        chip("Horizon", percent(universe.horizon_milli)),
        chip("Peak K", formatK(Math.max(0, ...universe.k_curve.map((point) => point.milli)))),
      ];
    }
    case "multiverse":
      return [chip("Universes", formatInteger(universes)), chip("This one", TIER_NAMES[cosmos.tier]), chip("K", formatK(cosmos.kardashev.milli))];
    default:
      return null;
  }
}

function panelBar(kardashev: Kardashev | null): PanelBar | null {
  if (!kardashev) return null;
  const bar = barModel(kardashev);
  return { label: bar.label, value: bar.value, segmentStart: bar.segmentStart, fill: bar.fill, ceiling: bar.ceiling, ticks: bar.ticks.map((tick) => tick.at) };
}

export function timePanelModel(input: TimeInput): TimePanelModel {
  const speed = input.playing ? input.speedLabel : "Paused";
  if (input.mode === "origin") {
    const origin = input.origin;
    return {
      heading: "Origin",
      date: origin ? `${formatInteger(origin.tick)} ticks · generation ${formatInteger(origin.generation)}` : "Warming the ocean…",
      speed,
      bar: null,
      chips: origin
        ? [chip("Cells", formatInteger(origin.organisms)), chip("Species", formatInteger(origin.species)), chip("Colonies", formatInteger(origin.colonies))]
        : [],
      note: input.note,
    };
  }
  const info = SCALE_INFO[input.scaleView];
  const cosmos = input.cosmos;
  const eons = input.mode === "eons" && cosmos !== null;
  const heading = eons ? `Eons · ${TIER_NAMES[cosmos.tier]}` : info.tier === 0 ? "Earth" : `${info.name} · ${TIER_NAMES[info.tier]}`;
  const date = eons ? `Year ${formatYears(cosmos.year, true)}` : input.year === null ? "Growing a world…" : dateInWords(input.season, input.year);
  const earth = input.earth;
  const fromScale = scaleChips(input.scaleView, cosmos, input.universes);
  const chips =
    fromScale ??
    (earth
      ? [
          chip("People", formatInteger(earth.population)),
          chip("Settlements", formatInteger(earth.settlements)),
          chip("Food", formatInteger(Math.round(earth.food))),
          chip("Houses", formatInteger(earth.houses)),
        ]
      : []);
  return { heading, date, speed, bar: panelBar(input.kardashev), chips: chips.slice(0, MAX_STAT_CHIPS), note: input.note };
}

export interface PanelBanner {
  overline: string;
  title: string;
  text: string;
  tone: PanelTone;
}

export interface TickerLine {
  text: string;
  tier: EventTier;
}

export interface TickerPanelModel {
  banner: PanelBanner | null;
  lines: TickerLine[];
  empty: string;
}

export interface TickerInput {
  mode: PanelMode;
  banner: CivEvent | null;
  events: readonly CivEvent[];
  originEvents: readonly OriginEvent[];
  kardashevTier: KardashevTier | null;
}

export const TICKER_LINES = 5;

export function bannerFor(event: CivEvent, kardashevTier: KardashevTier | null): PanelBanner {
  const cosmos = cosmosBannerView(event.kind, event.text, kardashevTier);
  if (cosmos) return cosmos;
  const story = storyBannerView(event.kind, event.text);
  if (story) return story;
  switch (event.kind) {
    case "EraReached":
      return { overline: "A new era", title: "A new era", text: event.text, tone: "gold" };
    case "RungReached":
      return { overline: "Escape ladder", title: "A rung is reached", text: event.text, tone: "gold" };
    case "RungLost":
      return { overline: "Escape ladder", title: "A rung is lost", text: event.text, tone: "bad" };
    case "Shock":
      return { overline: "Shock", title: "A shock", text: event.text, tone: "bad" };
    case "Schism":
      return { overline: "Society", title: "A schism", text: event.text, tone: "bad" };
    default:
      return { overline: splitWords(event.kind), title: splitWords(event.kind), text: event.text, tone: "neutral" };
  }
}

export function tickerPanelModel(input: TickerInput): TickerPanelModel {
  if (input.mode === "origin") {
    const lines = input.originEvents
      .slice(-TICKER_LINES)
      .reverse()
      .map((event): TickerLine => ({ text: event.text, tier: 2 }));
    return { banner: null, lines, empty: "The ocean is quiet." };
  }
  const lines: TickerLine[] = [];
  for (let index = input.events.length - 1; index >= 0 && lines.length < TICKER_LINES; index -= 1) {
    const event = input.events[index] as CivEvent;
    const tier = eventTier(event.kind);
    if (tier === null || tier > 2) continue;
    lines.push({ text: event.text, tier });
  }
  return { banner: input.banner ? bannerFor(input.banner, input.kardashevTier) : null, lines, empty: "Nothing has happened yet." };
}

export interface InspectorChip {
  text: string;
  color: string;
}

export interface InspectorRule {
  text: string;
  note: string | null;
}

export interface InspectorPanelModel {
  title: string;
  subtitle: string | null;
  chips: InspectorChip[];
  why: string | null;
  rules: InspectorRule[];
  empty: string | null;
}

export interface InspectorCitizen {
  id: number;
  name: string;
  sentence: string | null;
}

export interface InspectorInput {
  origin: boolean;
  citizen: InspectorCitizen | null;
  dna: readonly DnaEntry[] | null;
  why: string | null;
  organism: OrganismDetail | null;
  organismPending: boolean;
  hero: Hero | null;
}

export const MAX_GENE_CHIPS = 16;
export const MAX_RULES = 6;

export function geneChips(dna: readonly DnaEntry[] | null): InspectorChip[] {
  if (!dna) return [];
  return dna.slice(0, MAX_GENE_CHIPS).map((entry) => ({ text: `${entry.locus} ${entry.expressed}`, color: alleleColor(Math.min(entry.pair[0], entry.pair[1])) }));
}

export function inspectorPanelModel(input: InspectorInput): InspectorPanelModel {
  if (input.origin) {
    const organism = input.organism;
    if (!organism) {
      return {
        title: "Inspector",
        subtitle: null,
        chips: [],
        why: null,
        rules: [],
        empty: input.organismPending ? "Looking at that cell…" : "Point at a cell and pinch to look at it.",
      };
    }
    return {
      title: organism.speciesName ?? `Species ${organism.species}`,
      subtitle: `Generation ${formatInteger(organism.generation)} · energy ${Math.round(organism.energy)} · age ${formatInteger(organism.age)}`,
      chips: organism.body.slice(0, 6).map((trait, index) => ({ text: `${trait.label} ${Math.round(trait.value * 100)}%`, color: alleleColor(index) })),
      why: null,
      rules: organism.rules.slice(0, MAX_RULES).map((rule) => ({
        text: rule.text,
        note: rule.isNew ? "new" : rule.firedCount === 0 ? "never fired" : `${formatInteger(rule.firedCount)}×`,
      })),
      empty: organism.rules.length === 0 ? "This organism carries no rules yet." : null,
    };
  }
  const citizen = input.citizen;
  if (!citizen) {
    const hero = input.hero;
    if (hero) {
      return { title: hero.name, subtitle: `${TIER_NAMES[hero.tier]} hero · year ${formatYears(hero.year, true)}`, chips: [], why: hero.deed, rules: [], empty: null };
    }
    return { title: "Inspector", subtitle: null, chips: [], why: null, rules: [], empty: "Point at a citizen and pinch to look at them." };
  }
  return {
    title: citizen.name,
    subtitle: citizen.sentence,
    chips: geneChips(input.dna),
    why: input.why,
    rules: [],
    empty: input.dna || input.why ? null : "Reading their genes…",
  };
}

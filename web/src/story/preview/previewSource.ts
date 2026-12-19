import type { CitizenSummary, Frame } from "../../sim/types";
import {
  MAX_PINNED,
  type AlleleHistory,
  type AllelePair,
  type AlleleQuery,
  type GeneOverlayEntry,
  type GenealogyPerson,
  type GenealogyQuery,
  type GenealogyView,
  type LocusView,
  type PinOutcome,
  type TraceQuery,
  type TraceQueryResult,
  type TraceStats,
  type TraceStatsQuery,
} from "../contract";
import { alleleIndexByName, expressPair } from "../dna";
import type { StorySource, StoryWorld } from "../source";
import { PREVIEW_LOCI, founderGenotype, inheritGenotype, locusIndex } from "./genes";
import { applyTraceQuery, buildPreviewTrace, previewTraceStats, type PreviewTrace } from "./traceModel";

const TICKS_PER_YEAR = 720;
const MAX_UP = 6;
const MAX_DOWN = 4;
const GENERATION_TICKS = 18 * TICKS_PER_YEAR;

function clampLevel(value: number | undefined, fallback: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(0, Math.floor(value)));
}

export class PreviewStorySource implements StorySource {
  readonly preview = true;
  private readonly pinned = new Set<number>();
  private traceCache: { frame: Frame; pins: string; trace: PreviewTrace } | null = null;
  private parentCache = new Map<number, number[]>();
  private parentCacheFrame: Frame | null = null;
  private genotypes = new Map<number, AllelePair[]>();

  constructor(private readonly world: StoryWorld) {}

  private frame(): Frame | null {
    return this.world.frame();
  }

  private currentTrace(): PreviewTrace {
    const frame = this.frame();
    const pins = Array.from(this.pinned).sort((a, b) => a - b).join(",");
    if (frame && this.traceCache && this.traceCache.frame === frame && this.traceCache.pins === pins) return this.traceCache.trace;
    const trace = buildPreviewTrace(frame, this.pinned);
    if (frame) this.traceCache = { frame, pins, trace };
    return trace;
  }

  private refreshParents(): void {
    const frame = this.frame();
    if (frame === this.parentCacheFrame) return;
    this.parentCacheFrame = frame;
    this.parentCache = new Map();
  }

  private parentsOf(id: number): number[] {
    this.refreshParents();
    const cached = this.parentCache.get(id);
    if (cached) return cached;
    const lineage = this.world.inspect(id)?.lineage ?? [];
    const parents = lineage.slice(0, 2).filter((parent) => parent !== id);
    this.parentCache.set(id, parents);
    return parents;
  }

  private genotype(id: number, depth = 0): AllelePair[] {
    const cached = this.genotypes.get(id);
    if (cached) return cached;
    const seed = this.world.seed();
    const parents = depth < 8 ? this.parentsOf(id) : [];
    const genotype =
      parents.length === 2
        ? inheritGenotype(seed, id, this.genotype(parents[0] as number, depth + 1), this.genotype(parents[1] as number, depth + 1))
        : founderGenotype(seed, id);
    this.genotypes.set(id, genotype);
    return genotype;
  }

  private citizen(id: number): CitizenSummary | undefined {
    return this.frame()?.citizens.find((citizen) => citizen.id === id);
  }

  private carrierCheck(query: GenealogyQuery): ((dna: AllelePair[]) => boolean) | null {
    if (!query.carrier) return null;
    const index = locusIndex(query.carrier.locus);
    const locus = PREVIEW_LOCI[index];
    if (!locus) return null;
    const allele = alleleIndexByName(locus, query.carrier.allele) ?? Number(query.carrier.allele);
    if (!Number.isInteger(allele)) return null;
    return (dna) => {
      const pair = dna[index];
      return pair !== undefined && (pair[0] === allele || pair[1] === allele);
    };
  }

  private person(id: number, generation: number, bornHint: number, carrier: ((dna: AllelePair[]) => boolean) | null): GenealogyPerson {
    const frame = this.frame();
    const living = this.citizen(id);
    const detail = living ? this.world.inspect(id) : null;
    const tick = frame?.tick ?? 0;
    const dna = this.genotype(id);
    const markLocus = PREVIEW_LOCI[locusIndex("MARK")];
    const markPair = dna[locusIndex("MARK")];
    return {
      id,
      name: living?.name ?? detail?.name ?? `Ancestor #${id}`,
      sex: detail?.sex ?? "Unknown",
      born: living ? Math.max(0, tick - Math.round(living.age * TICKS_PER_YEAR)) : Math.max(0, bornHint),
      died: null,
      alive: Boolean(living),
      parents: this.parentsOf(id),
      settlement: living?.settlement ?? null,
      generation,
      dna,
      mark: markLocus && markPair ? expressPair(markLocus, markPair).allele : null,
      carrier: carrier ? carrier(dna) : null,
    };
  }

  genealogy(query: GenealogyQuery): GenealogyView | null {
    const frame = this.frame();
    const root = this.citizen(query.citizen);
    if (!frame || !root) return null;
    const carrier = this.carrierCheck(query);
    const up = clampLevel(query.up, 3, MAX_UP);
    const down = clampLevel(query.down, 2, MAX_DOWN);
    const people = new Map<number, GenealogyPerson>();
    const rootPerson = this.person(root.id, 0, 0, carrier);
    people.set(root.id, rootPerson);
    let frontier: GenealogyPerson[] = [rootPerson];
    for (let level = 1; level <= up; level += 1) {
      const next: GenealogyPerson[] = [];
      for (const child of frontier) {
        for (const parentId of child.parents) {
          if (people.has(parentId)) continue;
          const parent = this.person(parentId, -level, child.born - GENERATION_TICKS, carrier);
          people.set(parentId, parent);
          next.push(parent);
        }
      }
      if (next.length === 0) break;
      frontier = next;
    }
    frontier = [rootPerson];
    for (let level = 1; level <= down; level += 1) {
      const ids = new Set(frontier.map((person) => person.id));
      const next: GenealogyPerson[] = [];
      for (const citizen of frame.citizens) {
        if (people.has(citizen.id)) continue;
        if (!this.parentsOf(citizen.id).some((parent) => ids.has(parent))) continue;
        const child = this.person(citizen.id, level, 0, carrier);
        people.set(citizen.id, child);
        next.push(child);
      }
      if (next.length === 0) break;
      frontier = next;
    }
    return { root: root.id, loci: PREVIEW_LOCI.slice(), people: Array.from(people.values()).sort((a, b) => a.generation - b.generation || a.id - b.id) };
  }

  dnaTable(): LocusView[] {
    return PREVIEW_LOCI.slice();
  }

  geneOverlay(locus: string): GeneOverlayEntry[] | null {
    const index = locusIndex(locus);
    const view = PREVIEW_LOCI[index];
    const frame = this.frame();
    if (!view || !frame) return view ? [] : null;
    return frame.citizens.map((citizen) => {
      const pair = this.genotype(citizen.id)[index] ?? ([0, 0] as AllelePair);
      const expressed = expressPair(view, pair);
      return { id: citizen.id, allele: expressed.allele, pair: [pair[0], pair[1]], value: expressed.value };
    });
  }

  private currentFrequencies(citizens: readonly CitizenSummary[]): number[][] {
    const counts = PREVIEW_LOCI.map(() => [0, 0, 0, 0]);
    for (const citizen of citizens) {
      this.genotype(citizen.id).forEach((pair, locus) => {
        const row = counts[locus];
        if (!row) return;
        row[pair[0]] = (row[pair[0]] ?? 0) + 1;
        row[pair[1]] = (row[pair[1]] ?? 0) + 1;
      });
    }
    const alleles = Math.max(1, citizens.length * 2);
    return counts.map((row) => row.map((count) => count / alleles));
  }

  alleles(query: AlleleQuery): AlleleHistory {
    const frame = this.frame();
    if (!frame) return { loci: PREVIEW_LOCI.slice(), years: [] };
    const citizens = query.settlement === undefined ? frame.citizens : frame.citizens.filter((citizen) => (citizen.settlement ?? 0) === query.settlement);
    const now = this.currentFrequencies(citizens);
    const lastYear = Math.floor(frame.tick / TICKS_PER_YEAR);
    const fromYear = Math.max(0, Math.floor(query.from_year ?? 0));
    const years = [];
    for (let year = fromYear; year <= lastYear; year += 1) {
      const progress = lastYear === 0 ? 1 : year / lastYear;
      const frequencies = PREVIEW_LOCI.map((locus, row) =>
        locus.alleles.map((allele) => allele.founder_share + ((now[row]?.[allele.index] ?? 0) - allele.founder_share) * progress),
      );
      years.push({
        year,
        settlement: query.settlement ?? null,
        population: Math.round(citizens.length * (0.6 + 0.4 * progress)),
        frequencies,
      });
    }
    return { loci: PREVIEW_LOCI.slice(), years };
  }

  trace(query: TraceQuery): TraceQueryResult {
    return applyTraceQuery(this.currentTrace(), query);
  }

  stats(query: TraceStatsQuery): TraceStats {
    return previewTraceStats(this.currentTrace(), query, Array.from(this.pinned), this.frame()?.tick ?? 0);
  }

  pin(citizen: number): PinOutcome {
    if (!this.citizen(citizen)) return { ok: false, message: `unknown citizen ${citizen}` };
    if (this.pinned.has(citizen)) return { ok: true, message: null };
    if (this.pinned.size >= MAX_PINNED) return { ok: false, message: `already ${MAX_PINNED} pinned` };
    this.pinned.add(citizen);
    return { ok: true, message: null };
  }

  unpin(citizen: number): PinOutcome {
    return { ok: this.pinned.delete(citizen), message: null };
  }
}

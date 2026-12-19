import { create } from "zustand";
import { mergeContact } from "./contact";
import type {
  AlleleHistory,
  ContactMessage,
  GenealogyView,
  LocusView,
  StatBucket,
  TraceQueryResult,
  TraceRecord,
  TraceStats,
} from "./contract";

export interface TraceFilters {
  citizen: number | null;
  settlement: number | null;
  choice: string | null;
  reason: string | null;
  switchesOnly: boolean;
}

export interface TickWindow {
  from: number;
  to: number;
}

export interface WhyState {
  citizen: number;
  record: TraceRecord | null;
}

export interface FamilyState {
  citizen: number;
  carrierKey: string;
  view: GenealogyView | null;
}

export interface GeneOverlayState {
  locus: string | null;
  alleles: ReadonlyMap<number, number> | null;
}

export const EMPTY_FILTERS: TraceFilters = { citizen: null, settlement: null, choice: null, reason: null, switchesOnly: false };
export const DEFAULT_ALLELE_LOCUS = "WONDER";

interface StoryState {
  preview: boolean;
  error: string | null;
  filters: TraceFilters;
  window: TickWindow | null;
  bucket: StatBucket;
  page: TraceQueryResult | null;
  stats: TraceStats | null;
  alleles: AlleleHistory | null;
  alleleLocus: string;
  loci: LocusView[] | null;
  expandedKey: string | null;
  contact: ContactMessage[];
  why: WhyState | null;
  family: FamilyState | null;
  overlay: GeneOverlayState;
  pinned: number[];

  setPreview(preview: boolean): void;
  setError(error: string | null): void;
  setFilters(filters: Partial<TraceFilters>): void;
  setWindow(window: TickWindow | null): void;
  setBucket(bucket: StatBucket): void;
  setPage(page: TraceQueryResult | null): void;
  setStats(stats: TraceStats | null): void;
  setAlleles(alleles: AlleleHistory | null): void;
  setAlleleLocus(locus: string): void;
  setLoci(loci: LocusView[]): void;
  setExpandedKey(key: string | null): void;
  addContact(messages: readonly ContactMessage[]): void;
  setWhy(why: WhyState | null): void;
  setFamily(family: FamilyState | null): void;
  setOverlayLocus(locus: string | null): void;
  setOverlayAlleles(alleles: ReadonlyMap<number, number> | null): void;
  setPinned(pinned: number[]): void;
  reset(): void;
}

const initial = {
  preview: false,
  error: null,
  filters: EMPTY_FILTERS,
  window: null,
  bucket: "Season" as StatBucket,
  page: null,
  stats: null,
  alleles: null,
  alleleLocus: DEFAULT_ALLELE_LOCUS,
  loci: null,
  expandedKey: null,
  contact: [] as ContactMessage[],
  why: null,
  family: null,
  overlay: { locus: null, alleles: null } as GeneOverlayState,
  pinned: [] as number[],
};

export function traceKey(record: Pick<TraceRecord, "tick" | "citizen">): string {
  return `${record.tick}:${record.citizen}`;
}

export const useStoryStore = create<StoryState>()((set) => ({
  ...initial,
  setPreview: (preview) => set((state) => (state.preview === preview ? {} : { preview })),
  setError: (error) => set((state) => (state.error === error ? {} : { error })),
  setFilters: (filters) => set((state) => ({ filters: { ...state.filters, ...filters }, expandedKey: null })),
  setWindow: (window) => set({ window, expandedKey: null }),
  setBucket: (bucket) => set({ bucket }),
  setPage: (page) => set({ page }),
  setStats: (stats) => set({ stats }),
  setAlleles: (alleles) => set({ alleles }),
  setAlleleLocus: (alleleLocus) => set({ alleleLocus }),
  setLoci: (loci) => set({ loci }),
  setExpandedKey: (expandedKey) => set({ expandedKey }),
  addContact: (messages) =>
    set((state) => {
      if (messages.length === 0) return {};
      const contact = mergeContact(state.contact, messages);
      return contact === state.contact ? {} : { contact };
    }),
  setWhy: (why) => set({ why }),
  setFamily: (family) => set({ family }),
  setOverlayLocus: (locus) => set({ overlay: { locus, alleles: null } }),
  setOverlayAlleles: (alleles) => set((state) => ({ overlay: { locus: state.overlay.locus, alleles: state.overlay.locus === null ? null : alleles } })),
  setPinned: (pinned) => set({ pinned }),
  reset: () => set({ ...initial }),
}));

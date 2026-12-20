import { useEffect, useMemo, useState } from "react";
import { sim } from "../../sim/controller";
import type { CitizenDetail } from "../../sim/types";
import { useCivStore } from "../../store";
import { FamilyTree } from "../../memorial/FamilyTree";
import type { CarrierQuery, DnaEntry, GenealogyPerson, GenealogyView, LocusGroup, LocusView } from "../contract";
import { carriesRare, dnaEntriesFromPairs, isRareHomozygote } from "../dna";
import { normalizeDnaEntries } from "../normalize";
import { askStory } from "../storyController";
import { useStoryStore } from "../storyStore";
import "../hud.css";
import { whyLine } from "../why";
import { StoryPreviewBadge } from "./PreviewBadge";

const WHY_REFRESH_MS = 1000;
const FAMILY_REFRESH_MS = 5000;
const FAMILY_UP = 3;
const FAMILY_DOWN = 2;
const GROUP_LABELS: Record<LocusGroup, string> = { personality: "Personality", policy: "Policy", body: "Body", marker: "Marker" };

function useLocal(): boolean {
  return useCivStore((state) => state.mode === "local" && !state.origin.active);
}

export function WhyLine({ citizen }: { citizen: number }) {
  const local = useLocal();
  const why = useStoryStore((state) => (state.why && state.why.citizen === citizen ? state.why : null));
  useEffect(() => {
    if (!local) return;
    let busy = false;
    const refresh = () => {
      if (busy) return;
      busy = true;
      askStory({ kind: "trace", query: { citizen, limit: 1 } })
        .then((result) => useStoryStore.getState().setWhy({ citizen, record: result.records[0] ?? null }))
        .catch(() => useStoryStore.getState().setWhy({ citizen, record: null }))
        .finally(() => {
          busy = false;
        });
    };
    refresh();
    const timer = setInterval(refresh, WHY_REFRESH_MS);
    return () => clearInterval(timer);
  }, [citizen, local]);
  const line = whyLine(why?.record ?? null);
  if (!local || !line) return null;
  return (
    <p className="why-line" aria-live="polite">
      <span className="why-line__label">Why</span> {line}
    </p>
  );
}

function useLoci(local: boolean): LocusView[] | null {
  const loci = useStoryStore((state) => state.loci);
  useEffect(() => {
    if (!local || loci) return;
    askStory({ kind: "dnaTable" })
      .then((table) => useStoryStore.getState().setLoci(table))
      .catch(() => undefined);
  }, [local, loci]);
  return loci;
}

function carrierKey(carrier: CarrierQuery | null): string {
  return carrier ? `${carrier.locus}:${carrier.allele}` : "";
}

function useFamily(citizen: number, carrier: CarrierQuery | null, up: number, down: number, enabled = true): GenealogyView | null {
  const local = useLocal() && enabled;
  const key = `${up}:${down}:${carrierKey(carrier)}`;
  const family = useStoryStore((state) => (state.family && state.family.citizen === citizen && state.family.carrierKey === key ? state.family.view : null));
  useEffect(() => {
    if (!local) return;
    let busy = false;
    const refresh = () => {
      if (busy) return;
      busy = true;
      const query = carrier ? { citizen, up, down, carrier } : { citizen, up, down };
      askStory({ kind: "genealogy", query })
        .then((view) => useStoryStore.getState().setFamily({ citizen, carrierKey: key, view }))
        .catch(() => useStoryStore.getState().setFamily({ citizen, carrierKey: key, view: null }))
        .finally(() => {
          busy = false;
        });
    };
    refresh();
    const timer = setInterval(refresh, FAMILY_REFRESH_MS);
    return () => clearInterval(timer);
  }, [citizen, key, local, up, down]);
  return family;
}

function chipTitle(entry: DnaEntry, locus: LocusView | undefined): string {
  const acts = locus?.acts_on ? ` (${locus.acts_on.replace(/_/g, " ")})` : "";
  return `${entry.locus}${acts}: ${entry.alleles[0]} / ${entry.alleles[1]}, expressed ${entry.expressed}, value ${entry.value.toFixed(2)}`;
}

export function GeneChips({ detail }: { detail: CitizenDetail }) {
  const local = useLocal();
  const loci = useLoci(local);
  const fromDetail = useMemo(() => normalizeDnaEntries(detail.dna), [detail.dna]);
  const family = useFamily(detail.id, null, 0, 0, fromDetail === null);
  const entries = useMemo(() => {
    if (fromDetail) return fromDetail;
    const root = family?.people.find((person) => person.id === detail.id);
    const table = family?.loci.length ? family.loci : loci;
    return root && table ? dnaEntriesFromPairs(table, root.dna) : null;
  }, [fromDetail, family, loci, detail.id]);
  const byLocus = useMemo(() => new Map((loci ?? family?.loci ?? []).map((locus) => [locus.locus, locus])), [loci, family]);
  if (!entries) return local ? <p className="hint">Reading their genes…</p> : null;
  return (
    <>
      {!fromDetail && <StoryPreviewBadge />}
      <div className="gene-chips" role="list" aria-label="Genes">
        {entries.map((entry) => {
          const locus = byLocus.get(entry.locus);
          const group = locus?.group ?? "personality";
          const rareHome = isRareHomozygote(locus, entry.pair);
          const rareCarrier = !rareHome && carriesRare(locus, entry.pair);
          return (
            <span key={entry.locus} role="listitem" className={`gene-chip gene-chip--${group}`} data-rare={rareHome} title={chipTitle(entry, locus)}>
              <span className="gene-chip__locus">{entry.locus}</span>
              <span className="gene-chip__allele">{entry.expressed}</span>
              {rareHome && <span className="gene-chip__flag">rare</span>}
              {rareCarrier && <span className="gene-chip__flag gene-chip__flag--carrier">carrier</span>}
              <span className="visually-hidden">{` ${GROUP_LABELS[group]} gene; alleles ${entry.alleles[0]} and ${entry.alleles[1]}`}</span>
            </span>
          );
        })}
      </div>
    </>
  );
}

function PersonCard({ person, root, highlight }: { person: GenealogyPerson; root: boolean; highlight: boolean }) {
  return (
    <li className="pedigree__person" data-root={root} data-carrier={highlight} data-alive={person.alive}>
      {person.alive && !root ? (
        <button type="button" className="link pedigree__name" onClick={() => sim.select(person.id)}>
          {person.name}
        </button>
      ) : (
        <span className="pedigree__name">{person.name}</span>
      )}
      <span className="pedigree__meta mono">
        {person.sex === "Female" ? "F" : person.sex === "Male" ? "M" : "?"} · {person.alive ? "alive" : person.died !== null ? `died t${person.died}` : "gone"}
      </span>
      {highlight && <span className="badge badge--accent">carrier</span>}
    </li>
  );
}

function generationLabel(generation: number): string {
  if (generation === 0) return "This citizen";
  if (generation === -1) return "Parents";
  if (generation === -2) return "Grandparents";
  if (generation < -2) return `${-generation - 2 > 1 ? `${-generation - 2}x ` : ""}Great-grandparents`;
  if (generation === 1) return "Children";
  if (generation === 2) return "Grandchildren";
  return `Generation +${generation}`;
}

export function FamilyTab({ detail }: { detail: CitizenDetail }) {
  const local = useLocal();
  const loci = useLoci(local);
  const [locusName, setLocusName] = useState<string>("");
  const [alleleName, setAlleleName] = useState<string>("");
  const carrier: CarrierQuery | null = locusName && alleleName ? { locus: locusName, allele: alleleName } : null;
  const family = useFamily(detail.id, carrier, FAMILY_UP, FAMILY_DOWN);
  const table = family?.loci.length ? family.loci : (loci ?? []);
  const selectedLocus = table.find((locus) => locus.locus === locusName);
  const generations = useMemo(() => {
    const groups = new Map<number, GenealogyPerson[]>();
    for (const person of family?.people ?? []) {
      const list = groups.get(person.generation);
      if (list) list.push(person);
      else groups.set(person.generation, [person]);
    }
    return Array.from(groups.entries()).sort((a, b) => a[0] - b[0]);
  }, [family]);

  if (!local) return <p className="empty">Family trees are read from the simulation in this tab.</p>;
  return (
    <>
      <h3 className="drawer__section">Carrier highlight</h3>
      <div className="pedigree__carrier">
        <select
          aria-label="Locus"
          value={locusName}
          onChange={(event) => {
            setLocusName(event.target.value);
            setAlleleName("");
          }}
        >
          <option value="">No highlight</option>
          {table.map((locus) => (
            <option key={locus.locus} value={locus.locus}>
              {locus.locus}
            </option>
          ))}
        </select>
        {selectedLocus && (
          <select aria-label="Allele" value={alleleName} onChange={(event) => setAlleleName(event.target.value)}>
            <option value="">Pick an allele</option>
            {selectedLocus.alleles.map((allele) => (
              <option key={allele.index} value={allele.name}>
                {allele.name}
                {allele.rare_recessive ? " (rare)" : ""}
              </option>
            ))}
          </select>
        )}
      </div>
      <h3 className="drawer__section">Family tree</h3>
      <FamilyTree citizen={detail.id} />
      <h3 className="drawer__section">Pedigree</h3>
      <StoryPreviewBadge />
      {!family ? (
        <p className="empty">Reading the family tree…</p>
      ) : generations.length <= 1 ? (
        <p className="empty">The first of their line: no recorded parents or children yet.</p>
      ) : (
        <ol className="pedigree">
          {generations.map(([generation, people]) => (
            <li key={generation} className="pedigree__generation">
              <span className="hud-overline">{generationLabel(generation)}</span>
              <ul className="pedigree__people">
                {people.map((person) => (
                  <PersonCard key={person.id} person={person} root={person.id === family.root} highlight={person.carrier === true} />
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

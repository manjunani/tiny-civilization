import { useEffect } from "react";
import { useCivStore } from "../../store";
import { alleleColor } from "../dna";
import { askStory } from "../storyController";
import { useStoryStore } from "../storyStore";
import { StoryPreviewBadge } from "./PreviewBadge";

const OVERLAY_REFRESH_MS = 1000;
const MARK_NAMES = ["Ochre", "Slate", "Teal", "Rose"];

export function GeneOverlayDriver() {
  const locus = useStoryStore((state) => state.overlay.locus);
  const local = useCivStore((state) => state.mode === "local" && !state.origin.active);
  const frame = useCivStore((state) => (locus === "MARK" && !local ? state.frame : null));

  useEffect(() => {
    if (locus === null || !local) return;
    let busy = false;
    const refresh = () => {
      if (busy) return;
      busy = true;
      askStory({ kind: "geneOverlay", locus })
        .then((entries) => {
          if (useStoryStore.getState().overlay.locus !== locus) return;
          useStoryStore.getState().setOverlayAlleles(entries ? new Map(entries.map((entry) => [entry.id, entry.allele])) : null);
        })
        .catch(() => useStoryStore.getState().setOverlayAlleles(null))
        .finally(() => {
          busy = false;
        });
    };
    refresh();
    const timer = setInterval(refresh, OVERLAY_REFRESH_MS);
    return () => clearInterval(timer);
  }, [locus, local]);

  useEffect(() => {
    if (!frame) return;
    const marks = new Map<number, number>();
    for (const citizen of frame.citizens) if (typeof citizen.mark === "number") marks.set(citizen.id, citizen.mark);
    useStoryStore.getState().setOverlayAlleles(marks.size > 0 ? marks : null);
  }, [frame]);

  return null;
}

export function GeneOverlayControl() {
  const locus = useStoryStore((state) => state.overlay.locus);
  const loci = useStoryStore((state) => state.loci);
  const local = useCivStore((state) => state.mode === "local" && !state.origin.active);

  useEffect(() => {
    if (!local || loci) return;
    askStory({ kind: "dnaTable" })
      .then((table) => useStoryStore.getState().setLoci(table))
      .catch(() => undefined);
  }, [local, loci]);

  const options = local ? (loci ?? []).map((entry) => entry.locus) : ["MARK"];
  const view = loci?.find((entry) => entry.locus === locus);
  const alleleNames = view ? view.alleles.map((allele) => ({ index: allele.index, name: allele.name })) : locus === "MARK" ? MARK_NAMES.map((name, index) => ({ index, name })) : [];
  return (
    <>
      <h3 className="hud-overline">Colour people by gene</h3>
      <select
        className="gene-overlay__select"
        aria-label="Colour people by gene"
        value={locus ?? ""}
        onChange={(event) => useStoryStore.getState().setOverlayLocus(event.target.value === "" ? null : event.target.value)}
      >
        <option value="">Off (by occupation)</option>
        {options.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      {locus !== null && local && <StoryPreviewBadge />}
      {locus !== null && alleleNames.length > 0 && (
        <ul className="legend-panel__items">
          {alleleNames.map((allele) => (
            <li key={allele.index}>
              <span className="legend-dot" style={{ background: alleleColor(allele.index) }} />
              {allele.name}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

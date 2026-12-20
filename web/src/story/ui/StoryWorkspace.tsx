import { useEffect, useRef } from "react";
import { useCivStore } from "../../store";
import { Icon } from "../../ui/Icon";
import "../story.css";
import { HistorianPanel } from "../historian/HistorianPanel";
import { alleleQueryFrom, statsQueryFrom } from "../queries";
import { askStory } from "../storyController";
import { ChronicleView } from "./ChronicleView";
import { StoryArcs } from "../../saga/ui/StoryArcs";
import { useStoryStore } from "../storyStore";
import { DecisionTable } from "./DecisionTable";
import { StoryCharts } from "./StoryCharts";
import { StoryPreviewBadge } from "./PreviewBadge";
import { Timeline } from "./Timeline";

const STATS_REFRESH_MS = 2000;
const ALLELE_REFRESH_MS = 6000;

function reportError(error: unknown): void {
  useStoryStore.getState().setError(error instanceof Error ? error.message : String(error));
}

function useStoryPolling(local: boolean): void {
  const filters = useStoryStore((state) => state.filters);
  const window = useStoryStore((state) => state.window);
  const bucket = useStoryStore((state) => state.bucket);

  useEffect(() => {
    if (!local) return;
    let busy = false;
    const refresh = () => {
      if (busy) return;
      busy = true;
      askStory({ kind: "stats", query: statsQueryFrom(filters, window, bucket) })
        .then((stats) => useStoryStore.getState().setStats(stats))
        .catch(reportError)
        .finally(() => {
          busy = false;
        });
    };
    refresh();
    const timer = setInterval(refresh, STATS_REFRESH_MS);
    return () => clearInterval(timer);
  }, [local, filters, window, bucket]);

  useEffect(() => {
    if (!local) return;
    let busy = false;
    const refresh = () => {
      if (busy) return;
      busy = true;
      askStory({ kind: "alleles", query: alleleQueryFrom(filters) })
        .then((alleles) => useStoryStore.getState().setAlleles(alleles))
        .catch(reportError)
        .finally(() => {
          busy = false;
        });
    };
    refresh();
    const timer = setInterval(refresh, ALLELE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [local, filters]);

  useEffect(() => {
    if (!local || useStoryStore.getState().loci) return;
    askStory({ kind: "dnaTable" })
      .then((loci) => useStoryStore.getState().setLoci(loci))
      .catch(reportError);
  }, [local]);
}

function StoryBody() {
  const mode = useCivStore((state) => state.mode);
  const originActive = useCivStore((state) => state.origin.active);
  const error = useStoryStore((state) => state.error);
  const local = mode === "local" && !originActive;
  useStoryPolling(local);
  if (originActive) {
    return (
      <div className="story-workspace__inner">
        <p className="panel-state">Origin is a world of cells, so it has no people to tell a story about yet. Its tree of life is in the Origin panels; Story opens for a civilization.</p>
      </div>
    );
  }
  return (
    <div className="story-workspace__inner">
      {error && local && (
        <p className="story-workspace__error" role="status">
          {error}
        </p>
      )}
      <StoryArcs />
      <ChronicleView />
      <Timeline />
      {local ? (
        <div className="story-workspace__grid">
          <DecisionTable />
          <StoryCharts />
        </div>
      ) : (
        <p className="empty story-workspace__live">
          The decision trace, genealogy and allele charts read the simulation in this tab. A shared world keeps them on the server, so here you get the timeline and the historian.
        </p>
      )}
      <HistorianPanel />
    </div>
  );
}

export function StoryWorkspace() {
  const open = useCivStore((state) => state.storyOpen);
  const setOpen = useCivStore((state) => state.setStoryOpen);
  const backRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) backRef.current?.focus();
  }, [open]);

  if (!open) return null;
  return (
    <div className="lab-workspace story-workspace" role="region" aria-label="Story and analysis">
      <header className="lab-workspace__bar">
        <button ref={backRef} type="button" className="btn btn--icon-text" onClick={() => setOpen(false)}>
          <Icon name="back" />
          <span>Back to world</span>
        </button>
        <div>
          <h1 className="lab-workspace__title">Story &amp; Analysis</h1>
          <p className="lab-workspace__description">Why people did what they did, how their genes drift, and a historian to ask. Data is read only while this page is open.</p>
        </div>
        <StoryPreviewBadge />
      </header>
      <StoryBody />
    </div>
  );
}

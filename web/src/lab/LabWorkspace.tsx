import { useEffect, useRef, useState } from "react";
import { useCivStore } from "../store";
import { Icon } from "../ui/Icon";
import { ForkPanel } from "./ForkPanel";
import { TournamentPanel } from "./TournamentPanel";
import { WeirdPanel } from "./WeirdPanel";

type LabTab = "tournament" | "weird" | "forks";

const TABS: { id: LabTab; label: string; text: string }[] = [
  { id: "tournament", label: "Seed tournament", text: "Run many seeds headless and see how often they escape." },
  { id: "weird", label: "Weirdest worlds", text: "Run 10 worlds and put the strangest on a podium." },
  { id: "forks", label: "Fork and compare", text: "Copy this world, try different commands, compare the futures." },
];

export function LabWorkspace() {
  const open = useCivStore((state) => state.labOpen);
  const setOpen = useCivStore((state) => state.setLabOpen);
  const [tab, setTab] = useState<LabTab>("tournament");
  const backRef = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    backRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!open) return null;
  return (
    <div className="lab-workspace" role="region" aria-label="Lab">
      <header className="lab-workspace__bar">
        <button ref={backRef} type="button" className="btn btn--icon-text" onClick={close}>
          <Icon name="back" />
          <span>Back to world</span>
        </button>
        <div>
          <h1 className="lab-workspace__title">Lab</h1>
          <p className="lab-workspace__description">Experiments on copies of the world. Everything runs in this tab's memory.</p>
        </div>
      </header>
      <div className="lab-workspace__inner">
        <div className="lab-tabs" role="tablist" aria-label="Lab tools">
          {TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              id={`lab-tab-${entry.id}`}
              aria-selected={tab === entry.id}
              aria-controls={`lab-panel-${entry.id}`}
              className="lab-tabs__tab"
              onClick={() => setTab(entry.id)}
              title={entry.text}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`lab-panel-${tab}`} aria-labelledby={`lab-tab-${tab}`} className="lab-body">
          {tab === "tournament" ? <TournamentPanel onLoaded={close} /> : tab === "weird" ? <WeirdPanel onLoaded={close} /> : <ForkPanel />}
        </div>
      </div>
    </div>
  );
}

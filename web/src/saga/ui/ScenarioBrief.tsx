import { useState } from "react";
import { useCivStore } from "../../store";
import "./saga-story.css";

const STATUS_WORDS: Record<string, { text: string; tone: string }> = {
  Active: { text: "Under way", tone: "watch" },
  Won: { text: "Won", tone: "good" },
  Lost: { text: "Lost", tone: "bad" },
};

export function ScenarioBrief() {
  const brief = useCivStore((state) => state.frame?.scenario_brief ?? null);
  const year = useCivStore((state) => state.frame?.year ?? 1);
  const [open, setOpen] = useState(true);
  if (brief === null) return null;
  const status = brief.status ? STATUS_WORDS[brief.status] : null;
  const left = brief.by_year !== null && brief.status === "Active" ? Math.max(0, brief.by_year - year) : null;
  return (
    <section className="saga-brief glass" aria-labelledby="saga-brief-title">
      <header className="saga-brief__head">
        <span className="saga-brief__overline">{brief.kind ? "Scenario" : "The cradle's question"}</span>
        <button type="button" className="hud-btn hud-btn--small hud-btn--quiet" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {open ? "Hide" : "Show"}
        </button>
      </header>
      <h2 id="saga-brief-title" className="saga-brief__title">
        {brief.title}
        {status && <span className={`saga-brief__status saga-brief__status--${status.tone}`}>{status.text}</span>}
      </h2>
      {open && (
        <>
          <p className="saga-brief__question">{brief.question}</p>
          {(brief.win || brief.lose) && (
            <dl className="saga-brief__terms">
              {brief.win && (
                <div>
                  <dt>Win</dt>
                  <dd>{brief.win}</dd>
                </div>
              )}
              {brief.lose && (
                <div>
                  <dt>Lose</dt>
                  <dd>{brief.lose}</dd>
                </div>
              )}
            </dl>
          )}
          {brief.watch.length > 0 && <p className="saga-brief__watch">Watch: {brief.watch.join(" · ")}</p>}
          {brief.by_year !== null && (
            <p className="saga-brief__watch mono">
              By Year {brief.by_year}
              {left !== null ? ` · ${left} ${left === 1 ? "year" : "years"} left` : ""}
            </p>
          )}
        </>
      )}
    </section>
  );
}

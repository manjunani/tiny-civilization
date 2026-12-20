import { useMemo, useState, type FormEvent } from "react";
import { sim } from "../sim/controller";
import {
  DIRECTIVE_KINDS,
  MAX_ACTIVE_DIRECTIVES,
  TECHNOLOGIES,
  type ActiveDirective,
  type Directive,
  type DirectiveKind,
  type Technology,
} from "../sim/types";
import { useCivStore } from "../store";
import { clampPercent } from "./format";
import { Icon } from "./Icon";
import { useThrottledCiv } from "../sim/useThrottled";

const NO_DIRECTIVES: ActiveDirective[] = [];

const KIND_LABELS: Record<DirectiveKind, string> = {
  BuildHouses: "Build houses",
  StockpileFood: "Stockpile food",
  Research: "Research a technology",
  Grow: "Grow the population",
  Settle: "Settle a place",
  Explore: "Explore",
  Peace: "Keep the peace",
  Festival: "Hold a festival",
};

const STATUS_WORDS: Record<ActiveDirective["status"], { word: string; tone: "good" | "watch" | "bad" }> = {
  Active: { word: "Active", tone: "watch" },
  Done: { word: "Done", tone: "good" },
  Failed: { word: "Failed", tone: "bad" },
};

export function describeDirective(directive: Directive): string {
  switch (directive.type) {
    case "BuildHouses":
      return `Build ${directive.count} houses`;
    case "StockpileFood":
      return `Stockpile ${directive.amount} food`;
    case "Research":
      return `Research ${directive.tech}`;
    case "Grow":
      return `Grow to ${directive.population} people`;
    case "Settle":
      return `Settle at ${directive.x}, ${directive.y}`;
    case "Explore":
      return "Explore the land";
    case "Peace":
      return "Keep the peace";
    case "Festival":
      return "Hold a festival";
  }
}

function boundedInteger(value: string, min: number, max: number, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function IssueForm({ activeCount }: { activeCount: number }) {
  const settlements = useThrottledCiv((state) => state.frame?.settlements);
  const technologies = useCivStore((state) => state.frame?.stats.technologies);
  const ready = useCivStore((state) => state.connection === "ready");
  const tool = useCivStore((state) => state.tool);
  const settleTarget = useCivStore((state) => state.settleTarget);
  const [kind, setKind] = useState<DirectiveKind>("BuildHouses");
  const [scope, setScope] = useState<string>("all");
  const [count, setCount] = useState("10");
  const [amount, setAmount] = useState("500");
  const [population, setPopulation] = useState("80");
  const [tech, setTech] = useState<Technology | "">("");

  const known = useMemo(() => new Set(technologies ?? []), [technologies]);
  const researchable = TECHNOLOGIES.filter((entry) => !known.has(entry));
  const chosenTech = tech !== "" && researchable.includes(tech) ? tech : researchable[0];
  const full = activeCount >= MAX_ACTIVE_DIRECTIVES;

  const build = (): Directive | null => {
    switch (kind) {
      case "BuildHouses":
        return { type: "BuildHouses", count: boundedInteger(count, 1, 200, 10) };
      case "StockpileFood":
        return { type: "StockpileFood", amount: boundedInteger(amount, 1, 100000, 500) };
      case "Research":
        return chosenTech ? { type: "Research", tech: chosenTech } : null;
      case "Grow":
        return { type: "Grow", population: boundedInteger(population, 1, 1000, 80) };
      case "Settle":
        return settleTarget ? { type: "Settle", x: settleTarget.x, y: settleTarget.y } : null;
      case "Explore":
      case "Peace":
      case "Festival":
        return { type: kind };
    }
  };

  const directive = build();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!directive || full) return;
    sim.issueDirective(scope === "all" ? null : Number(scope), directive);
    if (directive.type === "Settle") useCivStore.getState().setSettleTarget(null);
  };

  return (
    <form className="directive-form" onSubmit={submit} aria-label="Issue a directive">
      <label className="field">
        <span className="field__label">Wish</span>
        <select className="input" value={kind} onChange={(event) => setKind(event.target.value as DirectiveKind)}>
          {DIRECTIVE_KINDS.map((entry) => (
            <option key={entry} value={entry}>
              {KIND_LABELS[entry]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field__label">For</span>
        <select className="input" value={scope} onChange={(event) => setScope(event.target.value)}>
          <option value="all">Whole civilization</option>
          {(settlements ?? []).map((settlement) => (
            <option key={settlement.id} value={String(settlement.id)}>
              {settlement.name}
            </option>
          ))}
        </select>
      </label>
      {kind === "BuildHouses" && (
        <label className="field">
          <span className="field__label">Houses</span>
          <input className="input mono" inputMode="numeric" value={count} onChange={(event) => setCount(event.target.value)} />
        </label>
      )}
      {kind === "StockpileFood" && (
        <label className="field">
          <span className="field__label">Food</span>
          <input className="input mono" inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </label>
      )}
      {kind === "Grow" && (
        <label className="field">
          <span className="field__label">Population</span>
          <input
            className="input mono"
            inputMode="numeric"
            value={population}
            onChange={(event) => setPopulation(event.target.value)}
          />
        </label>
      )}
      {kind === "Research" && (
        <label className="field">
          <span className="field__label">Technology</span>
          <select className="input" value={chosenTech ?? ""} onChange={(event) => setTech(event.target.value as Technology)}>
            {researchable.length === 0 && <option value="">Everything is known</option>}
            {researchable.map((entry) => (
              <option key={entry} value={entry}>
                {entry}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === "Settle" && (
        <div className="field">
          <span className="field__label">Place</span>
          <div className="directive-form__settle">
            <span className="mono">{settleTarget ? `${settleTarget.x}, ${settleTarget.y}` : "not chosen"}</span>
            <button
              type="button"
              className="btn btn--small"
              aria-pressed={tool === "Settle"}
              data-selected={tool === "Settle"}
              disabled={!ready}
              onClick={() => useCivStore.getState().setTool(tool === "Settle" ? null : "Settle")}
            >
              Pick on map
            </button>
          </div>
        </div>
      )}
      <div className="directive-form__actions">
        <button type="submit" className="btn btn--primary" disabled={!ready || full || !directive}>
          Issue
        </button>
        {full && <span className="hint">At most {MAX_ACTIVE_DIRECTIVES} wishes at once.</span>}
      </div>
    </form>
  );
}

function DirectiveRow({ entry }: { entry: ActiveDirective }) {
  const tick = useCivStore((state) => state.frame?.tick ?? 0);
  const settlementName = useCivStore((state) =>
    entry.settlement === null ? null : (state.frame?.settlements.find((s) => s.id === entry.settlement)?.name ?? null),
  );
  const percent = clampPercent(entry.progress * 100);
  const remaining = Math.max(0, entry.deadline_tick - tick);
  const status = STATUS_WORDS[entry.status] ?? STATUS_WORDS.Active;
  return (
    <li className="directive">
      <div className="directive__head">
        <span className="directive__title">{describeDirective(entry.directive)}</span>
        <span className={`badge badge--${status.tone}`}>{status.word}</span>
      </div>
      <div
        className="meter__track"
        role="progressbar"
        aria-label={`${describeDirective(entry.directive)} progress`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
      >
        <div className="meter__fill meter__fill--magnitude" style={{ width: `${percent}%` }} />
      </div>
      <div className="directive__meta">
        <span>{entry.settlement === null ? "Whole civilization" : (settlementName ?? `Settlement #${entry.settlement}`)}</span>
        <span className="mono">{Math.round(percent)}%</span>
        <span className="mono" title={`Deadline tick ${entry.deadline_tick}`}>
          {entry.status === "Active" ? `${remaining} ticks left` : `deadline t${entry.deadline_tick}`}
        </span>
      </div>
    </li>
  );
}

export function DirectivesPanel() {
  const mode = useCivStore((state) => state.mode);
  const directives = useCivStore((state) => state.frame?.directives ?? NO_DIRECTIVES);
  const activeCount = directives.filter((entry) => entry.status === "Active").length;
  return (
    <section className="card card--directives" aria-labelledby="directives-title">
      <header className="card__header">
        <Icon name="bolt" />
        <h2 id="directives-title" className="card__title">
          Directives
        </h2>
        <span className="card__count mono">
          {activeCount}/{MAX_ACTIVE_DIRECTIVES}
        </span>
      </header>
      {mode === "local" ? (
        <IssueForm activeCount={activeCount} />
      ) : (
        <p className="hint">Read-only in Live mode: only the server operator issues wishes.</p>
      )}
      {directives.length === 0 ? (
        <p className="empty">No wishes yet. The civilization follows its own needs.</p>
      ) : (
        <ul className="directives">
          {directives.map((entry) => (
            <DirectiveRow key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
    </section>
  );
}

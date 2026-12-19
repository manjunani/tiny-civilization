import { useEffect, useMemo } from "react";
import { lab } from "../../lab/labController";
import { useCivStore } from "../../store";
import { TIER_NAMES } from "../contract";
import { ENDING_LABELS, compareSummaries, linkedUniverses, multiverseMilli, peakTier, sparkPath } from "../compare";
import { cosmosController } from "../controller";
import { useCosmos } from "../hooks";
import { CosmosPreviewBadge } from "../hud/PreviewBadge";
import { formatK } from "../kardashev";
import { useCosmosStore, type UniverseCard } from "../store";
import { formatYears } from "../timeline";

const SPARK_WIDTH = 220;
const SPARK_HEIGHT = 44;
const RUN_COUNT = 12;
const RUN_YEARS = 120;
const RUN_TURNS = 3000;

function Card({ card, picked }: { card: UniverseCard; picked: boolean }) {
  const summary = card.summary;
  const tier = peakTier(summary);
  return (
    <article className="fork universe-card" data-picked={picked} aria-label={`Universe from seed ${summary.seed}`}>
      <header className="fork__head">
        <h3 className="fork__title">
          Seed <span className="mono">{summary.seed}</span>
          {summary.parent ? <span className="hint"> fork {summary.parent.slot}</span> : null}
        </h3>
        {card.current && <span className="badge badge--accent">This universe</span>}
        {card.preview && <span className="universe-card__preview">preview</span>}
      </header>
      <svg viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`} width="100%" height={SPARK_HEIGHT} role="img" aria-label={`Kardashev over the run, peak ${formatK(summary.peak_milli)}`}>
        <path d={sparkPath(summary.k_curve, SPARK_WIDTH, SPARK_HEIGHT, 3, 5000)} className="universe-card__spark" />
      </svg>
      <dl className="universe-card__facts">
        <div>
          <dt>Peak</dt>
          <dd className="mono">
            {formatK(summary.peak_milli)} · {TIER_NAMES[tier]}
          </dd>
        </div>
        <div>
          <dt>Climber</dt>
          <dd>{summary.climber}</dd>
        </div>
        <div>
          <dt>Route</dt>
          <dd>{summary.route ?? "none"}</dd>
        </div>
        <div>
          <dt>Ending</dt>
          <dd>{ENDING_LABELS[summary.ending]}</dd>
        </div>
        <div>
          <dt>Ran</dt>
          <dd className="mono">{formatYears(summary.years)}</dd>
        </div>
      </dl>
      <label className="field field--inline">
        <input type="checkbox" checked={picked} onChange={() => useCosmosStore.getState().toggleCompare(card.key)} />
        <span className="field__label">Compare</span>
      </label>
    </article>
  );
}

export default function MultiverseGrid() {
  const universes = useCosmos((state) => state.universes);
  const picked = useCosmos((state) => state.compare);
  const run = useCosmos((state) => state.eonsRun);
  const hasSummary = useCosmos((state) => state.summary !== null);
  const seed = useCivStore((state) => state.seed);
  const settings = useCivStore((state) => state.worldSettings);

  useEffect(() => {
    if (!hasSummary) cosmosController.requestSummary();
  }, [hasSummary]);

  const pair = useMemo(() => {
    const chosen = picked.map((key) => universes.find((card) => card.key === key)).filter((card): card is UniverseCard => card !== undefined);
    return chosen.length === 2 ? (chosen as [UniverseCard, UniverseCard]) : null;
  }, [picked, universes]);
  const linked = linkedUniverses(universes.map((card) => card.summary));

  return (
    <section className="cosmos-panel glass" aria-label="Multiverse">
      <header className="cosmos-panel__head">
        <div>
          <span className="hud-overline">Type V · the multiverse</span>
          <h2 className="cosmos-panel__title">Every universe of this session</h2>
          <p className="hint">
            {linked} reached Type IV, so the Type V rating is {formatK(multiverseMilli(linked))} (4 + log(1 + linked) / log 17, a game rule). Kept in this tab only.
          </p>
        </div>
        <CosmosPreviewBadge />
      </header>
      <div className="lab-form">
        {run.running ? (
          <button type="button" className="btn" onClick={() => lab.cancelEonsTournament()}>
            Cancel ({run.done} of {run.total})
          </button>
        ) : (
          <button type="button" className="btn btn--primary" onClick={() => lab.runEonsTournament(seed + 1, RUN_COUNT, RUN_YEARS, RUN_TURNS, settings)}>
            Run {RUN_COUNT} more universes
          </button>
        )}
        <p className="hint lab-form__note">
          Each runs {RUN_YEARS} Earth years, then up to {RUN_TURNS.toLocaleString("en-US")} Eons turns, headless in the Lab worker.
        </p>
      </div>
      {run.error && (
        <p className="alert" role="alert">
          {run.error}
        </p>
      )}
      {universes.length === 0 ? (
        <p className="empty">No universe has a summary yet.</p>
      ) : (
        <div className="universe-grid">
          {universes.map((card) => (
            <Card key={card.key} card={card} picked={picked.includes(card.key)} />
          ))}
        </div>
      )}
      {pair && (
        <div className="lab-table-wrap universe-compare">
          <table className="lab-table">
            <caption className="visually-hidden">Two universes side by side</caption>
            <thead>
              <tr>
                <th scope="col">
                  <span className="visually-hidden">Measure</span>
                </th>
                <th scope="col">Seed {pair[0].summary.seed}</th>
                <th scope="col">Seed {pair[1].summary.seed}</th>
              </tr>
            </thead>
            <tbody>
              {compareSummaries(pair[0].summary, pair[1].summary).map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  <td data-better={row.better === "a"}>{row.a}</td>
                  <td data-better={row.better === "b"}>{row.b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

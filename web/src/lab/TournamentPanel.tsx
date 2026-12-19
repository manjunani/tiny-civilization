import { useMemo, useState, type FormEvent } from "react";
import { sim, TICKS_PER_YEAR } from "../sim/controller";
import { ESCAPE_RUNGS, SCENARIOS } from "../sim/scenarios";
import { MAX_ESCAPE_RUNG, type HeadlessResult } from "../sim/types";
import { useCivStore } from "../store";
import { formatInteger, splitWords, ticksToYears } from "../ui/format";
import { lab } from "./labController";
import { DEFAULT_TOURNAMENT_SEEDS, DEFAULT_TOURNAMENT_YEARS, MAX_TOURNAMENT_SEEDS, MAX_TOURNAMENT_YEARS, useLabStore } from "./labStore";

const HIST_WIDTH = 360;
const HIST_HEIGHT = 150;
const HIST_PAD = { top: 18, right: 4, bottom: 34, left: 4 };
const STRIP_WIDTH = 360;
const STRIP_HEIGHT = 150;
const STRIP_PAD = { top: 10, right: 8, bottom: 26, left: 36 };
const BAR_GAP = 2;
const MARKER_RADIUS = 4;

function boundedInteger(value: string, min: number, max: number, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function topRoundedBar(x: number, y: number, width: number, height: number, radius: number): string {
  const r = Math.min(radius, width / 2, height);
  return `M${x},${y + height} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + width - r},${y} Q${x + width},${y} ${x + width},${y + r} L${x + width},${y + height} Z`;
}

function RungHistogram({ rows }: { rows: readonly HeadlessResult[] }) {
  const counts = useMemo(() => {
    const result = Array.from({ length: MAX_ESCAPE_RUNG + 1 }, () => 0);
    for (const row of rows) {
      const rung = Math.max(0, Math.min(MAX_ESCAPE_RUNG, Math.round(row.max_rung)));
      result[rung] = (result[rung] ?? 0) + 1;
    }
    return result;
  }, [rows]);
  const max = Math.max(1, ...counts);
  const plotWidth = HIST_WIDTH - HIST_PAD.left - HIST_PAD.right;
  const plotHeight = HIST_HEIGHT - HIST_PAD.top - HIST_PAD.bottom;
  const slot = plotWidth / counts.length;
  return (
    <figure className="lab-chart">
      <figcaption className="lab-chart__title">Highest rung reached</figcaption>
      <svg viewBox={`0 0 ${HIST_WIDTH} ${HIST_HEIGHT}`} width="100%" role="img" aria-label={`Seeds by highest rung: ${counts.map((count, rung) => `rung ${rung} ${count}`).join(", ")}`}>
        <line
          x1={HIST_PAD.left}
          x2={HIST_WIDTH - HIST_PAD.right}
          y1={HIST_PAD.top + plotHeight}
          y2={HIST_PAD.top + plotHeight}
          className="lab-chart__axis"
        />
        {counts.map((count, rung) => {
          const height = (count / max) * plotHeight;
          const x = HIST_PAD.left + rung * slot + BAR_GAP / 2;
          const width = slot - BAR_GAP;
          const y = HIST_PAD.top + plotHeight - height;
          const name = rung === 0 ? "None" : (ESCAPE_RUNGS[rung - 1]?.name ?? String(rung));
          return (
            <g key={rung} className="lab-chart__bar-group">
              <title>{`Rung ${rung} (${name}): ${count} seed${count === 1 ? "" : "s"}`}</title>
              <rect x={x} y={HIST_PAD.top} width={width} height={plotHeight} className="lab-chart__hit" />
              {count > 0 && <path d={topRoundedBar(x, y, width, height, 4)} className="lab-chart__bar" />}
              {count > 0 && (
                <text x={x + width / 2} y={y - 4} textAnchor="middle" className="lab-chart__value">
                  {count}
                </text>
              )}
              <text x={x + width / 2} y={HIST_PAD.top + plotHeight + 14} textAnchor="middle" className="lab-chart__tick">
                {rung}
              </text>
              <text x={x + width / 2} y={HIST_PAD.top + plotHeight + 27} textAnchor="middle" className="lab-chart__tick lab-chart__tick--faint">
                {name}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function EscapeStrip({ rows, onPick }: { rows: readonly HeadlessResult[]; onPick(seed: number): void }) {
  const escaped = rows
    .map((row, index) => ({ row, index }))
    .filter((entry): entry is { row: HeadlessResult & { escape_tick: number }; index: number } => entry.row.escape_tick !== null);
  const maxTick = Math.max(TICKS_PER_YEAR, ...escaped.map((entry) => entry.row.escape_tick));
  const plotWidth = STRIP_WIDTH - STRIP_PAD.left - STRIP_PAD.right;
  const plotHeight = STRIP_HEIGHT - STRIP_PAD.top - STRIP_PAD.bottom;
  const count = Math.max(1, rows.length - 1);
  const maxYears = maxTick / TICKS_PER_YEAR;
  const ticks = [0, maxYears / 2, maxYears];
  return (
    <figure className="lab-chart">
      <figcaption className="lab-chart__title">Escape year per seed</figcaption>
      {escaped.length === 0 ? (
        <p className="empty lab-chart__empty">No seed has escaped yet.</p>
      ) : (
        <svg viewBox={`0 0 ${STRIP_WIDTH} ${STRIP_HEIGHT}`} width="100%" role="img" aria-label={`${escaped.length} seeds escaped; earliest in year ${ticksToYears(Math.min(...escaped.map((entry) => entry.row.escape_tick)), TICKS_PER_YEAR)}`}>
          {ticks.map((years) => {
            const y = STRIP_PAD.top + plotHeight - (years / maxYears) * plotHeight;
            return (
              <g key={years}>
                <line x1={STRIP_PAD.left} x2={STRIP_WIDTH - STRIP_PAD.right} y1={y} y2={y} className="lab-chart__grid" />
                <text x={STRIP_PAD.left - 6} y={y + 4} textAnchor="end" className="lab-chart__tick">
                  {years.toFixed(0)}
                </text>
              </g>
            );
          })}
          <text x={STRIP_PAD.left} y={STRIP_HEIGHT - 6} className="lab-chart__tick lab-chart__tick--faint">
            seeds in run order · years on the left · click a dot to load
          </text>
          {escaped.map(({ row, index }) => {
            const x = STRIP_PAD.left + (rows.length === 1 ? plotWidth / 2 : (index / count) * plotWidth);
            const y = STRIP_PAD.top + plotHeight - (row.escape_tick / maxTick) * plotHeight;
            return (
              <g key={row.seed} className="lab-chart__dot-group" onClick={() => onPick(row.seed)}>
                <title>{`Seed ${row.seed}: escaped in year ${ticksToYears(row.escape_tick, TICKS_PER_YEAR)} (tick ${row.escape_tick})`}</title>
                <circle cx={x} cy={y} r={10} className="lab-chart__hit" />
                <circle cx={x} cy={y} r={MARKER_RADIUS} className="lab-chart__dot" />
              </g>
            );
          })}
        </svg>
      )}
    </figure>
  );
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] as number) : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

export function TournamentPanel({ onLoaded }: { onLoaded(): void }) {
  const seed = useCivStore((state) => state.seed);
  const settings = useCivStore((state) => state.worldSettings);
  const tournament = useLabStore((state) => state.tournament);
  const [count, setCount] = useState(String(DEFAULT_TOURNAMENT_SEEDS));
  const [years, setYears] = useState(String(DEFAULT_TOURNAMENT_YEARS));
  const [firstSeed, setFirstSeed] = useState(String(seed + 1));
  const [bestFirst, setBestFirst] = useState(false);

  const rows = tournament.rows;
  const escapes = rows.filter((row) => row.escape_tick !== null);
  const escapeRate = rows.length === 0 ? 0 : (escapes.length / rows.length) * 100;
  const medianEscape = median(escapes.map((row) => row.escape_tick as number));
  const sorted = useMemo(() => {
    if (!bestFirst) return rows;
    return rows
      .slice()
      .sort(
        (a, b) =>
          b.max_rung - a.max_rung ||
          (a.escape_tick ?? Number.POSITIVE_INFINITY) - (b.escape_tick ?? Number.POSITIVE_INFINITY) ||
          b.population - a.population,
      );
  }, [rows, bestFirst]);
  const progress = tournament.total === 0 ? 0 : (rows.length / tournament.total) * 100;

  const start = (event: FormEvent) => {
    event.preventDefault();
    const first = boundedInteger(firstSeed, 0, 2 ** 32 - 1, seed + 1);
    lab.runTournament(
      first,
      boundedInteger(count, 1, MAX_TOURNAMENT_SEEDS, DEFAULT_TOURNAMENT_SEEDS),
      boundedInteger(years, 1, MAX_TOURNAMENT_YEARS, DEFAULT_TOURNAMENT_YEARS),
      settings,
    );
  };

  const load = (pick: number) => {
    sim.startLocal(pick, tournament.settings);
    onLoaded();
  };

  const runSettings = tournament.running || rows.length > 0 ? tournament.settings : settings;

  return (
    <div className="lab-panel">
      <form className="lab-form" onSubmit={start}>
        <label className="field">
          <span className="field__label">Seeds</span>
          <input className="input mono" inputMode="numeric" value={count} onChange={(event) => setCount(event.target.value)} size={5} />
        </label>
        <label className="field">
          <span className="field__label">Sim years each</span>
          <input className="input mono" inputMode="numeric" value={years} onChange={(event) => setYears(event.target.value)} size={5} />
        </label>
        <label className="field">
          <span className="field__label">First seed</span>
          <input className="input mono" inputMode="numeric" value={firstSeed} onChange={(event) => setFirstSeed(event.target.value)} size={11} />
        </label>
        <div className="lab-form__actions">
          {tournament.running ? (
            <button type="button" className="btn" onClick={() => lab.cancelTournament()}>
              Cancel
            </button>
          ) : (
            <button type="submit" className="btn btn--primary">
              Run tournament
            </button>
          )}
        </div>
        <p className="hint lab-form__note">
          Runs headless in a second worker with its own civ.wasm. Settings: {runSettings.map}, {runSettings.mode}
          {runSettings.scenario ? `, ${SCENARIOS[runSettings.scenario].title}` : ""}, {runSettings.citizens} citizens, firewall{" "}
          {runSettings.firewall}. Max {MAX_TOURNAMENT_SEEDS} seeds.
        </p>
      </form>

      {(tournament.running || rows.length > 0) && (
        <div
          className="meter__track lab-progress"
          role="progressbar"
          aria-label="Tournament progress"
          aria-valuemin={0}
          aria-valuemax={tournament.total}
          aria-valuenow={rows.length}
        >
          <div className="meter__fill meter__fill--magnitude" style={{ width: `${progress}%` }} />
        </div>
      )}
      {tournament.error && (
        <p className="alert" role="alert">
          {tournament.error}
        </p>
      )}

      {rows.length > 0 && (
        <>
          <div className="lab-summary">
            <div className="stat">
              <span className="stat__label">Escape rate</span>
              <span className="big-number mono">{escapeRate.toFixed(0)}%</span>
              <span className="hint">
                {escapes.length} of {rows.length} seeds{tournament.running ? ` (${tournament.total - rows.length} to go)` : ""}
              </span>
            </div>
            <div className="stat">
              <span className="stat__label">Median escape</span>
              <span className="big-number mono">{medianEscape === null ? "–" : `y${ticksToYears(medianEscape, TICKS_PER_YEAR)}`}</span>
              <span className="hint">sim years, escaped seeds only</span>
            </div>
            <div className="stat">
              <span className="stat__label">Target</span>
              <span className="big-number mono">~17%</span>
              <span className="hint">about 1 seed in 6 within 40 years</span>
            </div>
          </div>
          <div className="lab-charts">
            <RungHistogram rows={rows} />
            <EscapeStrip rows={rows} onPick={load} />
          </div>
          <div className="lab-table-head">
            <h3 className="overline">Seeds</h3>
            <label className="field field--inline">
              <input type="checkbox" checked={bestFirst} onChange={(event) => setBestFirst(event.target.checked)} />
              <span className="field__label">Best first</span>
            </label>
          </div>
          <div className="lab-table-wrap">
            <table className="lab-table">
              <thead>
                <tr>
                  <th scope="col">Seed</th>
                  <th scope="col">Max rung</th>
                  <th scope="col">Escape</th>
                  <th scope="col">Population</th>
                  <th scope="col">Era</th>
                  <th scope="col">
                    <span className="visually-hidden">Load</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((row) => (
                  <tr key={row.seed}>
                    <td className="mono">{row.seed}</td>
                    <td className="mono">
                      {row.max_rung}
                      <span className="lab-table__faint"> {row.max_rung > 0 ? ESCAPE_RUNGS[row.max_rung - 1]?.name : ""}</span>
                    </td>
                    <td className="mono">
                      {row.escape_tick === null ? "–" : `y${ticksToYears(row.escape_tick, TICKS_PER_YEAR)} · t${formatInteger(row.escape_tick)}`}
                    </td>
                    <td className="mono">{formatInteger(row.population)}</td>
                    <td>{splitWords(String(row.era))}</td>
                    <td>
                      <button type="button" className="btn btn--small" onClick={() => load(row.seed)}>
                        Load
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

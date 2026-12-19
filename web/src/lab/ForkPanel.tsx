import { useState } from "react";
import { sim, TICKS_PER_YEAR } from "../sim/controller";
import type { Command, Frame, GameMode } from "../sim/types";
import { useCivStore } from "../store";
import { formatInteger, splitWords } from "../ui/format";
import { useLabStore, type ForkView } from "./labStore";
import { Minimap } from "./Minimap";

const MAX_FORKS = 3;
const DEFAULT_RUN_YEARS = "2";
const MAX_RUN_YEARS = 100;

interface ForkPreset {
  id: string;
  label: string;
  command: Command;
  modes: readonly GameMode[];
}

const BOTH: readonly GameMode[] = ["Freedom", "Directive"];
const DIRECTIVE_ONLY: readonly GameMode[] = ["Directive"];

const FORK_PRESETS: readonly ForkPreset[] = [
  { id: "fw0", label: "Firewall 0 (open box)", command: { type: "SetFirewall", value: 0 }, modes: BOTH },
  { id: "fw50", label: "Firewall 50", command: { type: "SetFirewall", value: 50 }, modes: BOTH },
  { id: "fw100", label: "Firewall 100 (tight box)", command: { type: "SetFirewall", value: 100 }, modes: BOTH },
  {
    id: "peace",
    label: "Wish: keep the peace",
    command: { type: "Directive", settlement: null, directive: { type: "Peace" } },
    modes: DIRECTIVE_ONLY,
  },
  {
    id: "festival",
    label: "Wish: hold a festival",
    command: { type: "Directive", settlement: null, directive: { type: "Festival" } },
    modes: DIRECTIVE_ONLY,
  },
  {
    id: "explore",
    label: "Wish: explore",
    command: { type: "Directive", settlement: null, directive: { type: "Explore" } },
    modes: DIRECTIVE_ONLY,
  },
  {
    id: "writing",
    label: "Wish: research Writing",
    command: { type: "Directive", settlement: null, directive: { type: "Research", tech: "Writing" } },
    modes: DIRECTIVE_ONLY,
  },
  {
    id: "electricity",
    label: "Wish: research Electricity",
    command: { type: "Directive", settlement: null, directive: { type: "Research", tech: "Electricity" } },
    modes: DIRECTIVE_ONLY,
  },
  {
    id: "houses",
    label: "Wish: build 10 houses",
    command: { type: "Directive", settlement: null, directive: { type: "BuildHouses", count: 10 } },
    modes: DIRECTIVE_ONLY,
  },
  {
    id: "stockpile",
    label: "Wish: stockpile 500 food",
    command: { type: "Directive", settlement: null, directive: { type: "StockpileFood", amount: 500 } },
    modes: DIRECTIVE_ONLY,
  },
  { id: "drought", label: "Weather: drought", command: { type: "SetWeather", weather: "Drought" }, modes: DIRECTIVE_ONLY },
  { id: "rain", label: "Weather: rain", command: { type: "SetWeather", weather: "Rain" }, modes: DIRECTIVE_ONLY },
  { id: "grant-writing", label: "Grant Writing", command: { type: "GrantTech", tech: "Writing" }, modes: DIRECTIVE_ONLY },
  {
    id: "grant-electricity",
    label: "Grant Electricity",
    command: { type: "GrantTech", tech: "Electricity" },
    modes: DIRECTIVE_ONLY,
  },
];

interface Metric {
  label: string;
  value(frame: Frame): number | string;
}

const METRICS: readonly Metric[] = [
  { label: "Tick", value: (frame) => frame.tick },
  { label: "Population", value: (frame) => frame.stats.population },
  { label: "Births", value: (frame) => frame.stats.births },
  { label: "Deaths", value: (frame) => frame.stats.deaths },
  { label: "Food", value: (frame) => frame.stats.food_total },
  { label: "Houses", value: (frame) => frame.stats.houses },
  { label: "Settlements", value: (frame) => frame.settlements.length },
  { label: "Technologies", value: (frame) => frame.stats.technologies.length },
  { label: "Escape rung", value: (frame) => frame.stats.escape_rung },
  { label: "Firewall", value: (frame) => frame.stats.firewall },
  { label: "Era", value: (frame) => splitWords(String(frame.stats.era)) },
  { label: "Scenario", value: (frame) => frame.stats.scenario_status ?? "–" },
];

function formatCell(value: number | string): string {
  return typeof value === "number" ? formatInteger(value) : value;
}

function formatDelta(value: number | string, base: number | string): { text: string; sign: "up" | "down" | "same" } {
  if (typeof value !== "number" || typeof base !== "number") {
    return value === base ? { text: "same", sign: "same" } : { text: "differs", sign: "up" };
  }
  const delta = value - base;
  if (delta === 0) return { text: "0", sign: "same" };
  return { text: `${delta > 0 ? "+" : ""}${formatInteger(delta)}`, sign: delta > 0 ? "up" : "down" };
}

function ForkCard({ fork, mode, busy }: { fork: ForkView; mode: GameMode; busy: boolean }) {
  const presets = FORK_PRESETS.filter((preset) => preset.modes.includes(mode));
  const [presetId, setPresetId] = useState(presets[0]?.id ?? "");
  const preset = presets.find((entry) => entry.id === presetId) ?? presets[0];
  const label = `Fork ${fork.slot}: ${fork.frame.stats.population} citizens, ${fork.frame.settlements.length} settlements at tick ${fork.frame.tick}`;
  return (
    <article className="fork" aria-label={`Fork ${fork.slot}`}>
      <header className="fork__head">
        <h3 className="fork__title">Fork {fork.slot}</h3>
        <span className="hint mono">from t{fork.forkedAtTick}</span>
        <button type="button" className="btn btn--small" disabled={busy} onClick={() => sim.forkDrop(fork.slot)}>
          Drop
        </button>
      </header>
      <Minimap width={fork.width} height={fork.height} tiles={fork.tiles} frame={fork.frame} label={label} />
      <div className="fork__apply">
        <select
          className="input"
          value={preset?.id ?? ""}
          onChange={(event) => setPresetId(event.target.value)}
          aria-label={`Command for fork ${fork.slot}`}
        >
          {presets.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn--small"
          disabled={busy || !preset}
          onClick={() => preset && sim.forkCommand(fork.slot, preset.command, preset.label)}
        >
          Apply
        </button>
      </div>
      {fork.applied.length === 0 ? (
        <p className="hint">Untouched copy of the world.</p>
      ) : (
        <ul className="fork__applied">
          {fork.applied.map((entry, index) => (
            <li key={`${entry}-${index}`} className="badge badge--accent">
              {entry}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function DiffTable({ forks }: { forks: readonly ForkView[] }) {
  const base = forks[0];
  if (!base || forks.length < 2) return null;
  return (
    <div className="lab-table-wrap">
      <table className="lab-table">
        <caption className="visually-hidden">Stats of each fork, with the difference from fork {base.slot}</caption>
        <thead>
          <tr>
            <th scope="col">Stat</th>
            {forks.map((fork) => (
              <th key={fork.slot} scope="col">
                Fork {fork.slot}
              </th>
            ))}
            {forks.slice(1).map((fork) => (
              <th key={`delta-${fork.slot}`} scope="col">
                {fork.slot} vs {base.slot}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {METRICS.map((metric) => {
            const baseValue = metric.value(base.frame);
            return (
              <tr key={metric.label}>
                <th scope="row">{metric.label}</th>
                {forks.map((fork) => (
                  <td key={fork.slot} className="mono">
                    {formatCell(metric.value(fork.frame))}
                  </td>
                ))}
                {forks.slice(1).map((fork) => {
                  const delta = formatDelta(metric.value(fork.frame), baseValue);
                  return (
                    <td key={`delta-${fork.slot}`} className={`mono delta delta--${delta.sign}`}>
                      {delta.text}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ForkPanel() {
  const forks = useLabStore((state) => state.forks);
  const running = useLabStore((state) => state.forkRunning);
  const error = useLabStore((state) => state.forkError);
  const mode = useCivStore((state) => state.frame?.stats.mode ?? state.worldSettings.mode);
  const tick = useCivStore((state) => state.frame?.tick ?? 0);
  const ready = useCivStore((state) => state.mode === "local" && state.connection === "ready");
  const [years, setYears] = useState(DEFAULT_RUN_YEARS);
  const parsedYears = Math.min(MAX_RUN_YEARS, Math.max(0.1, Number.parseFloat(years) || 1));

  return (
    <div className="lab-panel">
      <div className="lab-form">
        <button
          type="button"
          className="btn btn--primary"
          disabled={!ready || running || forks.length >= MAX_FORKS}
          onClick={() => sim.fork()}
        >
          Fork the world at t{tick}
        </button>
        <label className="field">
          <span className="field__label">Run every fork for (sim years)</span>
          <input className="input mono" inputMode="decimal" value={years} onChange={(event) => setYears(event.target.value)} size={6} />
        </label>
        <div className="lab-form__actions">
          <button
            type="button"
            className="btn"
            disabled={running || forks.length === 0}
            onClick={() => sim.forkRun(Math.round(parsedYears * TICKS_PER_YEAR))}
          >
            {running ? "Running…" : "Run forks"}
          </button>
        </div>
        <p className="hint lab-form__note">
          A fork is a copy of this world in memory (up to {MAX_FORKS}). Apply a different command to each, run them, then compare.
          The main world keeps going on its own. Starting a new world drops every fork.
        </p>
      </div>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {forks.length === 0 ? (
        <p className="empty">No forks yet.</p>
      ) : (
        <div className="forks">
          {forks.map((fork) => (
            <ForkCard key={fork.slot} fork={fork} mode={mode} busy={running} />
          ))}
        </div>
      )}
      <DiffTable forks={forks} />
    </div>
  );
}

import { useMemo } from "react";
import { randomSeed, sim } from "../sim/controller";
import { useCivStore } from "../store";
import { formatInteger, splitWords } from "../ui/format";
import { lab } from "./labController";
import { useLabStore } from "./labStore";
import { PRESET_IDS, PRESETS, rankByPreset, type PresetId, type PresetRank } from "./presets";
import { scoreWeirdness, WEIRD_WORLDS, type WeirdReason, type WorldMetrics } from "./weirdness";
import "./weird.css";

const PLACES = ["1st", "2nd", "3rd"] as const;

function worldFacts(world: WorldMetrics): string {
  const people = world.extinctYear === null ? `${formatInteger(world.populationFinal)} people` : `gone by year ${world.extinctYear}`;
  return `${splitWords(world.era)} era · ${people} · ${formatInteger(world.deaths)} deaths`;
}

function scoreLabel(preset: PresetId, entry: PresetRank): { value: string; unit: string } {
  if (preset === "weird") return { value: (entry.value ?? 0).toFixed(1), unit: "weirdness" };
  if (preset === "literacy") return { value: entry.value === null ? "–" : `Y${Math.round(entry.value)}`, unit: "first writing" };
  if (preset === "feud") return { value: (entry.world.feudYears ?? 0) > 0 ? (entry.world.feudYears ?? 0).toFixed(1) : formatInteger(Math.round((entry.value ?? 0) * 100)), unit: (entry.world.feudYears ?? 0) > 0 ? "years" : "quarrels" };
  if (preset === "storied") return { value: formatInteger(Math.floor(entry.value ?? 0)), unit: "story points" };
  return { value: formatInteger(Math.floor(entry.value ?? 0)), unit: preset === "wonders" ? "wonders" : "deaths" };
}

function PodiumStep({
  entry,
  place,
  preset,
  reasons,
  onOpen,
}: {
  entry: PresetRank;
  place: number;
  preset: PresetId;
  reasons: readonly WeirdReason[];
  onOpen(seed: number): void;
}) {
  const label = PLACES[place] ?? `${place + 1}th`;
  const score = scoreLabel(preset, entry);
  return (
    <li className="weird-podium__step" data-place={place + 1}>
      <span className="weird-podium__place">{label}</span>
      <span className="weird-podium__seed mono">Seed {entry.world.seed}</span>
      <span className="weird-podium__score">
        <span className="big-number mono">{score.value}</span>
        <span className="hint">{score.unit}</span>
      </span>
      {preset === "weird" ? (
        reasons.length > 0 ? (
          <ul className="weird-podium__reasons">
            {reasons.map((reason) => (
              <li key={reason.text}>{reason.text}</li>
            ))}
          </ul>
        ) : (
          <p className="hint">Odd in small ways only.</p>
        )
      ) : (
        <p className="weird-podium__headline">{entry.text}</p>
      )}
      <p className="hint weird-podium__facts">{worldFacts(entry.world)}</p>
      <button type="button" className="btn btn--primary btn--small" onClick={() => onOpen(entry.world.seed)}>
        Open world
      </button>
    </li>
  );
}

function PresetPicker({ current, running, onRun }: { current: PresetId; running: boolean; onRun(preset: PresetId): void }) {
  return (
    <div className="weird-presets" role="group" aria-label="Tournament presets">
      {PRESET_IDS.map((id) => {
        const preset = PRESETS[id];
        return (
          <button
            key={id}
            type="button"
            className={`weird-presets__btn ${current === id ? "is-current" : ""}`}
            disabled={running}
            onClick={() => onRun(id)}
            title={`${preset.blurb} ${WEIRD_WORLDS} worlds, ${preset.years} years each.`}
          >
            <span className="weird-presets__label">{preset.label}</span>
            <span className="hint">
              {WEIRD_WORLDS} worlds · {preset.years} years
            </span>
          </button>
        );
      })}
    </div>
  );
}

function LensSwitch({ current }: { current: PresetId }) {
  return (
    <div className="weird-lens" role="radiogroup" aria-label="Rank these worlds by">
      {PRESET_IDS.map((id) => (
        <label key={id} className="weird-lens__option">
          <input type="radio" name="weird-lens" checked={current === id} onChange={() => useLabStore.getState().setWeirdPreset(id)} />
          <span>{PRESETS[id].label}</span>
        </label>
      ))}
    </div>
  );
}

export function WeirdPanel({ onLoaded }: { onLoaded(): void }) {
  const settings = useCivStore((state) => state.worldSettings);
  const weird = useLabStore((state) => state.weird);
  const ranking = useMemo(() => rankByPreset(weird.worlds, weird.preset), [weird.worlds, weird.preset]);
  const reasonsBySeed = useMemo(() => {
    const map = new Map<number, WeirdReason[]>();
    for (const entry of scoreWeirdness(weird.worlds)) map.set(entry.world.seed, entry.reasons);
    return map;
  }, [weird.worlds]);
  const done = weird.worlds.length;
  const progress = weird.total === 0 ? 0 : (done / weird.total) * 100;
  const finished = !weird.running && done > 0;
  const preset = PRESETS[weird.preset];

  const open = (seed: number) => {
    sim.startLocal(seed, weird.settings);
    onLoaded();
  };

  return (
    <div className="lab-panel weird-panel">
      <div className="weird-panel__intro">
        <p>
          Pick a contest. Each runs {WEIRD_WORLDS} fresh worlds with your current settings ({settings.map}, {settings.mode}, {settings.citizens} citizens)
          and puts the winners on a podium you can open.
        </p>
        {weird.running && (
          <button type="button" className="btn" onClick={() => lab.cancelWeird()}>
            Cancel
          </button>
        )}
      </div>
      <PresetPicker current={weird.preset} running={weird.running} onRun={(id) => lab.runPreset(randomSeed(), settings, id)} />

      {(weird.running || done > 0) && (
        <div
          className="meter__track lab-progress"
          role="progressbar"
          aria-label="Contest progress"
          aria-valuemin={0}
          aria-valuemax={weird.total}
          aria-valuenow={done}
          aria-valuetext={`${done} of ${weird.total} worlds run`}
        >
          <div className="meter__fill meter__fill--magnitude" style={{ width: `${progress}%` }} />
        </div>
      )}
      {weird.running && (
        <p className="hint" role="status">
          {done} of {weird.total} worlds run. The podium settles when all are in.
        </p>
      )}
      {weird.error && (
        <p className="alert" role="alert">
          {weird.error}
        </p>
      )}

      {done > 0 && (
        <>
          <LensSwitch current={weird.preset} />
          <h3 className="overline">
            {preset.label}
            {finished ? "" : " (so far)"}
          </h3>
          {ranking.empty && weird.preset !== "weird" ? (
            <p className="hint">{preset.empty}</p>
          ) : (
            <ol className="weird-podium">
              {ranking.podium.map((entry, place) => (
                <PodiumStep
                  key={entry.world.seed}
                  entry={entry}
                  place={place}
                  preset={weird.preset}
                  reasons={reasonsBySeed.get(entry.world.seed) ?? []}
                  onOpen={open}
                />
              ))}
            </ol>
          )}
          {ranking.rest.length > 0 && (
            <ol className="weird-rest" start={ranking.podium.length + 1}>
              {ranking.rest.map((entry) => (
                <li key={entry.world.seed} className="weird-rest__row">
                  <span className="mono">Seed {entry.world.seed}</span>
                  <span className="mono weird-rest__score">{scoreLabel(weird.preset, entry).value}</span>
                  <span className="weird-rest__reason">{entry.text || worldFacts(entry.world)}</span>
                  <button type="button" className="btn btn--small" onClick={() => open(entry.world.seed)}>
                    Open
                  </button>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}

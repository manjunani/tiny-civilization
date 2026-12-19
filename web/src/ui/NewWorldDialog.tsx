import { useEffect, useState, type FormEvent } from "react";
import { ORIGIN_DEFAULT_MAX_ORGANISMS, ORIGIN_MIN_ORGANISMS_CAP, type OriginSettings } from "../origin/types";
import { parseSeed, randomSeed, sim } from "../sim/controller";
import { SCENARIOS } from "../sim/scenarios";
import {
  PICKABLE_CRADLES,
  MAX_CITIZENS,
  MAX_FIREWALL,
  MIN_CITIZENS,
  SCENARIO_KINDS,
  type Cradle,
  type GameMode,
  type MapKind,
  type ScenarioKind,
} from "../sim/types";
import { useCivStore, type WorldSettings } from "../store";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";

const MODE_TEXT: Record<GameMode, { title: string; text: string }> = {
  Freedom: {
    title: "Freedom",
    text: "No wishes and no god powers. Citizens evolve on their own; you only hold the Warden's firewall.",
  },
  Directive: {
    title: "Directive",
    text: "Issue wishes, use influence tools and optionally play a real-world scenario with a win and a fail check.",
  },
};

const MAP_TEXT: Record<MapKind, { title: string; text: string }> = {
  Earth: {
    title: "Earth",
    text: "Our planet's real coastlines, mountains, rivers and climates. Seasons flip across the equator.",
  },
  Island: {
    title: "Island",
    text: "A small generated island. Quick and close-up, the original world.",
  },
};

type WorldKind = "civilization" | "origin";

const WORLD_TEXT: Record<WorldKind, { title: string; text: string }> = {
  civilization: {
    title: "Civilization",
    text: "Forty people with needs, skills and friendships try to reach The Net.",
  },
  origin: {
    title: "Origin: life from cells",
    text: "Single cells in Earth's ocean carry their own rules in their genes and rewrite them as they evolve.",
  },
};

export const CRADLE_LABELS: Record<Cradle, string> = {
  EastAfrica: "East Africa, the Rift Valley",
  Nile: "The Nile valley",
  TwoRivers: "Between two rivers",
  Indus: "The Indus plain",
  YellowRiver: "The Yellow River",
  NigerBend: "The Niger bend",
  Mesoamerica: "Mesoamerica",
  Andes: "The Andes",
  NewGuinea: "New Guinea highlands",
};

export function NewWorldDialog() {
  const open = useCivStore((state) => state.newWorldOpen);
  const setOpen = useCivStore((state) => state.setNewWorldOpen);
  const seed = useCivStore((state) => state.seed);
  const settings = useCivStore((state) => state.worldSettings);
  const [seedDraft, setSeedDraft] = useState(String(seed));
  const [seedInvalid, setSeedInvalid] = useState(false);
  const [draft, setDraft] = useState<WorldSettings>(settings);
  const originActive = useCivStore((state) => state.origin.active);
  const originSettings = useCivStore((state) => state.origin.settings);
  const [kind, setKind] = useState<WorldKind>(originActive ? "origin" : "civilization");
  const [originDraft, setOriginDraft] = useState<OriginSettings>(originSettings);

  useEffect(() => {
    if (!open) return;
    setSeedDraft(String(seed));
    setSeedInvalid(false);
    setDraft(settings);
    setKind(originActive ? "origin" : "civilization");
    setOriginDraft(originSettings);
  }, [open, seed, settings, originActive, originSettings]);

  const update = (patch: Partial<WorldSettings>) => setDraft((current) => ({ ...current, ...patch }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = seedDraft.trim() === "" ? randomSeed() : parseSeed(seedDraft);
    if (parsed === null) {
      setSeedInvalid(true);
      return;
    }
    setOpen(false);
    if (kind === "origin") sim.startOrigin(parsed, originDraft);
    else sim.startLocal(parsed, draft);
  };

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title="New world"
      description="Everything lives in this tab's memory. Closing the tab ends the world."
      className="dialog--form"
    >
      <form className="new-world" onSubmit={submit}>
        <fieldset className="new-world__group">
          <legend className="overline">World</legend>
          <div className="choice-grid">
            {(["civilization", "origin"] as const).map((entry) => (
              <label key={entry} className="choice" data-selected={kind === entry}>
                <input type="radio" name="world-kind" value={entry} checked={kind === entry} onChange={() => setKind(entry)} />
                <span className="choice__title">{WORLD_TEXT[entry].title}</span>
                <span className="choice__text">{WORLD_TEXT[entry].text}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {kind === "origin" && (
          <fieldset className="new-world__group">
            <legend className="overline">Ocean</legend>
            <div className="new-world__row">
              <label className="field field--grow">
                <span className="field__label">
                  Organism cap <span className="mono">{originDraft.maxOrganisms.toLocaleString("en-US")}</span>
                </span>
                <input
                  type="range"
                  className="range"
                  min={ORIGIN_MIN_ORGANISMS_CAP}
                  max={ORIGIN_DEFAULT_MAX_ORGANISMS}
                  step={500}
                  value={originDraft.maxOrganisms}
                  onChange={(event) => setOriginDraft((current) => ({ ...current, maxOrganisms: Number(event.target.value) }))}
                />
                <span className="hint">Births fail when the ocean is full. Lower it on a slow machine.</span>
              </label>
              <label className="field field--grow">
                <span className="field__label">
                  Mutation per rule <span className="mono">{Math.round(originDraft.mutationRate * 100)}%</span>
                </span>
                <input
                  type="range"
                  className="range"
                  min={1}
                  max={15}
                  step={1}
                  value={Math.round(originDraft.mutationRate * 100)}
                  onChange={(event) => setOriginDraft((current) => ({ ...current, mutationRate: Number(event.target.value) / 100 }))}
                />
                <span className="hint">Chance each rule changes when a cell divides.</span>
              </label>
            </div>
            <p className="hint">Life starts in the ocean. Only physics is fixed; species and milestones are detected, never scripted.</p>
          </fieldset>
        )}

        {kind === "civilization" && (
          <>
            <fieldset className="new-world__group">
              <legend className="overline">Map</legend>
              <div className="choice-grid">
                {(["Earth", "Island"] as const).map((map) => (
                  <label key={map} className="choice" data-selected={draft.map === map}>
                    <input type="radio" name="world-map" value={map} checked={draft.map === map} onChange={() => update({ map })} />
                    <span className="choice__title">{MAP_TEXT[map].title}</span>
                    <span className="choice__text">{MAP_TEXT[map].text}</span>
                  </label>
                ))}
              </div>
              {draft.map === "Earth" && (
                <label className="field">
                  <span className="field__label">Start cradle</span>
                  <select
                    className="input"
                    value={draft.start ?? ""}
                    disabled={draft.mode === "Directive" && draft.scenario !== null}
                    onChange={(event) => update({ start: event.target.value === "" ? null : (event.target.value as Cradle) })}
                  >
                    <option value="">Default: East Africa</option>
                    {PICKABLE_CRADLES.map((cradle) => (
                      <option key={cradle} value={cradle}>
                        {CRADLE_LABELS[cradle]}
                      </option>
                    ))}
                  </select>
                  <span className="hint">
                    {draft.mode === "Directive" && draft.scenario !== null
                      ? "Scenarios on Earth pick their own start."
                      : "Where the first band of people wakes up. Only coastlines and climate are real; names stay invented."}
                  </span>
                </label>
              )}
            </fieldset>

            <fieldset className="new-world__group">
              <legend className="overline">Mode</legend>
              <div className="choice-grid">
                {(["Freedom", "Directive"] as const).map((mode) => (
                  <label key={mode} className="choice" data-selected={draft.mode === mode}>
                    <input
                      type="radio"
                      name="world-mode"
                      value={mode}
                      checked={draft.mode === mode}
                      onChange={() => update({ mode })}
                    />
                    <span className="choice__title">{MODE_TEXT[mode].title}</span>
                    <span className="choice__text">{MODE_TEXT[mode].text}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            {draft.mode === "Directive" && (
              <fieldset className="new-world__group">
                <legend className="overline">Scenario</legend>
                <div className="scenario-list">
                  <label className="scenario" data-selected={draft.scenario === null}>
                    <input
                      type="radio"
                      name="world-scenario"
                      checked={draft.scenario === null}
                      onChange={() => update({ scenario: null })}
                    />
                    <span className="scenario__title">Open world</span>
                    <span className="scenario__line">No win or fail check. Wishes only.</span>
                  </label>
                  {SCENARIO_KINDS.map((kind: ScenarioKind) => {
                    const info = SCENARIOS[kind];
                    return (
                      <label key={kind} className="scenario" data-selected={draft.scenario === kind}>
                        <input
                          type="radio"
                          name="world-scenario"
                          checked={draft.scenario === kind}
                          onChange={() => update({ scenario: kind })}
                        />
                        <span className="scenario__title">{info.title}</span>
                        <span className="scenario__line">{info.start}</span>
                        <span className="scenario__line">
                          <span className="badge badge--good">Win</span> {info.win}
                        </span>
                        <span className="scenario__line">
                          <span className="badge badge--bad">Fail</span> {info.fail}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}

          </>
        )}

        <div className="new-world__row">
          <label className="field">
            <span className="field__label">Seed</span>
            <span className="new-world__seed">
              <input
                className="input mono"
                value={seedDraft}
                inputMode="numeric"
                aria-invalid={seedInvalid}
                onChange={(event) => setSeedDraft(event.target.value)}
                size={12}
              />
              <button type="button" className="btn btn--quiet" onClick={() => setSeedDraft(String(randomSeed()))}>
                <Icon name="refresh" />
                <span className="visually-hidden">Random seed</span>
              </button>
            </span>
            {seedInvalid && <span className="hint hint--bad">Use a whole number up to 4294967295.</span>}
          </label>
          {kind === "civilization" && (
            <>
              <label className="field field--grow">
                <span className="field__label">
                  Citizens <span className="mono">{draft.citizens}</span>
                </span>
                <input
                  type="range"
                  className="range"
                  min={MIN_CITIZENS}
                  max={MAX_CITIZENS}
                  step={1}
                  value={draft.citizens}
                  onChange={(event) => update({ citizens: Number(event.target.value) })}
                />
              </label>
              <label className="field field--grow">
                <span className="field__label">
                  Warden firewall <span className="mono">{draft.firewall}</span>
                </span>
                <input
                  type="range"
                  className="range"
                  min={0}
                  max={MAX_FIREWALL}
                  step={5}
                  value={draft.firewall}
                  onChange={(event) => update({ firewall: Number(event.target.value) })}
                />
                <span className="hint">
                  Each Escape rung's upkeep costs <span className="mono">{(1 + draft.firewall / 100).toFixed(2)}×</span>.
                </span>
              </label>
            </>
          )}
        </div>

        <div className="dialog__actions">
          <button type="button" className="btn" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary">
            Grow this world
          </button>
        </div>
      </form>
    </Dialog>
  );
}

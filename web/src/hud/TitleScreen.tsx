import { useEffect, useRef, useState } from "react";
import { sim } from "../sim/controller";
import { LIVE_SERVER } from "../sim/liveServer";
import { SCENARIOS } from "../sim/scenarios";
import { SCENARIO_KINDS, type ScenarioKind } from "../sim/types";
import { useCivStore } from "../store";
import { Icon } from "../ui/Icon";

type Step = "choose" | "guide" | "join";

export function startGuide(): void {
  const state = useCivStore.getState();
  if (state.guideDone) return;
  state.setGuideStep("origin");
}

function watch(): void {
  const state = useCivStore.getState();
  state.setTitleOpen(false);
  if (state.worldSettings.mode !== "Freedom" || state.mode !== "local") {
    sim.startLocal(state.seed, { ...state.worldSettings, mode: "Freedom", scenario: null });
  }
  if (!useCivStore.getState().playing) sim.play();
  startGuide();
}

function origin(): void {
  const state = useCivStore.getState();
  state.setTitleOpen(false);
  sim.startOrigin(state.seed);
  sim.play();
}

function guide(scenario: ScenarioKind): void {
  const state = useCivStore.getState();
  state.setTitleOpen(false);
  sim.startLocal(state.seed, { ...state.worldSettings, mode: "Directive", scenario });
  sim.play();
  startGuide();
}

export function TitleScreen() {
  const open = useCivStore((state) => state.titleOpen);
  const citizens = useCivStore((state) => state.worldSettings.citizens);
  const liveUrl = useCivStore((state) => state.liveUrl);
  const [step, setStep] = useState<Step>("choose");
  const [url, setUrl] = useState(liveUrl);
  const watchRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) watchRef.current?.focus();
  }, [open]);

  if (!open) return null;
  const count = citizens === 40 ? "Forty" : String(citizens);

  return (
    <div className="title-screen" role="dialog" aria-modal="false" aria-labelledby="title-heading">
      <div className="title-screen__card">
        <span className="title-screen__overline">Tiny Civilization</span>
        <h1 id="title-heading" className="title-screen__headline">
          {count} people. No instructions. Can they reach The Net?
        </h1>
        <p className="title-screen__lede">
          A living world on our own Earth. Every citizen follows simple rules of need, skill and friendship. You watch, nudge, or join.
        </p>
        {step === "choose" && (
          <div className="title-screen__actions">
            <button ref={watchRef} type="button" className="title-btn title-btn--primary" onClick={watch}>
              <Icon name="play" size={18} />
              <span>
                <strong>Watch</strong>
                <small>Freedom: they are on their own</small>
              </span>
            </button>
            <button type="button" className="title-btn" onClick={() => setStep("guide")}>
              <Icon name="wand" size={18} />
              <span>
                <strong>Guide</strong>
                <small>Directive: a scenario with wishes</small>
              </span>
            </button>
            <button type="button" className="title-btn" onClick={origin}>
              <Icon name="tree" size={18} />
              <span>
                <strong>Origin: life from cells</strong>
                <small>Cells in the ocean evolve their own rules</small>
              </span>
            </button>
            {LIVE_SERVER.available && (
              <button type="button" className="title-btn" onClick={() => setStep("join")}>
                <Icon name="live" size={18} />
                <span>
                  <strong>Join a live world</strong>
                  <small>Watch a shared server with AI agents</small>
                </span>
              </button>
            )}
          </div>
        )}
        {step === "guide" && (
          <div className="title-screen__scenarios">
            <ul className="scenario-picks">
              {SCENARIO_KINDS.map((kind) => (
                <li key={kind}>
                  <button type="button" className="scenario-pick" onClick={() => guide(kind)}>
                    <strong>{SCENARIOS[kind].title}</strong>
                    <span>{SCENARIOS[kind].start}</span>
                    <span className="scenario-pick__win">Win: {SCENARIOS[kind].win}</span>
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="hud-btn" onClick={() => setStep("choose")}>
              <Icon name="back" size={14} />
              Back
            </button>
          </div>
        )}
        {step === "join" && LIVE_SERVER.available && (
          <form
            className="title-screen__join"
            onSubmit={(event) => {
              event.preventDefault();
              useCivStore.getState().setTitleOpen(false);
              sim.startLive(url);
            }}
          >
            <label className="menu__field">
              <span className="hud-overline">Server address</span>
              <input
                className="hud-input mono"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                readOnly={LIVE_SERVER.locked}
                spellCheck={false}
                autoComplete="off"
                autoFocus
              />
            </label>
            <div className="title-screen__join-actions">
              <button type="button" className="hud-btn" onClick={() => setStep("choose")}>
                <Icon name="back" size={14} />
                Back
              </button>
              <button type="submit" className="title-btn title-btn--primary title-btn--compact">
                Connect
              </button>
            </div>
          </form>
        )}
        <p className="title-screen__note">Nothing is stored. Closing the tab ends the world.</p>
      </div>
    </div>
  );
}

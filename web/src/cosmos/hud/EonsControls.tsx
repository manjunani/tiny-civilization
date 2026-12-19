import { useState } from "react";
import { sim } from "../../sim/controller";
import { useCivStore } from "../../store";
import { Dialog } from "../../ui/Dialog";
import { formatInteger } from "../../ui/format";
import { Icon } from "../../ui/Icon";
import { EONS_SPEEDS, TIER_NAMES } from "../contract";
import { cosmosController } from "../controller";
import { useCosmos, useKardashev, usePreview } from "../hooks";
import { canEnterEons } from "../kardashev";
import { formatYears } from "../timeline";
import { CosmosPreviewBadge } from "./PreviewBadge";

export function EnterEonsButton() {
  const kardashev = useKardashev();
  const preview = usePreview();
  const local = useCivStore((state) => state.mode === "local" && !state.origin.active);
  const ready = useCivStore((state) => state.connection === "ready");
  const [confirming, setConfirming] = useState(false);
  if (!local || !canEnterEons(kardashev, preview)) return null;
  return (
    <>
      <button
        type="button"
        className="hud-btn hud-btn--small eons-enter"
        disabled={!ready}
        onClick={() => setConfirming(true)}
        title="Freeze Earth and play on in turns of years, then thousands of years"
      >
        Eons
      </button>
      <Dialog
        open={confirming}
        title="Enter Eons?"
        description="Earth freezes into a summary and named citizens stop being simulated. The run goes on as colonies, a turn at a time. There is no way back to the hourly map in this world."
        onClose={() => setConfirming(false)}
      >
        {preview && <p className="hint">This build has no Kardashev core yet, so Eons runs on preview data.</p>}
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={() => setConfirming(false)}>
            Stay on Earth
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              setConfirming(false);
              cosmosController.enterEons();
            }}
          >
            Enter Eons
          </button>
        </div>
      </Dialog>
    </>
  );
}

export function EonsTimePill() {
  const playing = useCivStore((state) => state.playing);
  const ready = useCivStore((state) => state.connection === "ready");
  const speed = useCosmos((state) => state.eonsSpeed);
  const turn = useCosmos((state) => state.view?.turn ?? 0);
  const year = useCosmos((state) => state.view?.year ?? 0);
  const tier = useCosmos((state) => state.view?.tier ?? 0);
  const turnYears = useCosmos((state) => state.view?.turn_years ?? 1);
  return (
    <div className="time-pill glass eons-pill" role="group" aria-label="Eons time controls">
      <button
        type="button"
        className="time-pill__play"
        onClick={() => sim.togglePlay()}
        disabled={!ready}
        aria-pressed={playing}
        title={playing ? "Pause (Space)" : "Play (Space)"}
      >
        <Icon name={playing ? "pause" : "play"} size={18} />
        <span className="visually-hidden">{playing ? "Pause" : "Play"}</span>
      </button>
      <span className="time-pill__date eons-pill__date" title={`Turn ${formatInteger(turn)}, ${formatYears(turnYears)} a turn`}>
        <span className="eons-pill__label">Eons</span>
        <span>{TIER_NAMES[tier]}</span>
        <span className="eons-pill__year mono">year {formatYears(year, true)}</span>
      </span>
      <div className="speed-group" role="radiogroup" aria-label={`Turns a second, now ${playing ? speed : "paused"}`}>
        {EONS_SPEEDS.map((entry, index) => (
          <button
            key={entry}
            type="button"
            role="radio"
            aria-checked={playing && speed === entry}
            data-selected={speed === entry}
            data-paused={!playing}
            className="speed-group__item"
            disabled={!ready}
            onClick={() => {
              cosmosController.setEonsSpeed(entry);
              if (!useCivStore.getState().playing) sim.play();
            }}
            title={`${entry} turn${entry === 1 ? "" : "s"} a second (key ${index + 1})`}
          >
            {entry}/s
          </button>
        ))}
      </div>
      <CosmosPreviewBadge />
    </div>
  );
}

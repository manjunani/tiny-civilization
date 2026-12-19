import { useViewLatitude } from "../../hud/TimePill";
import { originYearPhase, seasonAtPhase } from "../../map/seasons";
import { sim } from "../../sim/controller";
import { localSeason } from "../../sim/time";
import { useCivStore } from "../../store";
import { formatInteger } from "../../ui/format";
import { Icon } from "../../ui/Icon";
import { ORIGIN_SPEEDS } from "../slice";
import { ORIGIN_SEASON_TICKS } from "../types";
import { useOrigin } from "./hooks";

function speedLabel(speed: number): string {
  return ORIGIN_SPEEDS.find((entry) => entry.speed === speed)?.name ?? `${speed} ticks a second`;
}

export function OriginTimePill() {
  const playing = useCivStore((state) => state.playing);
  const ready = useCivStore((state) => state.connection === "ready");
  const devMode = useCivStore((state) => state.devMode);
  const speed = useOrigin((origin) => origin.speed);
  const tick = useOrigin((origin) => origin.frame?.tick ?? null);
  const generation = useOrigin((origin) => origin.frame?.tail.stats.max_generation ?? 0);
  const latitude = useViewLatitude();
  const season = tick === null ? null : localSeason(seasonAtPhase(originYearPhase(tick, ORIGIN_SEASON_TICKS)), latitude);

  return (
    <div className="time-pill glass" role="group" aria-label="Time controls">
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
      <span className="time-pill__date origin-clock">
        {tick === null ? (
          "Warming the ocean…"
        ) : (
          <>
            {season && (
              <>
                <span className="origin-clock__season" title="Season where the map is centred">
                  {season}
                </span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="mono">{formatInteger(tick)}</span>
            <span className="origin-clock__unit">ticks</span>
            <span aria-hidden="true">·</span>
            <span className="origin-clock__unit">gen</span>
            <span className="mono">{formatInteger(generation)}</span>
          </>
        )}
      </span>
      <div className="speed-group" role="radiogroup" aria-label={`Speed, now ${playing ? speedLabel(speed) : "paused"}`}>
        {ORIGIN_SPEEDS.map((entry, index) => (
          <button
            key={entry.speed}
            type="button"
            role="radio"
            aria-checked={playing && speed === entry.speed}
            data-selected={speed === entry.speed}
            data-paused={!playing}
            className={`speed-group__item ${entry.name === "Epochs" ? "speed-group__item--epochs" : ""}`}
            disabled={!ready}
            onClick={() => sim.setOriginSpeed(entry.speed)}
            title={`${entry.name}: ${entry.hint} (key ${index + 1})`}
          >
            {entry.name}
          </button>
        ))}
      </div>
      {devMode && (
        <button type="button" className="hud-icon-btn" onClick={() => sim.step(1)} disabled={!ready} title="Step one tick (.)">
          <Icon name="step" size={14} />
          <span className="visually-hidden">Step one tick</span>
        </button>
      )}
    </div>
  );
}

export function PreviewBadge() {
  const preview = useOrigin((origin) => origin.preview);
  if (!preview) return null;
  return (
    <span
      className="origin-preview"
      role="note"
      title="This civ.wasm has no Origin exports yet, so a small TypeScript stand-in draws these cells. The real rules arrive with the Rust core."
    >
      Preview data
    </span>
  );
}

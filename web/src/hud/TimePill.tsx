import { useInEons } from "../cosmos/hooks";
import { EnterEonsButton, EonsTimePill } from "../cosmos/hud/EonsControls";
import { sim } from "../sim/controller";
import { mapApi } from "../map/mapApi";
import { viewLatitude } from "../map/seasons";
import { NAMED_SPEEDS, dateInWords, localSeason, speedName } from "../sim/time";
import { useCivStore } from "../store";
import { PlaybackControls } from "./PlaybackControls";
import { Icon, weatherIcon } from "../ui/Icon";
import { climateNote } from "../realm/queries";
import "../realm/realm.css";

export function useViewLatitude(): number | null {
  const terrain = useCivStore((state) => state.terrain);
  const cameraY = useCivStore((state) => state.camera.y);
  const zoom = useCivStore((state) => state.camera.zoom);
  return viewLatitude({ y: cameraY, zoom }, mapApi.viewSize().height, terrain);
}

function DateLabel() {
  const globalSeason = useCivStore((state) => state.frame?.season);
  const reported = useCivStore((state) => state.frame?.local_season);
  const latitude = useViewLatitude();
  const season = globalSeason && latitude !== null ? localSeason(globalSeason, latitude) : (reported ?? globalSeason);
  const year = useCivStore((state) => state.frame?.year);
  const weather = useCivStore((state) => state.frame?.weather);
  const hasFrame = useCivStore((state) => state.frame !== null);
  if (!hasFrame) return <span className="time-pill__date">Growing a world…</span>;
  return (
    <span className="time-pill__date" title={weather ? `Weather: ${weather}` : undefined}>
      <span className="time-pill__weather" aria-label={`Weather ${weather ?? "unknown"}`} role="img">
        <Icon name={weatherIcon(weather)} size={16} />
      </span>
      <span>{dateInWords(season, year)}</span>
    </span>
  );
}

function ClimateNote() {
  const climate = useCivStore((state) => state.frame?.climate ?? null);
  const hazards = useCivStore((state) => state.frame?.hazards);
  const year = useCivStore((state) => state.frame?.year);
  const note = climateNote(climate, hazards, year);
  if (note === null) return null;
  return (
    <span className={`climate-note ${note.tone === "bad" ? "climate-note--bad" : ""}`} role="status" title={note.long} aria-label={note.long}>
      {note.short}
    </span>
  );
}

function DevReadout() {
  const tick = useCivStore((state) => state.frame?.tick);
  const ready = useCivStore((state) => state.connection === "ready");
  const local = useCivStore((state) => state.mode === "local");
  return (
    <span className="time-pill__dev">
      <span className="mono" title="Simulation tick">
        t{tick ?? 0}
      </span>
      {local && (
        <button type="button" className="hud-icon-btn" onClick={() => sim.step(1)} disabled={!ready} title="Step one tick (.)">
          <Icon name="step" size={14} />
          <span className="visually-hidden">Step one tick</span>
        </button>
      )}
    </span>
  );
}

export function TimePill() {
  const mode = useCivStore((state) => state.mode);
  const playing = useCivStore((state) => state.playing);
  const speed = useCivStore((state) => state.speed);
  const ready = useCivStore((state) => state.connection === "ready");
  const devMode = useCivStore((state) => state.devMode);
  const agents = useCivStore((state) => state.frame?.stats.agents ?? 0);
  const connection = useCivStore((state) => state.connection);
  const guideSpeed = useCivStore((state) => state.guideStep === "speed");
  const eons = useInEons();

  if (mode === "live") {
    const live = connection === "live";
    return (
      <div className="time-pill glass" role="group" aria-label="World clock">
        <span className={`live-pill ${live ? "" : "live-pill--off"}`} role="status">
          <span className="live-pill__dot" aria-hidden="true" />
          {live ? "LIVE" : connection === "connecting" ? "CONNECTING" : "OFFLINE"} · {agents} agent{agents === 1 ? "" : "s"}
        </span>
        <DateLabel />
        <ClimateNote />
        <PlaybackControls />
        {devMode && <DevReadout />}
      </div>
    );
  }

  if (eons) return <EonsTimePill />;

  return (
    <div className={`time-pill glass ${guideSpeed ? "is-guided" : ""}`} role="group" aria-label="Time controls">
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
      <DateLabel />
      <ClimateNote />
      <div className="speed-group" role="radiogroup" aria-label={`Speed, now ${playing ? speedName(speed) : "paused"}`}>
        {NAMED_SPEEDS.map((entry, index) => (
          <button
            key={entry.speed}
            type="button"
            role="radio"
            aria-checked={playing && speed === entry.speed}
            data-selected={speed === entry.speed}
            data-paused={!playing}
            className="speed-group__item"
            disabled={!ready}
            onClick={() => sim.setSpeed(entry.speed)}
            title={`${entry.name}: ${entry.hint} (key ${index + 1})`}
          >
            {entry.name}
          </button>
        ))}
      </div>
      <EnterEonsButton />
      {devMode && <DevReadout />}
    </div>
  );
}

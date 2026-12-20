import { sim } from "../sim/controller";
import { PLAYBACK_SPEEDS } from "../sim/playback";
import { useCivStore } from "../store";

function speedLabel(speed: number): string {
  return speed === 0.5 ? "½×" : `${speed}×`;
}

export function PlaybackControls() {
  const speed = useCivStore((state) => state.playbackSpeed);
  const behind = useCivStore((state) => state.playbackBehind);
  const lagging = behind >= 1;
  return (
    <div className="playback" role="group" aria-label="Playback speed on this screen">
      <div className="speed-group" role="radiogroup" aria-label={`Playback ${speedLabel(speed)}`}>
        {PLAYBACK_SPEEDS.map((entry) => (
          <button
            key={entry}
            type="button"
            role="radio"
            aria-checked={speed === entry}
            data-selected={speed === entry}
            className="speed-group__item"
            onClick={() => sim.setPlaybackSpeed(entry)}
            title={entry < 1 ? "Slow the replay on this screen; the world itself keeps its pace" : entry > 1 ? "Catch up to live faster" : "Play at the world's own pace"}
          >
            {speedLabel(entry)}
          </button>
        ))}
      </div>
      <span className={`playback__lag mono ${lagging ? "" : "playback__lag--live"}`} role="status">
        {lagging ? `${Math.round(behind)} s behind` : "at live"}
      </span>
    </div>
  );
}

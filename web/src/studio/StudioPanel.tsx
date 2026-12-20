import { useState } from "react";
import { CaptureControls } from "../capture/CaptureControls";
import { DirectorControls } from "../director/DirectorControls";
import { OverlayControls } from "../broadcast/OverlayControls";
import { useDirectorStore } from "../director/directorStore";
import { Icon } from "../ui/Icon";
import { setSound, setSoundVolume, soundVolume } from "./sound";
import "./studio.css";

function SoundControls() {
  const on = useDirectorStore((state) => state.soundOn);
  const [volume, setVolume] = useState(soundVolume);
  return (
    <section className="studio__section" aria-labelledby="studio-sound">
      <h3 id="studio-sound" className="hud-overline">
        Sound
      </h3>
      <label className="studio__toggle">
        <input type="checkbox" checked={on} onChange={(event) => setSound(event.target.checked)} />
        <span>Ambience and event chimes</span>
      </label>
      <label className="studio__range">
        <span className="hint">Volume</span>
        <input
          type="range"
          className="hud-range"
          min={0}
          max={100}
          step={5}
          value={Math.round(volume * 100)}
          disabled={!on}
          onChange={(event) => {
            const value = Number(event.target.value) / 100;
            setVolume(value);
            setSoundVolume(value);
          }}
        />
      </label>
      <p className="hint">Wind and birds follow the land and season under the camera. Off until you turn it on.</p>
    </section>
  );
}

export default function StudioPanel({ onClose }: { onClose(): void }) {
  return (
    <div className="hud-popover hud-popover--studio studio glass" role="dialog" aria-label="Studio: director, overlay, capture and sound">
      <header className="hud-popover__head">
        <h2 className="hud-overline">Studio</h2>
        <button type="button" className="hud-icon-btn" onClick={onClose} title="Close (Esc)">
          <Icon name="close" size={14} />
          <span className="visually-hidden">Close the studio</span>
        </button>
      </header>
      <div className="studio__body">
        <DirectorControls />
        <OverlayControls />
        <CaptureControls />
        <SoundControls />
      </div>
    </div>
  );
}

import { useDirectorStore, type OverlayPreset } from "../director/directorStore";
import { useCivStore } from "../store";
import "./broadcast.css";

const PRESETS: readonly { preset: OverlayPreset; label: string; hint: string }[] = [
  { preset: "off", label: "Off", hint: "The usual controls" },
  { preset: "16:9", label: "16:9", hint: "Broadcast: name plates, ticker, Escape Ladder, agent bug, lower third and minimap" },
  { preset: "9:16", label: "9:16 reel", hint: "Vertical reel: a 9:16 safe frame with the overlay reflowed inside it and big captions" },
  { preset: "clean", label: "Clean", hint: "Only the map, with captions" },
];

export function OverlayControls() {
  const overlay = useDirectorStore((state) => state.overlay);
  const bigCaptions = useDirectorStore((state) => state.bigCaptions);
  const following = useCivStore((state) => state.following && state.selectedId !== null);
  return (
    <section className="studio__section" aria-labelledby="studio-overlay">
      <h3 id="studio-overlay" className="hud-overline">
        Overlay
      </h3>
      <div className="studio-presets" role="radiogroup" aria-label="Overlay preset">
        {PRESETS.map((entry) => (
          <button
            key={entry.preset}
            type="button"
            role="radio"
            aria-checked={overlay === entry.preset}
            className="studio-presets__item"
            title={entry.hint}
            onClick={() => useDirectorStore.getState().setOverlay(entry.preset)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <label className="studio__toggle">
        <input type="checkbox" checked={bigCaptions} onChange={(event) => useDirectorStore.getState().setBigCaptions(event.target.checked)} />
        <span>Big captions for births, deaths, discoveries and rungs</span>
      </label>
      <p className="hint">
        {following
          ? "Following a citizen: their name plate stays pinned above them."
          : "Select a citizen and press F to follow them with a pinned name plate."}{" "}
        Esc leaves the overlay.
      </p>
    </section>
  );
}

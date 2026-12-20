import { useEffect, useMemo, useState } from "react";
import { ShareCardButton } from "../cards/ShareCardButton";
import { markManualMove } from "../map/mapApi";
import { fetchChronicle, sim } from "../sim/controller";
import type { ChronicleEntry } from "../sim/types";
import { useCivStore } from "../store";
import { HOLD_MS } from "./core";
import { useDirectorStore, type DirectorPhase } from "./directorStore";
import { eraBookmarks, type EraBookmark } from "./eraBookmarks";
import "./director.css";
import { useThrottledCiv } from "../sim/useThrottled";

const CHRONICLE_REFRESH_MS = 15_000;

const PHASE_WORDS: Record<DirectorPhase, string> = {
  idle: "Watching for drama",
  glide: "Moving to",
  hold: "On",
  return: "Heading back",
  manual: "Paused while you hold the camera",
};

let bookmarkCaptionTimer: ReturnType<typeof setTimeout> | null = null;

function jumpTo(bookmark: EraBookmark): void {
  const director = useDirectorStore.getState();
  if (bookmark.x !== null && bookmark.y !== null) {
    markManualMove();
    useCivStore.getState().focusOn(bookmark.x, bookmark.y, true);
    const state = useCivStore.getState();
    if (bookmark.citizen !== null && state.frame?.citizens.some((citizen) => citizen.id === bookmark.citizen)) sim.select(bookmark.citizen);
  }
  director.showCaption({
    title: `${bookmark.era} era · Year ${bookmark.year}`,
    text: bookmark.text.length > 0 ? bookmark.text : bookmark.title,
    kind: "EraReached",
    x: bookmark.x,
    y: bookmark.y,
  });
  if (bookmarkCaptionTimer !== null) clearTimeout(bookmarkCaptionTimer);
  const nonce = useDirectorStore.getState().caption?.nonce;
  bookmarkCaptionTimer = setTimeout(() => {
    bookmarkCaptionTimer = null;
    if (useDirectorStore.getState().caption?.nonce === nonce) useDirectorStore.getState().clearCaption();
  }, HOLD_MS);
}

function useChronicle(enabled: boolean): ChronicleEntry[] {
  const [entries, setEntries] = useState<ChronicleEntry[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const refresh = () => {
      fetchChronicle()
        .then((next) => {
          if (!cancelled) setEntries(next);
        })
        .catch(() => undefined);
    };
    refresh();
    const timer = setInterval(refresh, CHRONICLE_REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [enabled]);
  return entries;
}

function EraBookmarks() {
  const hasFrame = useCivStore((state) => state.frame !== null);
  const events = useThrottledCiv((state) => state.events);
  const chronicle = useChronicle(hasFrame);
  const bookmarks = useMemo(() => eraBookmarks(chronicle, events), [chronicle, events]);
  return (
    <div className="director__bookmarks">
      <h4 className="hud-overline">Era bookmarks</h4>
      {bookmarks.length === 0 ? (
        <p className="hint">Each era gets a bookmark here once the chronicle records it.</p>
      ) : (
        <ol className="director__bookmark-list">
          {bookmarks.map((bookmark) => (
            <li key={bookmark.era} className="director__bookmark">
              <button type="button" className="director__bookmark-jump" onClick={() => jumpTo(bookmark)} title={bookmark.text || bookmark.title}>
                <span className="director__bookmark-era">{bookmark.era}</span>
                <span className="director__bookmark-year mono">Year {bookmark.year}</span>
                <span className="director__bookmark-text">{bookmark.text || bookmark.title}</span>
              </button>
              <ShareCardButton request={{ kind: "era", era: bookmark.era }} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function DirectorControls() {
  const directorOn = useDirectorStore((state) => state.directorOn);
  const phase = useDirectorStore((state) => state.phase);
  const caption = useDirectorStore((state) => state.caption);
  const skipping = useDirectorStore((state) => state.skipping);
  const slowMotion = useDirectorStore((state) => state.slowMotion);
  const local = useCivStore((state) => state.mode === "local" && state.connection === "ready" && !state.origin.active);
  const status = directorOn ? (phase === "glide" || phase === "hold") && caption ? `${PHASE_WORDS[phase]} ${caption.title}` : PHASE_WORDS[phase] : "Off: the camera stays where you put it";
  return (
    <section className="studio__section director" aria-labelledby="studio-director">
      <h3 id="studio-director" className="hud-overline">
        Director
      </h3>
      <label className="studio__toggle">
        <input type="checkbox" checked={directorOn} onChange={(event) => useDirectorStore.getState().setDirectorOn(event.target.checked)} />
        <span>Auto-camera follows the drama</span>
      </label>
      <p className="director__status" role="status" aria-live="polite">
        {status}
      </p>
      <div className="studio__row">
        {skipping ? (
          <button type="button" className="hud-btn hud-btn--small" onClick={() => useDirectorStore.getState().setSkipping(false)}>
            Skipping… cancel
          </button>
        ) : (
          <button
            type="button"
            className="hud-btn hud-btn--small"
            disabled={!local}
            onClick={() => useDirectorStore.getState().setSkipping(true)}
            title={local ? "Run fast until something dramatic happens, then look at it" : "Only in a world running in this tab"}
          >
            Skip to next drama
          </button>
        )}
      </div>
      <label className="studio__toggle">
        <input type="checkbox" checked={slowMotion} onChange={(event) => useDirectorStore.getState().setSlowMotion(event.target.checked)} />
        <span>Slow motion on deaths and discoveries</span>
      </label>
      <EraBookmarks />
    </section>
  );
}

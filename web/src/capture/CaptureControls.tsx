import { useEffect, useState } from "react";
import { useDirectorStore } from "../director/directorStore";
import { Icon } from "../ui/Icon";
import { startRecording, stopRecording } from "./recorder";
import { takeSnapshot } from "./snapshot";

function useElapsed(startedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [startedAt]);
  return startedAt === null ? 0 : Math.max(0, (now - startedAt) / 1000);
}

export function CaptureControls() {
  const recording = useDirectorStore((state) => state.recording);
  const vertical = useDirectorStore((state) => state.overlay === "9:16");
  const elapsed = useElapsed(recording?.startedAt ?? null);
  const [busy, setBusy] = useState(false);
  const snap = (verticalCrop: boolean) => {
    setBusy(true);
    void takeSnapshot(verticalCrop).finally(() => setBusy(false));
  };
  return (
    <section className="studio__section" aria-labelledby="studio-capture">
      <h3 id="studio-capture" className="hud-overline">
        Capture
      </h3>
      <div className="studio__row">
        <button type="button" className="hud-btn" disabled={busy} onClick={() => snap(false)} title="Save the map as a PNG, overlay included">
          <Icon name="download" size={14} />
          Snapshot PNG
        </button>
        <button type="button" className="hud-btn" disabled={busy} onClick={() => snap(true)} title="A 1080 x 1920 vertical PNG centred on the camera">
          <Icon name="download" size={14} />
          Snapshot 9:16
        </button>
      </div>
      {recording ? (
        <>
          <div className="studio__row">
            <button type="button" className="hud-btn" onClick={() => stopRecording()} title="Stop and download the WebM">
              <Icon name="pause" size={14} />
              Stop ({Math.max(0, Math.ceil(recording.seconds - elapsed))} s left)
            </button>
          </div>
          <div
            className="studio-capture__progress"
            role="progressbar"
            aria-label="Recording"
            aria-valuemin={0}
            aria-valuemax={recording.seconds}
            aria-valuenow={Math.min(recording.seconds, Math.round(elapsed))}
          >
            <span style={{ width: `${Math.min(100, (elapsed / recording.seconds) * 100)}%` }} />
          </div>
        </>
      ) : (
        <div className="studio__row">
          <button type="button" className="hud-btn" onClick={() => startRecording(30)} title="Record 30 seconds of the map as WebM">
            <Icon name="live" size={14} />
            Record 30 s
          </button>
          <button type="button" className="hud-btn" onClick={() => startRecording(60)} title="Record 60 seconds of the map as WebM">
            <Icon name="live" size={14} />
            Record 60 s
          </button>
        </div>
      )}
      <label className="studio__toggle">
        <input
          type="checkbox"
          checked={vertical}
          disabled={recording !== null}
          onChange={(event) => useDirectorStore.getState().setOverlay(event.target.checked ? "9:16" : "off")}
        />
        <span>Vertical reel (9:16, records 1080 x 1920)</span>
      </label>
      <p className="hint">Files download to your computer; nothing is uploaded. The overlay and captions are drawn into the picture.</p>
    </section>
  );
}

import { useEffect, useMemo, useState } from "react";
import { fetchChronicle } from "../sim/controller";
import { useCivStore } from "../store";
import { latestChronicleLine } from "../story/chronicleText";
import { subtitleFor } from "../ui/subtitle";
import { useThrottledCiv } from "../sim/useThrottled";

const CHRONICLE_REFRESH_MS = 30_000;

export function SubtitleStrip() {
  const events = useThrottledCiv((state) => state.events);
  const hasFrame = useCivStore((state) => state.frame !== null);
  const [chronicleLine, setChronicleLine] = useState<string | null>(null);
  const subtitle = useMemo(() => subtitleFor(events, chronicleLine), [events, chronicleLine]);
  const fromEvents = subtitle?.key.startsWith("event:") ?? false;

  useEffect(() => {
    if (!hasFrame || fromEvents) return;
    let cancelled = false;
    const refresh = () => {
      fetchChronicle()
        .then((entries) => {
          if (!cancelled) setChronicleLine(latestChronicleLine(entries));
        })
        .catch(() => undefined);
    };
    refresh();
    const timer = setInterval(refresh, CHRONICLE_REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [hasFrame, fromEvents]);

  if (!subtitle) return null;
  return (
    <div className="subtitle-strip" role="status" aria-live="polite" aria-label="Story so far">
      <span key={subtitle.key} className="subtitle-strip__text">
        {subtitle.text}
      </span>
    </div>
  );
}

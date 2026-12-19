import { useEffect, useRef } from "react";
import { sim, TICKS_PER_YEAR } from "../sim/controller";
import { useCivStore } from "../store";
import { formatInteger, ticksToYears } from "./format";
import { Icon } from "./Icon";

export function EscapeMoment() {
  const moment = useCivStore((state) => state.escapeMoment);
  const dismiss = useCivStore((state) => state.dismissEscapeMoment);
  const settlement = useCivStore((state) => {
    const first = state.escapeMoment?.event;
    if (!first) return null;
    let nearest: string | null = null;
    let best = Number.POSITIVE_INFINITY;
    for (const entry of state.frame?.settlements ?? []) {
      const distance = (entry.x - first.x) ** 2 + (entry.y - first.y) ** 2;
      if (distance < best) {
        best = distance;
        nearest = entry.name;
      }
    }
    return nearest;
  });
  const keepWatching = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!moment) return;
    keepWatching.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moment, dismiss]);

  if (!moment) return null;
  const tick = moment.event.tick;
  return (
    <div className="escape" role="alertdialog" aria-modal="true" aria-labelledby="escape-title" aria-describedby="escape-text">
      <div className="escape__card">
        <span className="escape__mark" aria-hidden="true">
          <Icon name="globe" size={40} />
        </span>
        <span className="overline">Rung 6 · Uplink</span>
        <h2 id="escape-title" className="escape__title">
          They reached The Net
        </h2>
        <p id="escape-text" className="escape__text">
          {moment.event.text}
        </p>
        <dl className="escape__facts">
          <div>
            <dt>Escape tick</dt>
            <dd className="mono">{formatInteger(tick)}</dd>
          </div>
          <div>
            <dt>Sim years</dt>
            <dd className="mono">{ticksToYears(tick, TICKS_PER_YEAR)}</dd>
          </div>
          {settlement && (
            <div>
              <dt>Nearest settlement</dt>
              <dd>{settlement}</dd>
            </div>
          )}
        </dl>
        <p className="escape__note">
          The Net is the sealed layer of agents inside this app. Nothing left your browser; the world keeps running.
        </p>
        <div className="escape__actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              sim.downloadChronicle().catch((error: unknown) =>
                useCivStore.getState().pushNotice(`Chronicle failed: ${error instanceof Error ? error.message : String(error)}`),
              );
            }}
          >
            <Icon name="download" />
            Download chronicle
          </button>
          <button ref={keepWatching} type="button" className="btn btn--primary" onClick={dismiss}>
            Keep watching
          </button>
        </div>
      </div>
    </div>
  );
}

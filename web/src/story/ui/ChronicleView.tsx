import { useCallback, useEffect, useMemo, useState } from "react";
import { eventFocus } from "../../map/geo";
import { fetchChronicle, sim } from "../../sim/controller";
import type { ChronicleEntry, CivEvent } from "../../sim/types";
import { useCivStore } from "../../store";
import { chronicleRows, matchChronicleEvent } from "../chronicleText";
import { ProphecyBoardView } from "../../lore/ui/ProphecyBoard";
import { EpicsBoard } from "../../realm/ui/EpicsBoard";
import { textParts } from "../../saga/story";
import { useThrottledCiv } from "../../sim/useThrottled";

const REFRESH_MS = 15000;

type ChronicleLoad =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; entries: ChronicleEntry[] };

function waitingReason(mode: "local" | "live", connection: string, hasFrame: boolean): string | null {
  if (hasFrame) return null;
  if (mode === "live") return connection === "ended" ? "The live stream has ended, so there is no chronicle to read." : "Waiting for the shared world's first frame.";
  return "The world is still being made. The chronicle starts with its first day.";
}

function showOnMap(event: CivEvent): void {
  const state = useCivStore.getState();
  state.setStoryOpen(false);
  const focus = eventFocus(event, state.frame, state.terrain);
  state.focusOn(focus.x, focus.y, true);
  const firstCitizen = event.citizens[0];
  if (firstCitizen !== undefined && state.frame?.citizens.some((citizen) => citizen.id === firstCitizen)) sim.select(firstCitizen);
}

function ShowOnMap({ event }: { event: CivEvent | null }) {
  if (!event) return null;
  return (
    <button type="button" className="btn btn--small story-chronicle__show" onClick={() => showOnMap(event)} title="Close the story and move the camera to where this happened">
      Show on map
    </button>
  );
}

export function ChronicleView() {
  const mode = useCivStore((state) => state.mode);
  const connection = useCivStore((state) => state.connection);
  const hasFrame = useCivStore((state) => state.frame !== null);
  const events = useThrottledCiv((state) => state.events);
  const [load, setLoad] = useState<ChronicleLoad>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setLoad({ status: "loading" });
    setAttempt((value) => value + 1);
  }, []);
  const waiting = waitingReason(mode, connection, hasFrame);
  const hasProphecies = useCivStore((state) => (state.frame?.prophecies?.length ?? 0) > 0);

  useEffect(() => {
    if (waiting !== null) return;
    let cancelled = false;
    const refresh = () => {
      fetchChronicle()
        .then((entries) => {
          if (!cancelled) setLoad({ status: "ready", entries });
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          const message = error instanceof Error ? error.message : String(error);
          setLoad((previous) => (previous.status === "ready" ? previous : { status: "error", message }));
        });
    };
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [waiting, mode, attempt]);

  const rows = useMemo(() => (load.status === "ready" ? chronicleRows(load.entries) : []), [load]);
  const matches = useMemo(() => new Map(rows.map((row) => [row.key, matchChronicleEvent(row, events)])), [rows, events]);

  return (
    <section className="story-pane story-chronicle" aria-labelledby="story-chronicle-title" aria-busy={load.status === "loading" && waiting === null}>
      <header className="story-pane__head">
        <h2 id="story-chronicle-title" className="story-pane__title">
          Chronicle
        </h2>
        <span className="hint">{mode === "live" ? "From the shared world's /api/chronicle" : "Written by this world as it happens"}</span>
      </header>
      {hasProphecies && (
        <section className="lore-story-board" aria-label="Prophecies">
          <h3 className="story-pane__title">Prophecies</h3>
          <ProphecyBoardView className="lore-board--story" />
        </section>
      )}
      <EpicsBoard />
      {waiting !== null ? (
        <p className="story-chronicle__state" role="status">
          {waiting}
        </p>
      ) : load.status === "loading" ? (
        <p className="story-chronicle__state" role="status">
          Reading the chronicle…
        </p>
      ) : load.status === "error" ? (
        <div className="story-chronicle__state story-chronicle__state--error" role="alert">
          <p>The chronicle could not be read: {load.message}</p>
          <button type="button" className="btn btn--small" onClick={retry}>
            Try again
          </button>
        </div>
      ) : rows.length === 0 ? (
        <p className="story-chronicle__state">Nothing worth recording has happened yet. Founding a settlement, a new leader or a discovery starts the chronicle.</p>
      ) : (
        <ol className="story-chronicle__list">
          {rows.map((row) => (
            <li key={row.key} className="story-chronicle__entry">
              <span className="story-chronicle__when mono">
                Year {row.year} · {row.era}
              </span>
              <strong className="story-chronicle__title">{row.title}</strong>
              {row.text.length > 0 && (
                <p className="story-chronicle__text">
                  {textParts(row.text).map((part, index) =>
                    part.quoted ? (
                      <q key={index} className="saga-quote">
                        {part.text}
                      </q>
                    ) : (
                      <span key={index}>{part.text}</span>
                    ),
                  )}
                </p>
              )}
              <ShowOnMap event={matches.get(row.key) ?? null} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

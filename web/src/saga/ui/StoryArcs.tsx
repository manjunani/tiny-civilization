import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchWorldStory, sim } from "../../sim/controller";
import type { WorldStory } from "../../sim/types";
import { useCivStore } from "../../store";
import { annalRows, arcCards, eraBands, normalizeWorldStory, type JumpTarget, type StoryPlaces, type TextPart } from "../story";
import "./saga-story.css";
import { useThrottledCiv } from "../../sim/useThrottled";

const REFRESH_MS = 15000;
const NO_PLACES: StoryPlaces = { events: [], citizens: [], settlements: [], houses: [] };

type StoryLoad = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; story: WorldStory | null };

function jump(target: JumpTarget): void {
  const state = useCivStore.getState();
  state.setStoryOpen(false);
  state.focusOn(target.x, target.y, true);
  if (target.citizen !== null && state.frame?.citizens.some((citizen) => citizen.id === target.citizen)) sim.select(target.citizen);
}

function Words({ parts }: { parts: TextPart[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.quoted ? (
          <q key={index} className="saga-quote">
            {part.text}
          </q>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

function JumpButton({ target, label }: { target: JumpTarget | null; label: string }) {
  if (!target) return null;
  return (
    <button type="button" className="btn btn--small saga-arc__jump" onClick={() => jump(target)} title={`Close the story and show ${target.label} on the map`}>
      {label}
    </button>
  );
}

function usePlaces(): StoryPlaces {
  const frame = useThrottledCiv((state) => state.frame);
  const events = useThrottledCiv((state) => state.events);
  return useMemo(
    () => (frame ? { events, citizens: frame.citizens, settlements: frame.settlements, houses: frame.houses ?? [] } : { ...NO_PLACES, events }),
    [frame, events],
  );
}

export function StoryArcs() {
  const hasFrame = useCivStore((state) => state.frame !== null);
  const mode = useCivStore((state) => state.mode);
  const year = useCivStore((state) => state.frame?.year ?? 1);
  const places = usePlaces();
  const [load, setLoad] = useState<StoryLoad>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [annalsOpen, setAnnalsOpen] = useState(false);
  const retry = useCallback(() => {
    setLoad({ status: "loading" });
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!hasFrame) return;
    let cancelled = false;
    const refresh = () => {
      fetchWorldStory()
        .then((raw) => {
          if (!cancelled) setLoad({ status: "ready", story: normalizeWorldStory(raw) });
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
  }, [hasFrame, mode, attempt]);

  const story = load.status === "ready" ? load.story : null;
  const cards = useMemo(() => (story ? arcCards(story, places) : []), [story, places]);
  const annals = useMemo(() => (story ? annalRows(story) : []), [story]);
  const bands = useMemo(() => (story ? eraBands(story, year) : []), [story, year]);

  return (
    <section className="story-pane saga-story" aria-labelledby="saga-story-title" aria-busy={load.status === "loading" && hasFrame}>
      <header className="story-pane__head">
        <h2 id="saga-story-title" className="story-pane__title">
          The story so far
        </h2>
        <span className="hint">Arcs the world wrote about itself: houses rising, famines, rivalries and lives</span>
      </header>
      {!hasFrame ? (
        <p className="story-chronicle__state" role="status">
          The story starts with the world's first day.
        </p>
      ) : load.status === "loading" ? (
        <p className="story-chronicle__state" role="status">
          Reading the story…
        </p>
      ) : load.status === "error" ? (
        <div className="story-chronicle__state story-chronicle__state--error" role="alert">
          <p>The story could not be read: {load.message}</p>
          <button type="button" className="btn btn--small" onClick={retry}>
            Try again
          </button>
        </div>
      ) : story === null ? (
        <p className="story-chronicle__state">{mode === "live" ? "This server does not tell its story in arcs yet." : "This build of the world does not tell its story in arcs."}</p>
      ) : (
        <>
          {bands.length > 0 && (
            <ol className="saga-eras" aria-label="Eras">
              {bands.map((band) => (
                <li key={`${band.era}:${band.from}`} className="saga-eras__band" data-current={band.current} style={{ flexGrow: band.share }} title={band.summary || undefined}>
                  <strong>{band.era}</strong>
                  <span className="mono">{band.current ? `Year ${band.from} to now` : `Years ${band.from} to ${band.to}`}</span>
                </li>
              ))}
            </ol>
          )}
          {cards.length === 0 ? (
            <p className="story-chronicle__state">No arc has begun yet. A house rising, a famine, a feud or a remarkable life will start one.</p>
          ) : (
            <ol className="saga-arcs">
              {cards.map((card) => (
                <li key={card.id} className="saga-arc" data-open={card.open}>
                  <header className="saga-arc__head">
                    <span className="overline">
                      {card.kindLabel} · {card.open ? "unfolding" : "closed"}
                    </span>
                    <h3 className="saga-arc__title">{card.title}</h3>
                    <span className="mono saga-arc__years">{card.years}</span>
                    <JumpButton target={card.target} label="Show on map" />
                  </header>
                  {card.summary.length > 0 && <p className="saga-arc__summary">{card.summary}</p>}
                  {card.chapters.length > 0 && (
                    <ol className="saga-arc__chapters">
                      {card.chapters.map((chapter) => (
                        <li key={chapter.key} className="saga-chapter">
                          <span className="saga-chapter__year mono">Year {chapter.year}</span>
                          <p className="saga-chapter__text">
                            <Words parts={chapter.parts} />
                          </p>
                          {chapter.callback && (
                            <p className="saga-chapter__callback">
                              <span>{chapter.callback}</span>
                              <JumpButton target={chapter.target} label="Go there" />
                            </p>
                          )}
                          {!chapter.callback && <JumpButton target={chapter.target} label="Go there" />}
                        </li>
                      ))}
                    </ol>
                  )}
                </li>
              ))}
            </ol>
          )}
          {annals.length > 0 && (
            <section className="saga-annals" aria-label="Annals">
              <button type="button" className="btn btn--small" aria-expanded={annalsOpen} onClick={() => setAnnalsOpen((open) => !open)}>
                {annalsOpen ? "Hide the annals" : `Read the annals (${annals.length} ${annals.length === 1 ? "year" : "years"})`}
              </button>
              {annalsOpen && (
                <ol className="saga-annals__list">
                  {annals.map((row) => (
                    <li key={row.year} className="saga-annal">
                      <strong className="mono">{row.heading}</strong>
                      {row.lines.length === 0 ? (
                        <p className="hint">A quiet year.</p>
                      ) : (
                        <ul>
                          {row.lines.map((line, index) => (
                            <li key={index}>
                              <Words parts={line} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}

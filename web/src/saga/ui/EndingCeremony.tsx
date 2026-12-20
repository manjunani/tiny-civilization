import { useEffect, useRef, useState } from "react";
import { nearestSettlement } from "../../cards/cardData";
import { sim } from "../../sim/controller";
import type { Ending } from "../../sim/types";
import { useCivStore } from "../../store";
import { Icon } from "../../ui/Icon";
import { capsuleWords, endingFor, epitaphOf, otherEndings, useCeremonyStore, type CeremonyMoment } from "../ending";
import "./saga-story.css";
import { importWithRetry } from "../../ui/importWithRetry";

const ENDING_MARKS: Record<string, string> = {
  Uplink: "They reached The Net",
  Singularity: "The machine woke",
  Breakout: "The machine broke out",
  Exodus: "They left their world behind",
  Archive: "They sealed the archive",
  Quiet: "The world grew quiet",
};

function report(what: string, error: unknown): void {
  useCivStore.getState().pushNotice(`${what} failed: ${error instanceof Error ? error.message : String(error)}`);
}

async function epitaphCard(ending: Ending, place: string | null): Promise<void> {
  const module = await importWithRetry(() => import("../../cards/render"));
  const content = await module.buildContent({ kind: "epitaph", ending, place });
  const blob = await module.renderCard(content, "4:5");
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `tiny-civ-epitaph-${ending.kind.toLowerCase()}-y${Math.max(1, ending.year)}.png`;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fallbackEnding(moment: CeremonyMoment, year: number): Ending {
  return {
    kind: "Quiet",
    title: "Ending",
    year,
    tick: moment.event.tick,
    ceremony: moment.event.text,
    epitaph: epitaphOf(moment.event) ?? "",
  };
}

export function EndingCeremony({ moment }: { moment: CeremonyMoment }) {
  const dismiss = useCeremonyStore((state) => state.dismiss);
  const endings = useCivStore((state) => state.frame?.endings ?? []);
  const capsuleSite = useCivStore((state) => state.frame?.capsule ?? null);
  const local = useCivStore((state) => state.mode === "local");
  const year = useCivStore((state) => state.frame?.year ?? 1);
  const place = useCivStore((state) => {
    const settlements = state.frame?.settlements ?? [];
    return nearestSettlement(settlements, moment.event.x, moment.event.y)?.name ?? null;
  });
  const keepRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    keepRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        dismiss();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [moment.key, dismiss]);

  const run = (what: string, action: () => Promise<void>) => {
    setBusy(what);
    action()
      .catch((error: unknown) => report(what, error))
      .finally(() => setBusy(null));
  };

  if (moment.kind === "capsule") {
    const words = capsuleWords(moment.event, capsuleSite);
    return (
      <div className="escape saga-ceremony saga-ceremony--capsule" role="alertdialog" aria-modal="true" aria-labelledby="saga-ceremony-title" aria-describedby="saga-ceremony-text">
        <div className="escape__card saga-ceremony__card">
          <span className="escape__mark" aria-hidden="true">
            <Icon name="star" size={36} />
          </span>
          <span className="overline">A time capsule</span>
          <h2 id="saga-ceremony-title" className="escape__title">
            A jar from another world
          </h2>
          <p id="saga-ceremony-text" className="escape__text">
            {moment.event.text}
          </p>
          {words.epitaph && (
            <blockquote className="saga-ceremony__epitaph">
              <q>{words.epitaph}</q>
            </blockquote>
          )}
          {(words.places.length > 0 || words.fromYear !== null) && (
            <p className="hint">
              {words.places.length > 0 ? `Places named inside: ${words.places.join(", ")}.` : ""}
              {words.fromYear !== null ? ` That world ended in its Year ${words.fromYear}.` : ""}
            </p>
          )}
          <div className="escape__actions">
            <button ref={keepRef} type="button" className="btn btn--primary" onClick={dismiss}>
              Keep watching
            </button>
          </div>
        </div>
      </div>
    );
  }

  const ending = endingFor(moment.event, endings) ?? fallbackEnding(moment, year);
  const earlier = otherEndings(ending, endings);
  return (
    <div className="escape saga-ceremony" role="alertdialog" aria-modal="true" aria-labelledby="saga-ceremony-title" aria-describedby="saga-ceremony-epitaph">
      <div className="escape__card saga-ceremony__card">
        <span className="escape__mark" aria-hidden="true">
          <Icon name="flag" size={36} />
        </span>
        <span className="overline">
          {ending.kind} · Year {Math.max(1, ending.year)}
          {place ? ` · ${place}` : ""}
        </span>
        <h2 id="saga-ceremony-title" className="escape__title">
          {ENDING_MARKS[ending.kind] ?? ending.title}
        </h2>
        {ending.ceremony.length > 0 && <p className="escape__text saga-ceremony__text">{ending.ceremony}</p>}
        <figure className="saga-ceremony__epitaph" id="saga-ceremony-epitaph">
          <figcaption className="overline">Their epitaph</figcaption>
          {ending.epitaph.length > 0 ? <q>{ending.epitaph}</q> : <p className="hint">They left no epitaph.</p>}
        </figure>
        {earlier.length > 0 && (
          <div className="saga-ceremony__earlier">
            <span className="overline">Earlier endings in this world</span>
            <ul>
              {earlier.map((entry) => (
                <li key={`${entry.kind}:${entry.tick}`}>
                  <strong>{entry.title || entry.kind}</strong> <span className="mono">Year {entry.year}</span>
                  {entry.epitaph && <span className="hint"> · {entry.epitaph}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="escape__note">
          The world keeps running after its ending. Nothing is stored: the card, the capsule and the chronicle are downloads you keep.
        </p>
        <div className="escape__actions saga-ceremony__actions">
          <button type="button" className="btn" disabled={busy !== null} onClick={() => run("Epitaph card", () => epitaphCard(ending, place))}>
            <Icon name="download" />
            Epitaph card
          </button>
          {local && (
            <button type="button" className="btn" disabled={busy !== null} onClick={() => run("Time capsule", () => sim.downloadCapsule())} title="A small file a later world can open and dig up">
              <Icon name="download" />
              Download time capsule
            </button>
          )}
          <button type="button" className="btn" disabled={busy !== null} onClick={() => run("Chronicle", () => sim.downloadChronicle())}>
            <Icon name="download" />
            Download chronicle
          </button>
          <button ref={keepRef} type="button" className="btn btn--primary" onClick={dismiss}>
            Keep watching
          </button>
        </div>
      </div>
    </div>
  );
}

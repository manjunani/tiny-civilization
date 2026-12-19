import { useEffect, useState } from "react";
import { useCivStore } from "../../store";
import { formatInteger } from "../../ui/format";
import { MILESTONES, milestoneFor } from "../milestones";
import { speciesLabel, useOrigin, useSpeciesIndex } from "./hooks";

const FLASH_MS = 2600;

function useFlashKey(): string | null {
  const flash = useOrigin((origin) => origin.milestoneFlash);
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    if (!flash) return;
    setActive(flash.key);
    const timer = setTimeout(() => setActive(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);
  return active;
}

export function MilestonesRail() {
  const milestones = useOrigin((origin) => origin.milestones);
  const lastEvent = useOrigin((origin) => origin.events[origin.events.length - 1] ?? null);
  const index = useSpeciesIndex();
  const flashing = useFlashKey();
  const reached = MILESTONES.filter((entry) => milestoneFor(milestones, entry.key) !== null).length;

  return (
    <section className="ladder glass origin-rail" aria-labelledby="milestones-title">
      <header className="ladder__head">
        <h2 id="milestones-title" className="hud-overline">
          Milestones
        </h2>
        <span className="ladder__count mono">
          {reached}/{MILESTONES.length}
        </span>
      </header>
      <ol className="origin-rail__list">
        {MILESTONES.map((entry) => {
          const hit = milestoneFor(milestones, entry.key);
          const who = hit ? speciesLabel(index, hit.species, hit.speciesName) : null;
          const classes = ["milestone", hit ? "milestone--lit" : "milestone--dark"];
          if (flashing === entry.key) classes.push("milestone--flash");
          return (
            <li key={entry.key} className={classes.join(" ")}>
              {hit ? (
                <button
                  type="button"
                  className="milestone__button"
                  onClick={() => {
                    if (hit.species !== null) useCivStore.getState().focusSpecies(hit.species);
                  }}
                  title={`${entry.name}: ${entry.test}. First seen in ${who} at tick ${formatInteger(hit.tick)}. Click to see the species.`}
                >
                  <span className="milestone__dot" aria-hidden="true" />
                  <span className="milestone__body">
                    <span className="milestone__name">{entry.name}</span>
                    <span className="milestone__who">
                      {who} · <span className="mono">t{formatInteger(hit.tick)}</span>
                    </span>
                  </span>
                </button>
              ) : (
                <div className="milestone__button" title={`${entry.name}: ${entry.test}`}>
                  <span className="milestone__dot" aria-hidden="true" />
                  <span className="milestone__body">
                    <span className="milestone__name">{entry.name}</span>
                    <span className="milestone__test">{entry.test}</span>
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="origin-rail__note">
        {lastEvent ? (
          <>
            <span className="mono">t{formatInteger(lastEvent.tick)}</span> {lastEvent.text}
          </>
        ) : (
          "Detected from what they do, never scripted."
        )}
      </p>
    </section>
  );
}

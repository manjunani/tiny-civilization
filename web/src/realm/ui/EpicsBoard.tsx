import { useMemo } from "react";
import type { CivEvent, Settlement } from "../../sim/types";
import { useCivStore } from "../../store";
import { capitalize, CRAFT_WORDS } from "../queries";
import "../realm.css";
import { useThrottledCiv } from "../../sim/useThrottled";

const NO_SETTLEMENTS: Settlement[] = [];
const SHOWN = 8;
const LORE_KINDS: ReadonlySet<string> = new Set(["EpicSung", "CraftLost", "CraftInvented"]);

export interface EpicRow {
  settlement: string;
  epics: string[];
  lost: string[];
}

export function epicRows(settlements: readonly Settlement[]): EpicRow[] {
  const rows: EpicRow[] = [];
  for (const settlement of settlements) {
    const epics: string[] = [];
    const lost: string[] = [];
    for (const craft of settlement.crafts ?? []) {
      for (const epic of craft.epics) if (!epics.includes(epic)) epics.push(epic);
      if (craft.holders.length === 0) lost.push(capitalize(CRAFT_WORDS[craft.craft]));
    }
    if (epics.length > 0 || lost.length > 0) rows.push({ settlement: settlement.name, epics, lost });
  }
  return rows;
}

export function craftMoments(events: readonly CivEvent[], limit = SHOWN): CivEvent[] {
  const result: CivEvent[] = [];
  for (let index = events.length - 1; index >= 0 && result.length < limit; index -= 1) {
    const event = events[index] as CivEvent;
    if (LORE_KINDS.has(event.kind)) result.push(event);
  }
  return result;
}

export function EpicsBoard() {
  const settlements = useCivStore((state) => state.frame?.settlements ?? NO_SETTLEMENTS);
  const events = useThrottledCiv((state) => state.events);
  const rows = useMemo(() => epicRows(settlements), [settlements]);
  const moments = useMemo(() => craftMoments(events), [events]);
  if (rows.length === 0 && moments.length === 0) return null;
  return (
    <section className="lore-story-board" aria-label="Epics and crafts">
      <h3 className="story-pane__title">Epics and crafts</h3>
      {rows.map((row) => (
        <p key={row.settlement} className="hint">
          <strong>{row.settlement}</strong>
          {row.epics.length > 0 ? ` sings the epics of ${row.epics.join(", ")}.` : "."}
          {row.lost.length > 0 ? ` Lost: ${row.lost.join(", ")}.` : ""}
        </p>
      ))}
      {moments.length > 0 && (
        <ul className="lore-list">
          {moments.map((event) => (
            <li key={event.id} className={`lore-item ${event.kind === "CraftLost" ? "realm-craft--lost" : ""}`}>
              <div className="lore-item__head">
                <span className="lore-item__name">{event.title?.trim() || event.kind}</span>
              </div>
              <p className="lore-item__text">{event.text}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

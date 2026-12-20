import { useMemo, useState } from "react";
import { sim, TICKS_PER_YEAR } from "../../sim/controller";
import type { CitizenDetail, CitizenSummary, Council, Institution, Settlement, Writing } from "../../sim/types";
import { useCivStore } from "../../store";
import { isAgentControlled } from "../../ui/format";
import { passportFromWorld, type PassportFormat, type PassportModel } from "../passport";
import { sensesFor } from "../senses";
import {
  agentSociety,
  agentTitles,
  dreamMemories,
  nameLookup,
  passportMemoryLives,
  strangerClaim,
  writingMemories,
  writingsBy,
  type Person,
} from "../society";
import "../../lore/lore.css";
import "./saga-inspector.css";
import { importWithRetry } from "../../ui/importWithRetry";
import { useThrottledCiv } from "../../sim/useThrottled";

const NO_CITIZENS: CitizenSummary[] = [];
const NO_SETTLEMENTS: Settlement[] = [];
const NO_WRITINGS: Writing[] = [];
const NO_COUNCILS: Council[] = [];
const NO_INSTITUTIONS: Institution[] = [];
const NO_CELLS: string[] = [];

function PersonLink({ person }: { person: Person }) {
  return (
    <button type="button" className="link" onClick={() => sim.select(person.id)}>
      {person.name}
    </button>
  );
}

function People({ people }: { people: readonly Person[] }) {
  return (
    <>
      {people.map((person, index) => (
        <span key={person.id}>
          {index > 0 ? ", " : ""}
          <PersonLink person={person} />
        </span>
      ))}
    </>
  );
}

export function PassportCardButtons({ model }: { model: PassportModel }) {
  const [busy, setBusy] = useState<PassportFormat | null>(null);
  const make = async (format: PassportFormat) => {
    setBusy(format);
    try {
      const module = await importWithRetry(() => import("../passportCard"));
      await module.downloadPassportCard(model, format);
    } catch (error) {
      useCivStore.getState().pushNotice(`The passport card could not be made: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(null);
    }
  };
  return (
    <span className="saga-card-buttons">
      {(["4:5", "9:16"] as const).map((format) => (
        <button key={format} type="button" className="hud-btn hud-btn--small" disabled={busy !== null} onClick={() => void make(format)} title={`Passport card, ${format === "4:5" ? "1080 by 1350" : "1080 by 1920"}`}>
          {busy === format ? "Drawing…" : `Passport card ${format}`}
        </button>
      ))}
    </span>
  );
}

function WritingItem({ writing, nameOf, placeOf }: { writing: Writing; nameOf: (id: number) => string; placeOf: (id: number | null) => string | null }) {
  const place = placeOf(writing.place);
  const heading =
    writing.kind === "Diary"
      ? `Diary, Year ${writing.year}`
      : `Letter${writing.to !== null ? ` to ${nameOf(writing.to)}` : ""}, Year ${writing.year}`;
  const status = writing.kind === "Letter" ? (writing.delivered ? "delivered" : "on the road") : writing.read_at.length > 0 ? `read aloud in ${writing.read_at.length}` : "found";
  return (
    <li className="lore-item">
      <div className="lore-item__head">
        <span className="lore-item__name">{heading}</span>
        <span className={`lore-item__meta ${writing.kind === "Letter" && !writing.delivered ? "saga-road" : ""}`}>{status}</span>
      </div>
      {writing.text.length > 0 && <blockquote className="saga-quote">{writing.text}</blockquote>}
      {place && <p className="hint">{writing.kind === "Letter" ? `Sent from ${place}` : `Written in ${place}`}</p>}
    </li>
  );
}

function yearsOf(memoryTick: number): string {
  return `Year ${Math.floor(memoryTick / TICKS_PER_YEAR) + 1}`;
}

export function CitizenSaga({ detail }: { detail: CitizenDetail }) {
  const events = useThrottledCiv((state) => state.events);
  const citizens = useThrottledCiv((state) => state.frame?.citizens ?? NO_CITIZENS);
  const settlements = useCivStore((state) => state.frame?.settlements ?? NO_SETTLEMENTS);
  const writings = useCivStore((state) => state.frame?.writings ?? NO_WRITINGS);
  const councils = useCivStore((state) => state.frame?.councils ?? NO_COUNCILS);
  const institutions = useCivStore((state) => state.frame?.institutions ?? NO_INSTITUTIONS);
  const weather = useCivStore((state) => state.frame?.weather ?? "Clear");
  const weatherCells = useCivStore((state) => state.frame?.weather_cells ?? NO_CELLS);
  const terrain = useCivStore((state) => state.terrain);
  const names = useCivStore((state) => state.citizenNames);
  const agent = isAgentControlled(detail) || citizens.some((citizen) => citizen.id === detail.id && citizen.agent);
  const summary = citizens.find((citizen) => citizen.id === detail.id) ?? null;
  const nameOf = useMemo(() => nameLookup(names, citizens), [names, citizens]);
  const placeOf = (id: number | null) => (id === null ? null : (settlements.find((entry) => entry.id === id)?.name ?? null));

  const claim = useMemo(() => strangerClaim(detail.id, events), [detail.id, events]);
  const memoryLives = passportMemoryLives(detail.memories);
  const titles = useMemo(() => agentTitles(detail.id, { events, institutions, councils, settlements }), [detail.id, events, institutions, councils, settlements]);
  const society = useMemo(() => {
    const agents = new Set(citizens.filter((citizen) => citizen.agent).map((citizen) => citizen.id));
    return agentSociety(detail, { events, councils, settlements, agents, nameOf });
  }, [detail, events, councils, settlements, citizens, nameOf]);
  const ownWritings = useMemo(() => writingsBy(detail.id, writings), [detail.id, writings]);
  const writingNotes = useMemo(() => writingMemories(detail.memories), [detail.memories]);
  const dreams = useMemo(() => dreamMemories(detail.memories), [detail.memories]);
  const senses = useMemo(() => {
    if (!agent || !summary || !detail.alive) return [];
    return sensesFor({
      me: { id: detail.id, x: summary.x, y: summary.y, settlement: summary.settlement },
      citizens,
      settlements,
      terrain,
      weather,
      weatherCells,
    });
  }, [agent, summary, detail.alive, detail.id, citizens, settlements, terrain, weather, weatherCells]);

  const pastLives = Math.max(claim?.lives ?? 0, memoryLives ?? 0);
  const hasPassport = pastLives > 0 || claim !== null;
  const passport = useMemo(
    () =>
      passportFromWorld({
        name: detail.name,
        claim,
        memoryLives,
        titles,
        current: detail.alive
          ? {
              years: Math.max(0, Math.floor(detail.age)),
              occupation: detail.occupation,
              place: placeOf(detail.settlement),
              friends: detail.relationships
                .filter((relation) => relation.affinity > 0)
                .sort((a, b) => b.affinity - a.affinity)
                .slice(0, 3)
                .map((relation) => relation.name),
            }
          : null,
      }),
    [detail, claim, memoryLives, titles],
  );

  if (!agent && !hasPassport && ownWritings.length === 0 && writingNotes.length === 0 && dreams.length === 0) return null;
  const hasSociety =
    society.partner !== null ||
    society.council !== null ||
    society.teacher !== null ||
    society.students.length > 0 ||
    society.heir !== null ||
    society.inheritedFrom.length > 0 ||
    society.strangers.length > 0 ||
    society.talks > 0;

  return (
    <section className="saga-inspector" aria-label="Agent life">
      {(agent || hasPassport) && (
        <>
          <h3 className="drawer__section">Passport</h3>
          {hasPassport ? (
            <p className="hint">
              Remembers {pastLives} other {pastLives === 1 ? "life" : "lives"} in other worlds
              {claim?.occupation ? `, once as a ${claim.occupation}` : ""}.
            </p>
          ) : (
            <p className="hint">No earlier lives on record: this may be their first world, or they came without a passport.</p>
          )}
          {titles.length > 0 || claim?.title ? (
            <ul className="saga-titles" aria-label="Titles">
              {[...(claim?.title ? [claim.title] : []), ...titles].map((title) => (
                <li key={title} className="hud-badge">
                  {title}
                </li>
              ))}
            </ul>
          ) : null}
          {agent && <PassportCardButtons model={passport} />}
        </>
      )}
      {agent && hasSociety && (
        <>
          <h3 className="drawer__section">Among strangers</h3>
          <dl className="facts">
            {society.partner && (
              <div className="fact">
                <dt>Household</dt>
                <dd>
                  Shares a hearth with <PersonLink person={society.partner} />
                </dd>
              </div>
            )}
            {society.council && (
              <div className="fact">
                <dt>Council</dt>
                <dd>
                  Sits on the council of {society.council.place} with <People people={society.council.members.filter((member) => member.id !== detail.id)} />
                </dd>
              </div>
            )}
            {society.teacher && (
              <div className="fact">
                <dt>Teacher</dt>
                <dd>
                  <PersonLink person={society.teacher} />
                </dd>
              </div>
            )}
            {society.students.length > 0 && (
              <div className="fact">
                <dt>Students</dt>
                <dd>
                  <People people={society.students} />
                </dd>
              </div>
            )}
            {society.heir && (
              <div className="fact">
                <dt>Heir</dt>
                <dd>
                  <PersonLink person={society.heir} />
                </dd>
              </div>
            )}
            {society.inheritedFrom.length > 0 && (
              <div className="fact">
                <dt>Inherited from</dt>
                <dd>
                  <People people={society.inheritedFrom} />
                </dd>
              </div>
            )}
            {society.strangers.length > 0 && (
              <div className="fact">
                <dt>Other strangers</dt>
                <dd>
                  {society.strangers.map((stranger, index) => (
                    <span key={stranger.id}>
                      {index > 0 ? ", " : ""}
                      <PersonLink person={stranger} /> <span className="mono">{stranger.affinity > 0 ? `+${stranger.affinity}` : stranger.affinity}</span>
                    </span>
                  ))}
                </dd>
              </div>
            )}
            {society.talks > 0 && (
              <div className="fact">
                <dt>Talks</dt>
                <dd>
                  {society.talks} {society.talks === 1 ? "conversation" : "conversations"} with other strangers on record
                </dd>
              </div>
            )}
          </dl>
        </>
      )}
      {(ownWritings.length > 0 || writingNotes.length > 0) && (
        <>
          <h3 className="drawer__section">Diaries and letters</h3>
          {ownWritings.length > 0 && (
            <ul className="lore-list">
              {ownWritings.map((writing) => (
                <WritingItem key={writing.id} writing={writing} nameOf={nameOf} placeOf={placeOf} />
              ))}
            </ul>
          )}
          {writingNotes.length > 0 && (
            <ol className="memories">
              {writingNotes.slice(0, 6).map((memory, index) => (
                <li key={`${memory.tick}-${index}`}>
                  <span className="memories__kind">{memory.kind}</span>
                  <span className="memories__text">{memory.text}</span>
                  <span className="memories__tick mono">{yearsOf(memory.tick)}</span>
                </li>
              ))}
            </ol>
          )}
          {ownWritings.length === 0 && <p className="hint">Diaries are shown once found, after the writer is gone; letters while they travel.</p>}
        </>
      )}
      {dreams.length > 0 && (
        <>
          <h3 className="drawer__section">Dreams</h3>
          <p className="hint">
            Dreamed {dreams.length} {dreams.length === 1 ? "night" : "nights"}, last in {yearsOf((dreams[0] as { tick: number }).tick)}. What a dream says reaches only the agent who dreams it.
          </p>
        </>
      )}
      {senses.length > 0 && (
        <>
          <h3 className="drawer__section">What they sense</h3>
          <ul className="saga-senses" aria-label="What the watcher can tell they sense">
            {senses.map((line) => {
              const split = line.indexOf(": ");
              return (
                <li key={line}>
                  <span className="saga-senses__kind">{split > 0 ? line.slice(0, split) : "Sense"}</span>
                  <span>{split > 0 ? line.slice(split + 2) : line}</span>
                </li>
              );
            })}
          </ul>
          <p className="hint">Read from the world around them as you can see it; the agent's own senses also carry overheard words.</p>
        </>
      )}
    </section>
  );
}

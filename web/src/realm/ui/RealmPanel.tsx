import { useMemo } from "react";
import type { CradleView, League, Outbreak, Religion, Tie } from "../../sim/types";
import { useCivStore } from "../../store";
import { activeHazards, FAITH_WORDS, hazardLine, worldTies } from "../queries";
import { TieItem } from "./SettlementRealm";
import "../realm.css";

const NO_TIES: Tie[] = [];
const NO_LEAGUES: League[] = [];
const NO_RELIGIONS: Religion[] = [];
const NO_OUTBREAKS: Outbreak[] = [];

export function hasRealmNews(frame: { ties?: readonly Tie[]; leagues?: readonly League[]; religions?: readonly Religion[]; outbreaks?: readonly Outbreak[]; cradle?: CradleView | null } | null): boolean {
  if (!frame) return false;
  return (frame.ties?.length ?? 0) > 0 || (frame.leagues?.length ?? 0) > 0 || (frame.religions?.length ?? 0) > 0 || (frame.outbreaks?.length ?? 0) > 0 || Boolean(frame.cradle);
}

function SettlementName({ id }: { id: number }) {
  const name = useCivStore((state) => state.frame?.settlements.find((entry) => entry.id === id)?.name ?? `#${id}`);
  return <>{name}</>;
}

export function RealmPanel() {
  const ties = useCivStore((state) => state.frame?.ties ?? NO_TIES);
  const leagues = useCivStore((state) => state.frame?.leagues ?? NO_LEAGUES);
  const religions = useCivStore((state) => state.frame?.religions ?? NO_RELIGIONS);
  const outbreaks = useCivStore((state) => state.frame?.outbreaks ?? NO_OUTBREAKS);
  const hazards = useCivStore((state) => state.frame?.hazards);
  const cradle = useCivStore((state) => state.frame?.cradle ?? null);
  const shown = useMemo(() => worldTies(ties, 10), [ties]);
  const live = outbreaks.filter((outbreak) => outbreak.ended_year === null);
  const dangers = activeHazards(hazards);
  const wars = ties.filter((tie) => tie.standing === "War").length;
  return (
    <div className="hud-popover realm-panel glass" role="dialog" aria-label="Realm: faiths, diplomacy and dangers">
      <header className="hud-popover__head">
        <h3 className="hud-overline">Realm</h3>
        <span className="hint">
          {wars > 0 ? `${wars} ${wars === 1 ? "war" : "wars"} · ` : ""}
          {religions.length} {religions.length === 1 ? "faith" : "faiths"} · {leagues.length} {leagues.length === 1 ? "league" : "leagues"}
        </span>
      </header>
      <div className="realm-panel__body">
        {leagues.length > 0 && (
          <section>
            <h4 className="drawer__section">Leagues</h4>
            <ul className="lore-list">
              {leagues.map((league) => (
                <li key={league.id} className="lore-item">
                  <div className="lore-item__head">
                    <span className="lore-item__name">{league.name}</span>
                    <span className="lore-item__meta">since Year {league.founded_year}</span>
                  </div>
                  <p className="lore-item__text">
                    {league.members.map((id, index) => (
                      <span key={id}>
                        <SettlementName id={id} />
                        {index < league.members.length - 1 ? ", " : ""}
                      </span>
                    ))}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h4 className="drawer__section">Between towns</h4>
          {shown.length === 0 ? (
            <p className="empty">No town has dealings with another yet.</p>
          ) : (
            <ul className="lore-list">
              {shown.map((tie) => (
                <TieItem key={`${tie.a}-${tie.b}`} tie={tie} self={tie.a} />
              ))}
            </ul>
          )}
        </section>
        {religions.length > 0 && (
          <section>
            <h4 className="drawer__section">Faiths</h4>
            <ul className="lore-list">
              {religions.map((religion) => (
                <li key={religion.id} className="lore-item realm-faith" data-kind={religion.kind}>
                  <div className="lore-item__head">
                    <button type="button" className="link lore-item__name" onClick={() => useCivStore.getState().focusOn(religion.x, religion.y, true)}>
                      {religion.name}
                    </button>
                    <span className="lore-item__meta">
                      {religion.temples} {religion.temples === 1 ? "temple" : "temples"}
                    </span>
                  </div>
                  <p className="lore-item__text">
                    {FAITH_WORDS[religion.kind]} of {religion.deity}, followed in {religion.followers.length} {religion.followers.length === 1 ? "town" : "towns"}.
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}
        {(live.length > 0 || dangers.length > 0) && (
          <section>
            <h4 className="drawer__section">Dangers</h4>
            {live.map((outbreak) => (
              <p key={outbreak.id} className="hint">
                {outbreak.name} in {outbreak.place}: {outbreak.sick} sick, {outbreak.deaths} dead{outbreak.quarantine ? ", paths closed" : ""}.
              </p>
            ))}
            {dangers.map((hazard) => (
              <p key={`${hazard.kind}-${hazard.x}-${hazard.y}-${hazard.year}`} className="hint">
                {hazardLine(hazard, null)}.
              </p>
            ))}
          </section>
        )}
        {cradle && (
          <section>
            <h4 className="drawer__section">The far people</h4>
            <p className="hint">
              Beside {cradle.label}, {cradle.people} people of another cradle, awake since Year {cradle.year}.{" "}
              {cradle.contact_year !== null ? `First met in Year ${cradle.contact_year}.` : "No one has met them yet."}
              {cradle.dialect.length > 0 ? ` In their tongue ${cradle.dialect.join(", ")}.` : ""}
            </p>
            <button type="button" className="hud-btn hud-btn--small" onClick={() => useCivStore.getState().focusOn(cradle.x, cradle.y, true)}>
              Go there
            </button>
          </section>
        )}
      </div>
    </div>
  );
}

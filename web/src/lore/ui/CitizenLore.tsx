import { useMemo } from "react";
import { sim } from "../../sim/controller";
import type { CitizenDetail, CitizenSummary, House, Rivalry } from "../../sim/types";
import { useCivStore } from "../../store";
import { houseCrest } from "../crest";
import { citizenBonds } from "../normalize";
import { houseById, houseRivalries, houseView } from "../queries";
import { otherSide, rivalsOf } from "../rivalryLines";
import "../lore.css";
import { useThrottledCiv } from "../../sim/useThrottled";

const NO_HOUSES: House[] = [];
const NO_RIVALRIES: Rivalry[] = [];
const NO_CITIZENS: CitizenSummary[] = [];

function Person({ id }: { id: number }) {
  const name = useCivStore((state) => state.citizenNames[id] ?? null);
  const alive = useCivStore((state) => state.frame?.citizens.some((citizen) => citizen.id === id) ?? false);
  const label = name ?? `#${id}`;
  if (!alive) return <span className="lore-item__meta">{label} (gone)</span>;
  return (
    <button type="button" className="link" onClick={() => sim.select(id)}>
      {label}
    </button>
  );
}

export function CrestBadge({ houseId }: { houseId: number }) {
  const crest = houseCrest(houseId);
  return (
    <span className="lore-crest" style={{ color: crest.css }} aria-hidden="true">
      {crest.glyph}
    </span>
  );
}

export function HouseTab({ detail }: { detail: CitizenDetail }) {
  const bonds = citizenBonds(detail);
  const summaryHouse = useCivStore((state) => state.frame?.citizens.find((citizen) => citizen.id === detail.id)?.house ?? null);
  const houses = useCivStore((state) => state.frame?.houses ?? NO_HOUSES);
  const citizens = useThrottledCiv((state) => state.frame?.citizens ?? NO_CITIZENS);
  const rivalries = useCivStore((state) => state.frame?.rivalries ?? NO_RIVALRIES);
  const settlements = useThrottledCiv((state) => state.frame?.settlements);
  const houseId = bonds.house ?? summaryHouse;
  const house = houseById(houses, houseId);
  const view = useMemo(() => (house ? houseView(house, citizens, houses) : null), [house, citizens, houses]);
  const feuds = useMemo(() => (house ? houseRivalries(house, citizens, rivalries) : []), [house, citizens, rivalries]);

  if (houseId === null) return <p className="empty">Not of a named house. Houses rise when a family grows and stays together.</p>;
  if (!house || !view) {
    return (
      <p className="empty">
        {houseId !== null && <CrestBadge houseId={houseId} />}
        {bonds.houseName ?? `House #${houseId}`}. This house is too small to be told about now.
      </p>
    );
  }
  const seat = settlements?.find((entry) => entry.id === house.settlement)?.name ?? null;
  return (
    <>
      <h3 className="drawer__section">
        <CrestBadge houseId={house.id} />
        {house.name}
      </h3>
      <p className="hint">
        Founded in Year {house.founded_year}
        {seat ? ` in ${seat}` : ""}
        {house.founder !== null ? (
          <>
            {" "}
            by <Person id={house.founder} />
          </>
        ) : null}
        . {house.members} living {house.members === 1 ? "member" : "members"}.
      </p>
      <dl className="facts">
        <div className="fact">
          <dt>Head</dt>
          <dd>{house.head !== null ? <Person id={house.head} /> : <em>none</em>}</dd>
        </div>
        <div className="fact">
          <dt>Heirs</dt>
          <dd>
            {view.heirs.length === 0 ? (
              <em>none yet</em>
            ) : (
              <span className="lore-people">
                {view.heirs.map((heir) => (
                  <Person key={heir.id} id={heir.id} />
                ))}
              </span>
            )}
          </dd>
        </div>
        <div className="fact">
          <dt>Feud</dt>
          <dd>
            {view.feuds.length === 0 && feuds.length === 0 ? (
              <em>at peace</em>
            ) : (
              <span className="lore-people">
                {view.feuds.map((other) => (
                  <span key={other.id}>
                    <CrestBadge houseId={other.id} />
                    {other.name}
                  </span>
                ))}
                {feuds.length > 0 && <span className="lore-item__meta">{feuds.length === 1 ? "one sworn rivalry" : `${feuds.length} sworn rivalries`}</span>}
              </span>
            )}
          </dd>
        </div>
      </dl>
      <h3 className="drawer__section">Members</h3>
      {view.members.length === 0 ? (
        <p className="empty">No member is in sight right now.</p>
      ) : (
        <ul className="lore-list">
          {view.members.map((member) => (
            <li key={member.id} className="lore-rival">
              <Person id={member.id} />
              <span className="lore-item__meta">
                {member.age}, {member.occupation.toLowerCase()}
                {member.id === house.head ? " · head" : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function RivalsSection({ detail }: { detail: CitizenDetail }) {
  const bonds = citizenBonds(detail);
  const rivalries = useCivStore((state) => state.frame?.rivalries ?? NO_RIVALRIES);
  const mine = useMemo(() => rivalsOf(rivalries, detail.id), [rivalries, detail.id]);
  const known = new Set(mine.map((rivalry) => otherSide(rivalry, detail.id)));
  const extra = bonds.rivals.filter((id) => !known.has(id));
  if (mine.length === 0 && extra.length === 0) return null;
  return (
    <>
      <h3 className="drawer__section">Rivals</h3>
      <ul className="lore-list">
        {mine.map((rivalry) => (
          <li key={`${rivalry.a}-${rivalry.b}`} className="lore-item">
            <div className="lore-rival">
              <Person id={otherSide(rivalry, detail.id)} />
              <span className="lore-item__meta">sworn since Year {rivalry.since_year}</span>
            </div>
            {rivalry.cause && <p className="lore-item__text">Over {rivalry.cause.replace(/^over\s+/i, "")}.</p>}
          </li>
        ))}
        {extra.map((id) => (
          <li key={id} className="lore-item">
            <div className="lore-rival">
              <Person id={id} />
              <span className="lore-item__meta">sworn rival</span>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export function CraftLine({ detail }: { detail: CitizenDetail }) {
  const bonds = citizenBonds(detail);
  if (bonds.master === null && bonds.apprentices.length === 0) return null;
  return (
    <>
      {bonds.master !== null && (
        <div className="fact">
          <dt>Master</dt>
          <dd>
            <Person id={bonds.master} />
          </dd>
        </div>
      )}
      {bonds.apprentices.length > 0 && (
        <div className="fact">
          <dt>Apprentices</dt>
          <dd>
            <span className="lore-people">
              {bonds.apprentices.map((id) => (
                <Person key={id} id={id} />
              ))}
            </span>
          </dd>
        </div>
      )}
    </>
  );
}

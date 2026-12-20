import { useMemo } from "react";
import { sim } from "../../sim/controller";
import type { Hazard, League, Outbreak, Religion, Settlement, Tie } from "../../sim/types";
import { useCivStore } from "../../store";
import {
  activeOutbreak,
  barredCrafts,
  CRAFT_WORDS,
  craftLines,
  DEFENCE_WORDS,
  faithLine,
  hazardLine,
  hazardsNear,
  leagueById,
  moneyLine,
  priceLine,
  religionById,
  religionOrigin,
  sicknessLine,
  standingTone,
  standingWords,
  tiesOf,
  wealthLine,
} from "../queries";
import "../realm.css";

const NO_RELIGIONS: Religion[] = [];
const NO_TIES: Tie[] = [];
const NO_LEAGUES: League[] = [];
const NO_OUTBREAKS: Outbreak[] = [];
const NO_HAZARDS: Hazard[] = [];
const TIES_SHOWN = 6;

function SettlementLink({ id }: { id: number }) {
  const other = useCivStore((state) => state.frame?.settlements.find((entry) => entry.id === id));
  if (!other) return <span className="lore-item__meta">#{id} (gone)</span>;
  return (
    <button
      type="button"
      className="link"
      onClick={() => {
        useCivStore.getState().selectSettlement(other.id);
        useCivStore.getState().focusOn(other.x, other.y, true);
      }}
    >
      {other.name}
    </button>
  );
}

function TieBars({ tie }: { tie: Tie }) {
  const bars: [string, number, string][] = [
    ["Kin", tie.kinship, "kin"],
    ["Trade", tie.trade, "trade"],
    ["Grievance", tie.grievance, "grievance"],
  ];
  const scale = Math.max(10, tie.kinship, tie.trade, tie.grievance);
  return (
    <span className="realm-bars" aria-hidden="true">
      {bars.map(([label, value, kind]) => (
        <span key={label} className={`realm-bar realm-bar--${kind}`} title={`${label} ${value}`} style={{ width: `${Math.max(4, (value / scale) * 100)}%` }} />
      ))}
    </span>
  );
}

export function TieItem({ tie, self }: { tie: Tie; self: number }) {
  const other = tie.a === self ? tie.b : tie.a;
  const otherName = useCivStore((state) => state.frame?.settlements.find((entry) => entry.id === other)?.name ?? `#${other}`);
  const tone = standingTone(tie.standing);
  return (
    <li className="realm-tie">
      <div className="lore-item__head">
        <SettlementLink id={other} />
        <span className={`hud-badge hud-badge--${tone === "neutral" ? "watch" : tone}`}>{tie.standing === "Neutral" ? "peace" : tie.standing.toLowerCase()}</span>
      </div>
      <p className="lore-item__text">{standingWords(tie, self, otherName)}.</p>
      <TieBars tie={tie} />
      <span className="visually-hidden">
        Kinship {tie.kinship}, trade {tie.trade}, grievance {tie.grievance}
      </span>
    </li>
  );
}

export function SettlementRealm({ settlement }: { settlement: Settlement }) {
  const religions = useCivStore((state) => state.frame?.religions ?? NO_RELIGIONS);
  const ties = useCivStore((state) => state.frame?.ties ?? NO_TIES);
  const leagues = useCivStore((state) => state.frame?.leagues ?? NO_LEAGUES);
  const outbreaks = useCivStore((state) => state.frame?.outbreaks ?? NO_OUTBREAKS);
  const hazards = useCivStore((state) => state.frame?.hazards ?? NO_HAZARDS);
  const richestName = useCivStore((state) => (settlement.richest === null || settlement.richest === undefined ? null : (state.citizenNames[settlement.richest] ?? null)));
  const religion = religionById(religions, settlement.religion);
  const league = leagueById(leagues, settlement.league);
  const myTies = useMemo(() => tiesOf(ties, settlement.id).slice(0, TIES_SHOWN), [ties, settlement.id]);
  const crafts = useMemo(() => craftLines(settlement.crafts), [settlement.crafts]);
  const barred = useMemo(() => barredCrafts(settlement.crafts), [settlement.crafts]);
  const outbreak = activeOutbreak(outbreaks, settlement.id);
  const sickness = sicknessLine(settlement, outbreak);
  const nearby = hazardsNear(hazards, settlement.id).slice(0, 4);
  const faith = faithLine(settlement, religion);
  const money = moneyLine(settlement);
  const prices = priceLine(settlement);
  const wealth = wealthLine(settlement.wealth_spread, richestName);
  const defences = settlement.defences ?? [];
  const herdsLine = settlement.nomadic ? "Half the year their herders live in camps beside the herd." : null;
  const farPeople = (settlement.people ?? 0) > 0 ? "They are the far people, from another cradle, with a tongue of their own." : null;

  return (
    <>
      {(faith || religion) && (
        <>
          <h3 className="drawer__section">Faith</h3>
          {faith && <p className="hint">{faith}</p>}
          {religion && (
            <ul className="lore-list">
              <li className="lore-item realm-faith" data-kind={religion.kind}>
                <div className="lore-item__head">
                  <button type="button" className="link lore-item__name" onClick={() => useCivStore.getState().focusOn(religion.x, religion.y, true)}>
                    {religion.name}
                  </button>
                  <span className="lore-item__meta">{religion.followers.length === 1 ? "one town" : `${religion.followers.length} towns`}</span>
                </div>
                <p className="lore-item__text">{religionOrigin(religion, religions)}</p>
                {religion.tenets.length > 0 && (
                  <ul className="realm-tenets">
                    {religion.tenets.map((tenet) => (
                      <li key={tenet}>{tenet}</li>
                    ))}
                  </ul>
                )}
              </li>
            </ul>
          )}
        </>
      )}
      {(money || (settlement.trade_volume ?? 0) > 0) && (
        <>
          <h3 className="drawer__section">Trade</h3>
          {money && <p className="hint">{money}</p>}
          {prices && <p className="hint">{prices}</p>}
          {wealth && (
            <div className="realm-wealth">
              <div className="lore-progress" role="meter" aria-label="Share of money held by the richest tenth" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(settlement.wealth_spread ?? 0)}>
                <span style={{ width: `${Math.min(100, Math.max(0, settlement.wealth_spread ?? 0))}%` }} />
              </div>
              <p className="hint">
                {wealth}
                {settlement.richest !== null && settlement.richest !== undefined && (
                  <>
                    {" "}
                    <button type="button" className="link" onClick={() => sim.select(settlement.richest ?? null)}>
                      Show them
                    </button>
                  </>
                )}
              </p>
            </div>
          )}
          {(settlement.trade_volume ?? 0) > 0 && <p className="hint">Trade this year: {settlement.trade_volume} loads.</p>}
        </>
      )}
      {(crafts.length > 0 || barred.length > 0) && (
        <>
          <h3 className="drawer__section">Crafts</h3>
          <ul className="lore-list">
            {crafts.map((line) => (
              <li key={line.craft.craft} className={`lore-item ${line.lost ? "realm-craft--lost" : ""}`}>
                <div className="lore-item__head">
                  <span className="lore-item__name">{line.title}</span>
                  {line.lost && <span className="hud-badge hud-badge--bad">lost</span>}
                </div>
                <p className="lore-item__text">{line.text}</p>
              </li>
            ))}
            {barred.map((craft) => (
              <li key={`barred-${craft}`} className="lore-item realm-craft--barred" aria-label={`${CRAFT_WORDS[craft]}, a path not taken`}>
                <div className="lore-item__head">
                  <span className="lore-item__name">{CRAFT_WORDS[craft]}</span>
                  <span className="lore-item__meta">path not taken</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {(sickness || defences.length > 0 || nearby.length > 0 || herdsLine || farPeople) && (
        <>
          <h3 className="drawer__section">Land and health</h3>
          {sickness && (
            <p className={`lore-taboo ${settlement.quarantine ? "realm-quarantine" : ""}`} role="note">
              <strong>{settlement.quarantine ? "Quarantine." : "Sickness."}</strong> {sickness}
            </p>
          )}
          {defences.length > 0 && <p className="hint">They built {defences.map((defence) => DEFENCE_WORDS[defence]).join(" and ")}.</p>}
          {nearby.map((hazard) => (
            <p key={`${hazard.kind}-${hazard.year}-${hazard.x}-${hazard.y}`} className="hint">
              {hazardLine(hazard, null)}.
            </p>
          ))}
          {herdsLine && <p className="hint">{herdsLine}</p>}
          {farPeople && <p className="hint">{farPeople}</p>}
        </>
      )}
      {(league || myTies.length > 0) && (
        <>
          <h3 className="drawer__section">Diplomacy</h3>
          {league && (
            <p className="hint">
              A member of the {league.name} since Year {league.founded_year}, with{" "}
              {league.members
                .filter((id) => id !== settlement.id)
                .map((id, index, all) => (
                  <span key={id}>
                    <SettlementLink id={id} />
                    {index < all.length - 1 ? ", " : ""}
                  </span>
                ))}
              .
            </p>
          )}
          {myTies.length > 0 && (
            <ul className="lore-list">
              {myTies.map(({ tie }) => (
                <TieItem key={`${tie.a}-${tie.b}`} tie={tie} self={settlement.id} />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

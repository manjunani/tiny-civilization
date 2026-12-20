import { useMemo } from "react";
import { sim } from "../../sim/controller";
import type { Guild, Settlement, Wonder } from "../../sim/types";
import { useCivStore } from "../../store";
import { splitWords } from "../../ui/format";
import { exonymsFor } from "../exonyms";
import { foodTabooLine, WONDER_LABELS, WONDER_PURPOSES, wondersOf, wonderStatus } from "../queries";
import { ProphecyBoardView } from "./ProphecyBoard";
import "../lore.css";
import { useThrottledCiv } from "../../sim/useThrottled";

const NO_WONDERS: Wonder[] = [];

export function TabooNotice({ settlement }: { settlement: Settlement }) {
  const line = foodTabooLine(settlement.culture);
  if (line === null) return null;
  return (
    <p className="lore-taboo" role="note">
      <strong>Taboo.</strong> {line}, refused even in hunger.
    </p>
  );
}

function WonderItem({ wonder }: { wonder: Wonder }) {
  const patron = useCivStore((state) => (wonder.patron === null ? null : (state.citizenNames[wonder.patron] ?? null)));
  return (
    <li className="lore-item" data-phase={wonder.phase}>
      <div className="lore-item__head">
        <button type="button" className="link lore-item__name" onClick={() => useCivStore.getState().focusOn(wonder.x, wonder.y, true)}>
          {wonder.name}
        </button>
        <span className="lore-item__meta">{WONDER_LABELS[wonder.kind]}</span>
      </div>
      <div className="lore-progress" role="meter" aria-label={`${wonder.name} built`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(wonder.progress)}>
        <span style={{ width: `${Math.min(100, Math.max(0, wonder.progress))}%` }} />
      </div>
      <p className="lore-item__text">
        {wonderStatus(wonder)}
        {patron ? `, ordered by ${patron}` : ""}. {wonder.phase === "Ruin" ? "" : WONDER_PURPOSES[wonder.kind]}
      </p>
    </li>
  );
}

function GuildItem({ guild }: { guild: Guild }) {
  const master = useCivStore((state) => (guild.master === null ? null : (state.citizenNames[guild.master] ?? `#${guild.master}`)));
  return (
    <li className="lore-item">
      <div className="lore-item__head">
        <span className="lore-item__name">
          <span className="lore-crest" aria-hidden="true">
            ⚒
          </span>
          {guild.name}
        </span>
        <span className="lore-item__meta mono">{guild.members} members</span>
      </div>
      <p className="lore-item__text">
        {splitWords(guild.craft)} craft since Year {guild.founded_year}.{" "}
        {master ? (
          <>
            Master:{" "}
            <button type="button" className="link" onClick={() => sim.select(guild.master)}>
              {master}
            </button>
            .
          </>
        ) : (
          "No master yet."
        )}{" "}
        {guild.norm_text ? `Their rule: ${guild.norm_text}.` : ""}
      </p>
    </li>
  );
}

export function SettlementLore({ settlement }: { settlement: Settlement }) {
  const allWonders = useCivStore((state) => state.frame?.wonders ?? NO_WONDERS);
  const hasProphecies = useCivStore((state) => (state.frame?.prophecies ?? []).some((prophecy) => prophecy.settlement === settlement.id));
  const settlements = useThrottledCiv((state) => state.frame?.settlements);
  const wonders = useMemo(() => wondersOf(allWonders, settlement.id), [allWonders, settlement.id]);
  const names = useMemo(() => exonymsFor(settlement, settlements ?? []), [settlement, settlements]);
  const guilds = settlement.guilds ?? [];
  const dialect = settlement.culture?.dialect ?? [];
  const translators = settlement.translators ?? 0;
  return (
    <>
      {wonders.length > 0 && (
        <>
          <h3 className="drawer__section">Wonders</h3>
          <ul className="lore-list">
            {wonders.map((wonder) => (
              <WonderItem key={wonder.id} wonder={wonder} />
            ))}
          </ul>
        </>
      )}
      {guilds.length > 0 && (
        <>
          <h3 className="drawer__section">Guilds</h3>
          <ul className="lore-list">
            {guilds.map((guild) => (
              <GuildItem key={guild.name} guild={guild} />
            ))}
          </ul>
        </>
      )}
      {hasProphecies && (
        <>
          <h3 className="drawer__section">Prophecies</h3>
          <ProphecyBoardView settlementId={settlement.id} />
        </>
      )}
      {(names.length > 0 || dialect.length > 0 || translators > 0) && (
        <>
          <h3 className="drawer__section">Tongue</h3>
          {names.length > 0 && (
            <p className="hint">
              Others call it {names.map((use) => `“${use.name}” (${use.speakers.join(", ")})`).join(", ")}.
            </p>
          )}
          {dialect.length > 0 && <p className="hint">In their dialect {dialect.join(", ")}.</p>}
          {translators > 0 && <p className="hint">{translators === 1 ? "One translator carries their words abroad." : `${translators} translators carry their words abroad.`}</p>}
        </>
      )}
    </>
  );
}

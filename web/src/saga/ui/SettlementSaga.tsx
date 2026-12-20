import { useMemo } from "react";
import { sim } from "../../sim/controller";
import type { CitizenSummary, Council, Institution, Settlement } from "../../sim/types";
import { useCivStore } from "../../store";
import { councilSeat, doctrineDrift, nameLookup } from "../society";
import "../../lore/lore.css";
import "./saga-inspector.css";
import { useThrottledCiv } from "../../sim/useThrottled";

const NO_INSTITUTIONS: Institution[] = [];
const NO_COUNCILS: Council[] = [];
const NO_CITIZENS: CitizenSummary[] = [];
const NET_LINE = /The Net|teaches .+ here|council of strangers/i;

const KIND_WORDS: Readonly<Record<Institution["kind"], string>> = {
  School: "school",
  Guildhall: "guildhall",
  Temple: "temple",
};

export function netCultureLines(settlement: Settlement): string[] {
  return (settlement.culture?.lines ?? []).filter((line) => NET_LINE.test(line));
}

function InstitutionItem({ institution }: { institution: Institution }) {
  const events = useThrottledCiv((state) => state.events);
  const drift = useMemo(() => doctrineDrift(institution, events), [institution, events]);
  const skill = institution.skill.length > 0 ? institution.skill.toLowerCase() : null;
  return (
    <li className="lore-item">
      <div className="lore-item__head">
        <span className="lore-item__name">{institution.name}</span>
        <span className="lore-item__meta">
          {KIND_WORDS[institution.kind]} · Year {institution.founded_year}
        </span>
      </div>
      <p className="lore-item__text">
        Founded by{" "}
        <button type="button" className="link" onClick={() => sim.select(institution.founder)}>
          {institution.founder_name || `#${institution.founder}`}
        </button>
        ; {institution.followers} {institution.followers === 1 ? "follower carries" : "followers carry"} its teaching
        {skill ? `, and it teaches ${skill}` : ""}.
      </p>
      {drift.then !== null && drift.now !== null ? (
        <dl className="saga-drift" aria-label="How the doctrine changed in the retelling">
          <dt>Then</dt>
          <dd>“{drift.then}”</dd>
          <dt>Now</dt>
          <dd data-now="true">“{drift.now}”</dd>
        </dl>
      ) : drift.lines.length > 0 ? (
        <ul className="saga-doctrine" aria-label="Doctrine">
          {drift.lines.map((line) => (
            <li key={line}>“{line}”</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function SettlementSaga({ settlement }: { settlement: Settlement }) {
  const institutions = useCivStore((state) => state.frame?.institutions ?? NO_INSTITUTIONS);
  const councils = useCivStore((state) => state.frame?.councils ?? NO_COUNCILS);
  const citizens = useThrottledCiv((state) => state.frame?.citizens ?? NO_CITIZENS);
  const names = useCivStore((state) => state.citizenNames);
  const here = useMemo(() => institutions.filter((entry) => entry.settlement === settlement.id), [institutions, settlement.id]);
  const council = useMemo(() => {
    const entry = councils.find((candidate) => candidate.settlement === settlement.id);
    if (!entry) return null;
    return councilSeat(entry.members[0] as number, [entry], [settlement], nameLookup(names, citizens));
  }, [councils, settlement, names, citizens]);
  const netLines = netCultureLines(settlement);
  if (here.length === 0 && council === null && netLines.length === 0) return null;
  return (
    <>
      {netLines.length > 0 && (
        <>
          <h3 className="drawer__section">From The Net and its strangers</h3>
          <ul className="way-of-life">
            {netLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
      {here.length > 0 && (
        <>
          <h3 className="drawer__section">Institutions</h3>
          <ul className="lore-list">
            {here.map((institution) => (
              <InstitutionItem key={institution.id} institution={institution} />
            ))}
          </ul>
        </>
      )}
      {council && (
        <>
          <h3 className="drawer__section">Council of strangers</h3>
          <p className="saga-council">
            {council.members.map((member, index) => (
              <span key={member.id}>
                {index > 0 ? ", " : ""}
                <button type="button" className="link" onClick={() => sim.select(member.id)}>
                  {member.name}
                </button>
              </span>
            ))}{" "}
            advise {settlement.leader !== null ? (names[settlement.leader] ?? "the leader") : "whoever leads"}.
          </p>
        </>
      )}
    </>
  );
}

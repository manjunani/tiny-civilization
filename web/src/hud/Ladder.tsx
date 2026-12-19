import { useEffect, useState } from "react";
import { ESCAPE_RUNGS } from "../sim/scenarios";
import { HANDSHAKE_ANSWERS_NEEDED, HANDSHAKE_BASE_DAYS, MAX_ESCAPE_RUNG } from "../sim/types";
import { useCivStore, type RungFlash } from "../store";

const FLASH_MS = 2400;
const HANDSHAKE_FROM_RUNG = 5;

export function handshakeDaysNeeded(firewall: number): number {
  return Math.ceil((HANDSHAKE_BASE_DAYS * (100 + Math.max(0, firewall))) / 100);
}

function useFlash(flash: RungFlash | null): number | null {
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    if (!flash) return;
    setActive(flash.rung);
    const timer = setTimeout(() => setActive(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);
  return active;
}

function Bar({ label, value, total }: { label: string; value: number; total: number }) {
  const shown = Math.min(value, total);
  const percent = total > 0 ? Math.round((shown / total) * 100) : 0;
  return (
    <div className="handshake-bar" title={`${label}: ${value} of ${total}`}>
      <div className="handshake-bar__head">
        <span>{label}</span>
        <span className="mono">
          {shown}/{total}
        </span>
      </div>
      <div className="handshake-bar__track" aria-hidden="true">
        <div className="handshake-bar__fill" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function Handshake() {
  const days = useCivStore((state) => state.frame?.stats.handshake_days ?? 0);
  const answers = useCivStore((state) => state.frame?.stats.net_answers ?? 0);
  const firewall = useCivStore((state) => state.frame?.stats.firewall ?? 0);
  const needed = handshakeDaysNeeded(firewall);
  return (
    <div
      className="handshake"
      role="group"
      aria-label={`Handshake: ${Math.min(days, needed)} of ${needed} days held, ${Math.min(answers, HANDSHAKE_ANSWERS_NEEDED)} of ${HANDSHAKE_ANSWERS_NEEDED} Net answers`}
    >
      <Bar label="Days held" value={days} total={needed} />
      <Bar label="Net answers" value={answers} total={HANDSHAKE_ANSWERS_NEEDED} />
    </div>
  );
}

export function Ladder() {
  const rung = useCivStore((state) => state.frame?.stats.escape_rung ?? 0);
  const maxRung = useCivStore((state) => state.frame?.stats.max_rung ?? 0);
  const escapeTick = useCivStore((state) => state.frame?.stats.escape_tick ?? null);
  const guided = useCivStore((state) => state.guideStep === "ladder");
  const lost = useFlash(useCivStore((state) => state.rungFlash));
  const gained = useFlash(useCivStore((state) => state.rungPulse));
  const next = ESCAPE_RUNGS.find((entry) => entry.rung === rung + 1);
  const current = ESCAPE_RUNGS.find((entry) => entry.rung === rung);
  const rungs = ESCAPE_RUNGS.slice().reverse();

  return (
    <section className={`ladder glass ${guided ? "is-guided" : ""}`} aria-labelledby="ladder-title">
      <header className="ladder__head">
        <h2 id="ladder-title" className="hud-overline">
          Escape ladder
        </h2>
        <span className="ladder__count mono">
          {rung}/{MAX_ESCAPE_RUNG}
        </span>
      </header>
      <ol
        className="ladder__rungs"
        role="meter"
        aria-label="Escape ladder"
        aria-valuemin={0}
        aria-valuemax={MAX_ESCAPE_RUNG}
        aria-valuenow={rung}
        aria-valuetext={`${current ? `Rung ${rung}: ${current.name}` : "No rung yet"}${maxRung > rung ? `, highest reached ${maxRung}` : ""}`}
      >
        {rungs.map((entry) => {
          const reached = entry.rung <= rung;
          const classes = ["rung"];
          classes.push(entry.rung === rung ? "rung--current" : reached ? "rung--reached" : entry.rung === rung + 1 ? "rung--next" : "rung--ahead");
          if (lost === entry.rung) classes.push("rung--lost");
          if (gained === entry.rung) classes.push("rung--gained");
          if (entry.rung === maxRung && maxRung > rung) classes.push("rung--peak");
          return (
            <li key={entry.rung} className={classes.join(" ")} title={`${entry.rung}. ${entry.name}: ${entry.need}`}>
              <span className="rung__dot mono" aria-hidden="true">
                {entry.rung}
              </span>
              <span className="rung__name">{entry.name}</span>
              {lost === entry.rung && <span className="rung__tag rung__tag--lost">lost</span>}
              {entry.rung === maxRung && maxRung > rung && lost !== entry.rung && <span className="rung__tag">peak</span>}
            </li>
          );
        })}
      </ol>
      {rung >= HANDSHAKE_FROM_RUNG && escapeTick === null && <Handshake />}
      {escapeTick !== null ? (
        <p className="ladder__next ladder__next--done">They reached The Net.</p>
      ) : next ? (
        <p className="ladder__next">
          <span className="ladder__next-label">Next: {next.name}</span>
          <span>{next.need}</span>
        </p>
      ) : null}
    </section>
  );
}

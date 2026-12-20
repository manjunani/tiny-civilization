import { useMemo } from "react";
import { sim } from "../../sim/controller";
import type { Prophecy, ProphecyStatus } from "../../sim/types";
import { useCivStore } from "../../store";
import { boardSize, prophecyBoard } from "../queries";
import "../lore.css";
import { useThrottledCiv } from "../../sim/useThrottled";

const NO_PROPHECIES: Prophecy[] = [];
const COLUMN_LIMIT = 6;

const TITLES: Readonly<Record<ProphecyStatus, string>> = { Open: "Made", Kept: "Kept", Broken: "Broken" };

function ProphecyItem({ prophecy, showPlace }: { prophecy: Prophecy; showPlace: string | null }) {
  const alive = useCivStore((state) => prophecy.prophet !== null && (state.frame?.citizens.some((citizen) => citizen.id === prophecy.prophet) ?? false));
  const when = prophecy.status === "Open" ? `by Year ${prophecy.deadline_year}` : `Year ${prophecy.made_year}`;
  return (
    <blockquote className="lore-prophecy">
      “{prophecy.text.replace(/^["“]|["”]$/g, "")}”
      <cite>
        {alive ? (
          <button type="button" className="link" onClick={() => sim.select(prophecy.prophet)}>
            {prophecy.prophet_name}
          </button>
        ) : (
          prophecy.prophet_name
        )}
        {showPlace ? ` of ${showPlace}` : ""} · {when}
      </cite>
    </blockquote>
  );
}

export function ProphecyBoardView({ settlementId = null, className }: { settlementId?: number | null; className?: string }) {
  const prophecies = useCivStore((state) => state.frame?.prophecies ?? NO_PROPHECIES);
  const settlements = useThrottledCiv((state) => state.frame?.settlements);
  const board = useMemo(() => prophecyBoard(prophecies, settlementId), [prophecies, settlementId]);
  const placeName = (prophecy: Prophecy): string | null => {
    if (settlementId !== null || prophecy.settlement === null) return null;
    return settlements?.find((entry) => entry.id === prophecy.settlement)?.name ?? null;
  };
  if (boardSize(board) === 0) return null;
  const columns: { status: ProphecyStatus; items: Prophecy[] }[] = [
    { status: "Open", items: board.open },
    { status: "Kept", items: board.kept },
    { status: "Broken", items: board.broken },
  ];
  return (
    <div className={`lore-board ${className ?? ""}`} role="group" aria-label="Prophecies made, kept and broken">
      {columns.map((column) => (
        <section key={column.status} className="lore-board__column" data-status={column.status} aria-label={`${TITLES[column.status]} prophecies`}>
          <h4 className="lore-board__title">
            <span>{TITLES[column.status]}</span>
            <span className="mono">{column.items.length}</span>
          </h4>
          {column.items.slice(0, COLUMN_LIMIT).map((prophecy) => (
            <ProphecyItem key={prophecy.id} prophecy={prophecy} showPlace={placeName(prophecy)} />
          ))}
        </section>
      ))}
    </div>
  );
}

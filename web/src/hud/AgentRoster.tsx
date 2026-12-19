import { useMemo } from "react";
import { sim } from "../sim/controller";
import { useCivStore } from "../store";
import { formatGoal } from "../ui/format";

export function AgentRoster() {
  const citizens = useCivStore((state) => state.frame?.citizens);
  const names = useCivStore((state) => state.citizenNames);
  const selectedId = useCivStore((state) => state.selectedId);
  const departed = useCivStore((state) => state.departedAgents);
  const joined = useMemo(() => (citizens ?? []).filter((citizen) => citizen.agent && !departed.includes(citizen.id)), [citizens, departed]);
  return (
    <section className="roster glass" aria-labelledby="roster-title">
      <h2 id="roster-title" className="hud-overline">
        Agents here · <span className="mono">{joined.length}</span>
      </h2>
      {joined.length === 0 ? (
        <p className="roster__empty">No outside agents yet. They join through the server's /join.txt.</p>
      ) : (
        <ul className="roster__list">
          {joined.map((citizen) => (
            <li key={citizen.id}>
              <button
                type="button"
                className="roster__item"
                aria-current={citizen.id === selectedId}
                onClick={() => {
                  sim.select(citizen.id);
                  useCivStore.getState().focusOn(citizen.x, citizen.y, true);
                }}
              >
                <span className="roster__ring" aria-hidden="true" />
                <span className="roster__name">{citizen.name ?? names[citizen.id] ?? `Citizen #${citizen.id}`}</span>
                <span className="roster__meta">{formatGoal(citizen.goal)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

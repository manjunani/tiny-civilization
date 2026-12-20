import { useMemo, useState } from "react";
import type { GraveMarker, MemorialStone, Ruin } from "../sim/types";
import { useCivStore } from "../store";
import { Icon } from "../ui/Icon";
import { FamilyTree } from "./FamilyTree";
import { buildGraves, groupGraves, notable, withCoreMarkers, type Grave } from "./graveyard";
import "./memorial.css";
import { useThrottledCiv } from "../sim/useThrottled";

const ALL = "all";
const NO_MARKERS: GraveMarker[] = [];
const NO_STONES: MemorialStone[] = [];
const NO_RUINS: Ruin[] = [];

type View = "graves" | "stones" | "ruins";
const VIEW_LABELS: Record<View, string> = { graves: "Graves", stones: "Stones", ruins: "Ruins" };

function showAt(x: number, y: number): void {
  useCivStore.getState().focusOn(x, y, true, undefined, 24);
}

function GraveDetail({ grave, onBack }: { grave: Grave; onBack(): void }) {
  return (
    <div className="memorial__detail">
      <button type="button" className="hud-btn hud-btn--small" onClick={onBack}>
        <Icon name="back" size={14} />
        All graves
      </button>
      <h4 className="memorial__name">{grave.name}</h4>
      {grave.stone && <p className="memorial__stone">“{grave.stone}”</p>}
      <p className="memorial__epitaph">{grave.epitaph}</p>
      <div className="memorial__actions">
        <button type="button" className="hud-btn hud-btn--small" onClick={() => showAt(grave.x, grave.y)}>
          <Icon name="target" size={14} />
          {grave.stone ? "Show the stone" : "Show the grave"}
        </button>
      </div>
      <h4 className="hud-overline">Family tree</h4>
      <FamilyTree citizen={grave.id} />
    </div>
  );
}

function StonesView({ stones, onOpen }: { stones: readonly MemorialStone[]; onOpen(id: number): void }) {
  if (stones.length === 0) return <p className="empty">No stone has been raised yet. Towns raise one for founders, leaders, heads of houses and strangers who mattered.</p>;
  return (
    <ol className="memorial__list memorial__scroll">
      {stones.map((stone) => (
        <li key={stone.citizen}>
          <div className="memorial__marker">
            <button type="button" className="memorial__grave" data-notable="true" onClick={() => onOpen(stone.citizen)}>
              <span className="memorial__grave-name">
                <span aria-hidden="true">{stone.agent ? "◆ " : "▲ "}</span>
                {stone.name}
              </span>
              <span className="memorial__grave-meta">
                {stone.epithet || "remembered"} · Year {stone.died_year}
              </span>
            </button>
            <button type="button" className="hud-icon-btn" onClick={() => showAt(stone.x, stone.y)} title={`Show ${stone.name}'s stone on the map`}>
              <Icon name="target" size={14} />
              <span className="visually-hidden">Show {stone.name}'s stone on the map</span>
            </button>
          </div>
        </li>
      ))}
    </ol>
  );
}

function RuinsView({ ruins }: { ruins: readonly Ruin[] }) {
  if (ruins.length === 0) return <p className="empty">No settlement has fallen yet. When one does, its ruins wait here for explorers.</p>;
  return (
    <ol className="memorial__list memorial__scroll">
      {ruins.map((ruin) => (
        <li key={ruin.id}>
          <div className="memorial__marker">
            <div className="memorial__grave" data-notable={ruin.discovered}>
              <span className="memorial__grave-name">{ruin.name}</span>
              <span className="memorial__grave-meta">
                Years {ruin.founded_year} to {ruin.fell_year} · up to {ruin.peak_population} people
                {ruin.wonders.length > 0 ? ` · ${ruin.wonders.join(", ")}` : ""} · {ruin.discovered ? "found by explorers" : "not yet found"}
              </span>
            </div>
            <button type="button" className="hud-icon-btn" onClick={() => showAt(ruin.x, ruin.y)} title={`Show the ruins of ${ruin.name} on the map`}>
              <Icon name="target" size={14} />
              <span className="visually-hidden">Show the ruins of {ruin.name} on the map</span>
            </button>
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function MemorialPanel({ onClose }: { onClose(): void }) {
  const events = useThrottledCiv((state) => state.events);
  const settlements = useThrottledCiv((state) => state.frame?.settlements);
  const markers = useCivStore((state) => state.frame?.graves ?? NO_MARKERS);
  const stones = useCivStore((state) => state.frame?.stones ?? NO_STONES);
  const ruins = useCivStore((state) => state.frame?.ruins ?? NO_RUINS);
  const names = useCivStore((state) => state.citizenNames);
  const [filter, setFilter] = useState<string>(ALL);
  const [selected, setSelected] = useState<number | null>(null);
  const [view, setView] = useState<View>("graves");

  const graves = useMemo(
    () => withCoreMarkers(buildGraves(events, settlements ?? [], names), markers, stones, settlements ?? []),
    [events, settlements, names, markers, stones],
  );
  const groups = useMemo(() => groupGraves(graves), [graves]);
  const visible = filter === ALL ? groups : groups.filter((group) => group.settlement === filter);
  const chosen = selected === null ? null : (graves.find((grave) => grave.id === selected) ?? null);
  const counts: Record<View, number> = { graves: graves.length, stones: stones.length, ruins: ruins.length };
  const openGrave = (id: number) => {
    setView("graves");
    setSelected(id);
  };

  return (
    <section className="hud-popover memorial glass" role="dialog" aria-labelledby="memorial-title">
      <header className="hud-popover__head memorial__head">
        <h3 id="memorial-title" className="hud-overline">
          Memorial
        </h3>
        <span className="mono memorial__count">{graves.length}</span>
        <button type="button" className="hud-icon-btn" onClick={onClose} title="Close the memorial">
          <Icon name="close" size={14} />
          <span className="visually-hidden">Close the memorial</span>
        </button>
      </header>
      {!chosen && (counts.stones > 0 || counts.ruins > 0) && (
        <div className="memorial__views" role="tablist" aria-label="Memorial views">
          {(Object.keys(VIEW_LABELS) as View[]).map((entry) => (
            <button key={entry} type="button" role="tab" aria-selected={view === entry} className="memorial__view" onClick={() => setView(entry)}>
              {VIEW_LABELS[entry]} <span className="mono">{counts[entry]}</span>
            </button>
          ))}
        </div>
      )}
      {chosen ? (
        <GraveDetail grave={chosen} onBack={() => setSelected(null)} />
      ) : view === "stones" ? (
        <StonesView stones={stones} onOpen={openGrave} />
      ) : view === "ruins" ? (
        <RuinsView ruins={ruins} />
      ) : graves.length === 0 ? (
        <p className="empty">Nobody has died yet. The graves of this world will be kept here.</p>
      ) : (
        <>
          {groups.length > 1 && (
            <label className="memorial__filter">
              <span className="hud-overline">Where</span>
              <select className="hud-input" value={filter} onChange={(event) => setFilter(event.target.value)}>
                <option value={ALL}>Everywhere ({graves.length})</option>
                {groups.map((group) => (
                  <option key={group.settlement} value={group.settlement}>
                    {group.settlement} ({group.graves.length})
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="memorial__scroll">
            {visible.map((group) => (
              <section key={group.settlement} className="memorial__group" aria-label={`${group.settlement}, ${group.graves.length} graves`}>
                <h4 className="memorial__group-title">
                  <span>{group.settlement}</span>
                  <span className="mono">{group.graves.length}</span>
                </h4>
                <ol className="memorial__list">
                  {group.graves.map((grave) => (
                    <li key={grave.id}>
                      <button type="button" className="memorial__grave" data-notable={notable(grave)} onClick={() => setSelected(grave.id)}>
                        <span className="memorial__grave-name">
                          {notable(grave) && <span aria-hidden="true">★ </span>}
                          {grave.name}
                        </span>
                        <span className="memorial__grave-meta">
                          {grave.age !== null ? `${grave.age}, ` : ""}
                          {grave.cause ?? "died"} · Year {grave.year}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

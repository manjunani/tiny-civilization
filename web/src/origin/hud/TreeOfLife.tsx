import { useMemo, useState, type KeyboardEvent } from "react";
import { useCivStore } from "../../store";
import { formatInteger } from "../../ui/format";
import { Icon } from "../../ui/Icon";
import { cssColor, hueColor } from "../body";
import { bandPath, layoutTree, type TreeRow } from "../treeLayout";
import { speciesLabel, useElementWidth, useOrigin, useSpeciesIndex, useThrottled } from "./hooks";

const LAYOUT_THROTTLE_MS = 600;
const AXIS_PX = 20;
const LEFT_PAD = 10;
const RIGHT_PAD = 120;
const MAX_LANE_PX = 16;
const MIN_LANE_PX = 3;
const TARGET_HEIGHT_PX = 260;
const LABEL_LANE_PX = 11;

function rowColour(row: TreeRow): string {
  const pigment = row.node.body?.[1] ?? (row.node.id * 47) % 256;
  return cssColor(hueColor(pigment, 0.72, row.alive ? 0.6 : 0.42));
}

function tickMarks(start: number, end: number, count: number): number[] {
  const span = Math.max(1, end - start);
  const raw = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= raw) ?? raw;
  const marks: number[] = [];
  for (let value = Math.ceil(start / step) * step; value <= end; value += step) marks.push(value);
  return marks;
}

export function TreeOfLife() {
  const open = useOrigin((origin) => origin.panel === "tree");
  if (!open) return null;
  return <TreePanel />;
}

function TreePanel() {
  const tree = useOrigin((origin) => origin.tree);
  const liveHistory = useOrigin((origin) => origin.history);
  const liveTick = useOrigin((origin) => origin.frame?.tick ?? 0);
  const focus = useOrigin((origin) => origin.speciesFocus);
  const history = useThrottled(liveHistory, LAYOUT_THROTTLE_MS);
  const tick = useThrottled(liveTick, LAYOUT_THROTTLE_MS);
  const index = useSpeciesIndex();
  const [wrapRef, width] = useElementWidth<HTMLDivElement>(720);
  const [showExtinct, setShowExtinct] = useState(false);
  const layout = useMemo(() => layoutTree(tree, history, tick, !showExtinct), [tree, history, tick, showExtinct]);
  const rows = layout.rows;
  const lane = Math.max(MIN_LANE_PX, Math.min(MAX_LANE_PX, TARGET_HEIGHT_PX / Math.max(1, rows.length)));
  const height = rows.length * lane + AXIS_PX + 6;
  const plotWidth = Math.max(40, width - LEFT_PAD - RIGHT_PAD);
  const span = Math.max(1, layout.endTick - layout.startTick);
  const xOf = (value: number) => LEFT_PAD + ((value - layout.startTick) / span) * plotWidth;
  const yOf = (laneIndex: number) => AXIS_PX + laneIndex * lane + lane / 2;
  const marks = tickMarks(layout.startTick, layout.endTick, Math.max(2, Math.floor(plotWidth / 110)));
  const choose = (species: number) => useCivStore.getState().focusSpecies(focus === species ? null : species);
  const onKey = (event: KeyboardEvent, species: number) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    choose(species);
  };
  const alive = rows.filter((row) => row.alive).length;

  return (
    <section className="origin-tree glass" aria-labelledby="tree-title">
      <header className="origin-tree__head">
        <h2 id="tree-title" className="hud-overline">
          Tree of life
        </h2>
        <span className="origin-tree__meta">
          {formatInteger(alive)} alive · {formatInteger(rows.length)} shown · time runs right · thickness is population · colour is pigment
        </span>
        <button
          type="button"
          className="hud-btn hud-btn--small"
          aria-pressed={showExtinct}
          onClick={() => setShowExtinct((value) => !value)}
          title="Include lineages that died out without living descendants"
        >
          Show extinct
        </button>
        <button type="button" className="hud-icon-btn" onClick={() => useCivStore.getState().setOriginPanel(null)} title="Close the tree">
          <Icon name="close" size={16} />
          <span className="visually-hidden">Close the tree</span>
        </button>
      </header>
      <div className="origin-tree__scroll" ref={wrapRef}>
        {rows.length <= 1 ? (
          <p className="empty origin-tree__empty">
            {rows.length === 0 ? "The tree appears with the first species." : "One lineage so far. It branches when descendants drift far enough from the type genome."}
          </p>
        ) : null}
        {rows.length > 0 && (
          <svg className="origin-tree__svg" width={width} height={height} role="group" aria-label="Species over time">
            <g className="origin-tree__axis" aria-hidden="true">
              {marks.map((mark) => (
                <g key={mark}>
                  <line x1={xOf(mark)} x2={xOf(mark)} y1={AXIS_PX - 4} y2={height} />
                  <text x={xOf(mark)} y={AXIS_PX - 8} textAnchor="middle">
                    t{formatInteger(mark)}
                  </text>
                </g>
              ))}
            </g>
            <g className="origin-tree__links" aria-hidden="true">
              {rows.map((row) =>
                row.parentLane === null ? null : (
                  <line key={row.node.id} x1={xOf(row.start)} x2={xOf(row.start)} y1={yOf(row.parentLane)} y2={yOf(row.lane)} stroke={rowColour(row)} />
                ),
              )}
            </g>
            {rows.map((row) => {
              const selected = focus === row.node.id;
              const label = speciesLabel(index, row.node.id);
              return (
                <g key={row.node.id} className={`origin-tree__row ${selected ? "is-selected" : ""} ${focus !== null && !selected ? "is-dimmed" : ""}`}>
                  <path
                    d={bandPath(row, xOf, yOf(row.lane), layout.maxPopulation, Math.max(2, lane * 0.9))}
                    fill={rowColour(row)}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selected}
                    aria-label={`${label}, born tick ${row.start}${row.alive ? ", alive" : `, extinct at tick ${row.end}`}, peak ${row.node.peak}`}
                    onClick={() => choose(row.node.id)}
                    onKeyDown={(event) => onKey(event, row.node.id)}
                  >
                    <title>
                      {label}: born t{formatInteger(row.start)}, {row.alive ? "alive" : `extinct t${formatInteger(row.end)}`}, peak {formatInteger(row.node.peak)}
                    </title>
                  </path>
                  {lane >= LABEL_LANE_PX && (
                    <text x={xOf(row.end) + 6} y={yOf(row.lane) + 4} className="origin-tree__label" aria-hidden="true">
                      {label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </section>
  );
}

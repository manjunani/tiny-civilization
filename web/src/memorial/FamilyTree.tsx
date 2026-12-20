import { useEffect, useMemo, useState } from "react";
import { sim } from "../sim/controller";
import { useCivStore } from "../store";
import type { GenealogyView } from "../story/contract";
import { askStory } from "../story/storyController";
import { edgePath, layoutFamilyTree, personLabel, TREE_NODE_HEIGHT, TREE_NODE_WIDTH } from "./familyLayout";
import "./memorial.css";

const REFRESH_MS = 5000;
const UP = 3;
const DOWN = 2;
const NAME_CHARS = 13;

type TreeLoad = { status: "loading" } | { status: "error" } | { status: "ready"; view: GenealogyView | null };

function shortName(name: string): string {
  return name.length > NAME_CHARS ? `${name.slice(0, NAME_CHARS - 1)}…` : name;
}

function useGenealogy(citizen: number, enabled: boolean): TreeLoad {
  const [load, setLoad] = useState<TreeLoad>({ status: "loading" });
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let busy = false;
    setLoad({ status: "loading" });
    const refresh = () => {
      if (busy) return;
      busy = true;
      askStory({ kind: "genealogy", query: { citizen, up: UP, down: DOWN } })
        .then((view) => {
          if (!cancelled) setLoad({ status: "ready", view });
        })
        .catch(() => {
          if (!cancelled) setLoad((previous) => (previous.status === "ready" ? previous : { status: "error" }));
        })
        .finally(() => {
          busy = false;
        });
    };
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [citizen, enabled]);
  return load;
}

export function FamilyTree({ citizen }: { citizen: number }) {
  const local = useCivStore((state) => state.mode === "local" && !state.origin.active);
  const load = useGenealogy(citizen, local);
  const layout = useMemo(() => layoutFamilyTree(load.status === "ready" ? load.view : null), [load]);

  if (!local) return <p className="empty family-tree__state">Family trees are read from the simulation in this tab, so a shared world does not show them here.</p>;
  if (load.status === "loading") return <p className="empty family-tree__state">Reading the family tree…</p>;
  if (load.status === "error") return <p className="empty family-tree__state">The family tree could not be read.</p>;
  if (layout.nodes.length === 0) return <p className="empty family-tree__state">No family is recorded for this citizen.</p>;
  if (layout.nodes.length === 1) return <p className="empty family-tree__state">The first of their line: no recorded parents or children yet.</p>;

  const rootName = layout.nodes.find((node) => node.root)?.person.name ?? `Citizen #${citizen}`;
  return (
    <figure className="family-tree">
      <div className="family-tree__scroll">
        <svg
          className="family-tree__svg"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          height={layout.height}
          role="group"
          aria-label={`Family tree of ${rootName}: ${layout.nodes.length} people over ${layout.generations.length} generations`}
        >
          {layout.edges.map((edge) => (
            <path key={`${edge.parent}-${edge.child}`} d={edgePath(edge)} className="family-tree__edge" />
          ))}
          {layout.nodes.map((node) => {
            const { person } = node;
            const clickable = person.alive && !node.root;
            const classes = ["family-tree__node", person.alive ? "is-alive" : "is-dead"];
            if (node.root) classes.push("is-root");
            if (person.carrier === true) classes.push("is-carrier");
            const label = personLabel(person);
            return (
              <g
                key={person.id}
                className={classes.join(" ")}
                transform={`translate(${node.x - TREE_NODE_WIDTH / 2},${node.y - TREE_NODE_HEIGHT / 2})`}
                role={clickable ? "button" : "img"}
                tabIndex={clickable ? 0 : undefined}
                aria-label={clickable ? `${label}. Select` : label}
                onClick={clickable ? () => sim.select(person.id) : undefined}
                onKeyDown={
                  clickable
                    ? (event) => {
                        if (event.key !== "Enter" && event.key !== " ") return;
                        event.preventDefault();
                        sim.select(person.id);
                      }
                    : undefined
                }
              >
                <title>{label}</title>
                <rect width={TREE_NODE_WIDTH} height={TREE_NODE_HEIGHT} rx={8} className="family-tree__box" />
                <text x={TREE_NODE_WIDTH / 2} y={17} textAnchor="middle" className="family-tree__name">
                  {person.alive ? "" : "† "}
                  {shortName(person.name)}
                </text>
                <text x={TREE_NODE_WIDTH / 2} y={31} textAnchor="middle" className="family-tree__meta">
                  {person.sex === "Female" ? "F" : person.sex === "Male" ? "M" : "?"} · {person.alive ? "alive" : "gone"}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </figure>
  );
}

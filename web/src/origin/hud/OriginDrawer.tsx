import { useEffect, useMemo, useState } from "react";
import { sim } from "../../sim/controller";
import { useCivStore } from "../../store";
import { formatInteger } from "../../ui/format";
import { Icon } from "../../ui/Icon";
import { densestTileOf, populationOf } from "../aggregate";
import { bodyTraits, cssColor, hueColor } from "../body";
import { ancestorsOf, inventionsAlong } from "../lineage";
import { diffRules, diffSummary } from "../ruleDiff";
import type { BodyTrait, OrganismDetail, OriginRule, SpeciesNode } from "../types";
import { speciesLabel, useOrigin, useSpeciesIndex } from "./hooks";
import { SpeciesSprite } from "./SpeciesSprite";

type OrganismTab = "rules" | "body" | "compare";
type RuleOrder = "program" | "fired";

function plural(count: number, noun: string): string {
  return `${formatInteger(count)} ${noun}${count === 1 ? "" : "s"}`;
}

function sizeWord(detail: OrganismDetail): string {
  const size = detail.body.find((trait) => trait.key === "size")?.value;
  if (size === undefined) return "";
  if (size < 60) return "tiny ";
  if (size < 140) return "";
  if (size < 210) return "large ";
  return "huge ";
}

function TraitBars({ traits }: { traits: BodyTrait[] }) {
  if (traits.length === 0) return <p className="empty">No body data.</p>;
  return (
    <ul className="origin-traits">
      {traits.map((trait) => (
        <li key={trait.key} className="origin-trait">
          <span className="origin-trait__label">{trait.label}</span>
          <span className="origin-trait__track" aria-hidden="true">
            <span className="origin-trait__fill" style={{ width: `${(trait.value / 255) * 100}%` }} />
          </span>
          <span className="origin-trait__value mono">{trait.value}</span>
        </li>
      ))}
    </ul>
  );
}

function RuleList({ rules, order }: { rules: OriginRule[]; order: RuleOrder }) {
  const numbered = rules.map((rule, index) => ({ rule, index }));
  if (order === "fired") numbered.sort((a, b) => b.rule.firedCount - a.rule.firedCount || a.index - b.index);
  if (rules.length === 0) return <p className="empty">This organism carries no rules: it only drifts and decays.</p>;
  return (
    <ol className="origin-rules">
      {numbered.map(({ rule, index }) => {
        const idle = rule.firedCount === 0;
        return (
          <li key={index} className={`origin-rule ${idle ? "origin-rule--idle" : ""}`}>
            <span className="origin-rule__index mono">{index + 1}</span>
            <span className="origin-rule__text">
              {rule.text}
              {rule.isNew && (
                <span className="origin-rule__new" title="This rule mutated from the parent's program">
                  new
                </span>
              )}
            </span>
            <span className="origin-rule__count mono" title={idle ? "Never fired in this lifetime" : `Fired ${rule.firedCount} times`}>
              {idle ? "never" : `${formatInteger(rule.firedCount)}×`}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function CompareTab({ detail, ancestors }: { detail: OrganismDetail; ancestors: SpeciesNode[] }) {
  const [ancestorId, setAncestorId] = useState<number | null>(ancestors[0]?.id ?? null);
  useEffect(() => {
    if (ancestorId === null || !ancestors.some((node) => node.id === ancestorId)) setAncestorId(ancestors[0]?.id ?? null);
  }, [ancestors, ancestorId]);
  const ancestor = ancestors.find((node) => node.id === ancestorId) ?? null;
  const texts = useMemo(() => detail.rules.map((rule) => rule.text), [detail.rules]);
  const lines = useMemo(() => (ancestor?.rules ? diffRules(ancestor.rules, texts) : null), [ancestor, texts]);
  if (ancestors.length === 0) {
    return <p className="empty">No recorded ancestor yet. Founders rise from the vents with no parent species.</p>;
  }
  const summary = lines ? diffSummary(lines) : null;
  return (
    <>
      <label className="origin-compare__pick">
        <span className="hud-overline">Compare with ancestor</span>
        <select className="input" value={ancestorId ?? ""} onChange={(event) => setAncestorId(Number(event.target.value))}>
          {ancestors.map((node, index) => (
            <option key={node.id} value={node.id}>
              {index === 0 ? "Parent: " : `${index + 1} back: `}
              {node.name} (born t{formatInteger(node.born)})
            </option>
          ))}
        </select>
      </label>
      {!lines ? (
        <p className="empty">The core sent no rule text for this ancestor's type genome.</p>
      ) : (
        <>
          <p className="hint">
            {plural(summary?.added ?? 0, "rule")} gained, {summary?.removed ?? 0} lost, {summary?.same ?? 0} kept.
          </p>
          <ol className="origin-diff">
            {lines.map((line, index) => (
              <li key={index} className={`origin-diff__line origin-diff__line--${line.op}`}>
                <span className="origin-diff__mark mono" aria-hidden="true">
                  {line.op === "added" ? "+" : line.op === "removed" ? "−" : " "}
                </span>
                <span className="visually-hidden">{line.op === "added" ? "Gained: " : line.op === "removed" ? "Lost: " : "Kept: "}</span>
                <span>{line.text}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  );
}

function OrganismPanel() {
  const detail = useOrigin((origin) => origin.detail);
  const lostTrack = useOrigin((origin) => origin.lostTrack);
  const index = useSpeciesIndex();
  const [tab, setTab] = useState<OrganismTab>("rules");
  const [order, setOrder] = useState<RuleOrder>("program");
  const ancestors = useMemo(() => (detail ? ancestorsOf(index, detail.species) : []), [index, detail]);

  if (!detail) {
    return (
      <div className="drawer__header">
        <p className="drawer__sentence" id="drawer-title">
          Reading this organism…
        </p>
        <div className="drawer__actions">
          <button type="button" className="hud-btn" onClick={() => sim.clearOrganism()}>
            <Icon name="close" size={14} />
            Close
          </button>
        </div>
      </div>
    );
  }
  const name = speciesLabel(index, detail.species, detail.speciesName);
  const fired = detail.rules.filter((rule) => rule.firedCount > 0).length;
  return (
    <>
      <header className="drawer__header">
        <div className="drawer__badges">
          <span className="badge badge--neutral mono">#{detail.id}</span>
          {lostTrack && (
            <span className="badge badge--watch" title="It moved away, died or divided. Click a cell on the map to follow one again.">
              Lost track
            </span>
          )}
          {detail.colonyMembers.length > 1 && <span className="badge badge--accent">Colony of {detail.colonyMembers.length}</span>}
        </div>
        <h2 className="drawer__sentence" id="drawer-title">
          A {sizeWord(detail)}cell of {name}, generation {formatInteger(detail.generation)}
        </h2>
        <p className="origin-facts">
          <span>
            Energy <span className="mono">{formatInteger(detail.energy)}</span>
          </span>
          <span>
            Age <span className="mono">{formatInteger(detail.age)}</span> ticks
          </span>
          <span>
            {fired} of {detail.rules.length} rules used
          </span>
        </p>
        <div className="drawer__actions">
          <button type="button" className="hud-btn" onClick={() => useCivStore.getState().focusSpecies(detail.species)}>
            <Icon name="tree" size={14} />
            Species card
          </button>
          <button type="button" className="hud-btn" onClick={() => sim.clearOrganism()}>
            <Icon name="close" size={14} />
            Close
          </button>
        </div>
      </header>
      <div className="drawer__tabs" role="tablist" aria-label="Organism">
        {(
          [
            ["rules", "Rules"],
            ["body", "Body"],
            ["compare", "Compare"],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" role="tab" className="drawer__tab" aria-selected={tab === key} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      <div className="drawer__body" role="tabpanel">
        {tab === "rules" && (
          <>
            <div className="origin-rules__head">
              <p className="hint">It reads its rules top to bottom; the first that holds fires. One action a tick.</p>
              <button
                type="button"
                className="hud-btn hud-btn--small"
                aria-pressed={order === "fired"}
                onClick={() => setOrder(order === "fired" ? "program" : "fired")}
                title="Show the rules it uses most first"
              >
                Most used first
              </button>
            </div>
            <RuleList rules={detail.rules} order={order} />
          </>
        )}
        {tab === "body" && <TraitBars traits={detail.body} />}
        {tab === "compare" && <CompareTab detail={detail} ancestors={ancestors} />}
      </div>
    </>
  );
}

function SpeciesCard({ species }: { species: number }) {
  const index = useSpeciesIndex();
  const node = index.get(species) ?? null;
  const population = useOrigin((origin) => (origin.frame ? populationOf(origin.frame.counts, species) : 0));
  const hasOrganism = useOrigin((origin) => origin.selection !== null);
  const inventions = useMemo(() => inventionsAlong(index, species), [index, species]);
  const ancestors = useMemo(() => ancestorsOf(index, species), [index, species]);
  const traits = useMemo(() => (node?.body ? bodyTraits(Array.from(node.body)) : []), [node]);
  const name = speciesLabel(index, species);
  const colour = node?.body ? cssColor(hueColor(node.body[1] ?? 0)) : "#a1a1aa";

  const showOnMap = () => {
    const state = useCivStore.getState();
    const frame = state.origin.frame;
    if (!frame) return;
    const tile = densestTileOf(frame, frame.count, species);
    if (tile) state.focusOn(tile.x, tile.y, true);
  };

  return (
    <>
      <header className="drawer__header">
        <div className="drawer__badges">
          <span className="badge badge--neutral">Species</span>
          {node?.extinct !== null && node?.extinct !== undefined ? (
            <span className="badge badge--bad">Extinct t{formatInteger(node.extinct)}</span>
          ) : (
            <span className="badge badge--good">Alive</span>
          )}
          <span className="origin-swatch" style={{ background: colour }} aria-hidden="true" />
        </div>
        <div className="origin-species-head">
          <SpeciesSprite body={node?.body ?? null} label={`Drawing of ${name}`} />
          <h2 className="drawer__sentence" id="drawer-title">
            {name}
          </h2>
        </div>
        <p className="origin-facts">
          <span>
            Now <span className="mono">{formatInteger(population)}</span>
          </span>
          <span>
            Peak <span className="mono">{formatInteger(Math.max(node?.peak ?? 0, population))}</span>
          </span>
          <span>
            Born <span className="mono">t{formatInteger(node?.born ?? 0)}</span>
          </span>
        </p>
        <div className="drawer__actions">
          <button type="button" className="hud-btn" onClick={showOnMap} disabled={population === 0}>
            <Icon name="target" size={14} />
            Show on map
          </button>
          {hasOrganism && (
            <button type="button" className="hud-btn" onClick={() => useCivStore.getState().focusSpecies(null)}>
              <Icon name="back" size={14} />
              Back to organism
            </button>
          )}
          <button
            type="button"
            className="hud-btn"
            onClick={() => {
              const state = useCivStore.getState();
              state.focusSpecies(null);
              if (state.origin.selection) sim.clearOrganism();
            }}
          >
            <Icon name="close" size={14} />
            Close
          </button>
        </div>
      </header>
      <div className="drawer__body">
        {!node && <p className="empty">This species is not in the tree yet; it appears once the core reports it.</p>}
        {ancestors.length > 0 && (
          <>
            <h3 className="drawer__section">Lineage</h3>
            <ol className="origin-lineage">
              {ancestors
                .slice()
                .reverse()
                .map((ancestor) => (
                  <li key={ancestor.id}>
                    <button type="button" className="link-button" onClick={() => useCivStore.getState().focusSpecies(ancestor.id)}>
                      {speciesLabel(index, ancestor.id)}
                    </button>
                  </li>
                ))}
              <li aria-current="true">{name}</li>
            </ol>
          </>
        )}
        <h3 className="drawer__section">Rules it invented</h3>
        {inventions.length === 0 ? (
          <p className="empty">No rule text for this lineage yet.</p>
        ) : (
          <ol className="origin-inventions">
            {inventions.map((entry) => (
              <li key={entry.species.id} className={entry.species.id === species ? "is-self" : undefined}>
                <span className="origin-inventions__when mono">t{formatInteger(entry.species.born)}</span>
                <span className="origin-inventions__who">{speciesLabel(index, entry.species.id)}</span>
                <ul>
                  {entry.rules.map((rule, ruleIndex) => (
                    <li key={ruleIndex}>{rule}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
        {node?.rules && (
          <>
            <h3 className="drawer__section">Type program</h3>
            <ol className="origin-rules">
              {node.rules.map((rule, ruleIndex) => (
                <li key={ruleIndex} className="origin-rule">
                  <span className="origin-rule__index mono">{ruleIndex + 1}</span>
                  <span className="origin-rule__text">{rule}</span>
                </li>
              ))}
            </ol>
          </>
        )}
        <h3 className="drawer__section">Body</h3>
        <TraitBars traits={traits} />
      </div>
    </>
  );
}

export function OriginDrawer() {
  const drawer = useOrigin((origin) => origin.drawer);
  const focus = useOrigin((origin) => origin.speciesFocus);
  if (drawer === null) return null;
  return (
    <aside className="drawer glass origin-drawer" aria-labelledby="drawer-title">
      {drawer === "species" && focus !== null ? <SpeciesCard species={focus} /> : <OrganismPanel />}
    </aside>
  );
}

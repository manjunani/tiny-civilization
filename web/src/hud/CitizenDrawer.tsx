import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ShareCardButton } from "../cards/ShareCardButton";
import { sim } from "../sim/controller";
import { POLICY_LABELS, POLICY_ORDER } from "../sim/scenarios";
import type { CitizenDetail, CitizenSummary, Personality, Skills } from "../sim/types";
import { useCivStore } from "../store";
import { FamilyTab, GeneChips, WhyLine } from "../story/ui/CitizenStory";
import { CitizenRealm } from "../realm/ui/CitizenRealm";
import { CitizenSaga } from "../saga/ui/CitizenSaga";
import { CraftLine, CrestBadge, HouseTab, RivalsSection } from "../lore/ui/CitizenLore";
import {
  citizenPosition,
  clampPercent,
  controllerLabel,
  genomeTraits,
  isAgentControlled,
  personalityPercent,
  ratingFor,
  warmthValue,
} from "../ui/format";
import { Icon } from "../ui/Icon";
import { BalanceBar, MagnitudeBar } from "../ui/Meter";
import { citizenSentence } from "./sentences";

type Tab = "life" | "ties" | "house" | "mind" | "family";

function useAfterPaint(key: number): boolean {
  const [readyFor, setReadyFor] = useState<number | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setReadyFor(key), 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (timer !== null) clearTimeout(timer);
    };
  }, [key]);
  return readyFor === key;
}
const TAB_LABELS: Record<Tab, string> = { life: "Life", ties: "Ties", house: "House", mind: "Mind", family: "Family" };
const TAB_ORDER: readonly Tab[] = ["life", "ties", "house", "mind", "family"];

const SKILL_ORDER: (keyof Skills)[] = [
  "gathering",
  "farming",
  "building",
  "woodcutting",
  "mining",
  "leadership",
  "research",
  "medicine",
  "trading",
  "teaching",
];
const PERSONALITY_ORDER: (keyof Personality)[] = ["sociability", "ambition", "curiosity", "aggression", "generosity"];
const RATING_WORDS = { good: "good", watch: "watch", bad: "low" } as const;

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function NeedBar({ label, value, goodness }: { label: string; value: number; goodness: number }) {
  const rating = ratingFor(goodness);
  return (
    <div className="need">
      <div className="need__head">
        <span>{label}</span>
        <span className="need__value mono">
          {Math.round(value)} <span className={`need__word need__word--${rating}`}>{RATING_WORDS[rating]}</span>
        </span>
      </div>
      <div className="need__track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}>
        <div className={`need__fill need__fill--${rating}`} style={{ width: `${clampPercent(value)}%` }} />
      </div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function LifeTab({ detail }: { detail: CitizenDetail }) {
  const memories = useMemo(() => detail.memories.slice().sort((a, b) => b.tick - a.tick), [detail.memories]);
  const position = citizenPosition(detail);
  return (
    <>
      <h3 className="drawer__section">Memories</h3>
      {memories.length === 0 ? (
        <p className="empty">No memories yet.</p>
      ) : (
        <ol className="memories">
          {memories.map((memory, index) => (
            <li key={`${memory.tick}-${index}`}>
              <span className="memories__kind">{memory.kind}</span>
              <span className="memories__text">{memory.text}</span>
              <span className="memories__tick mono">t{memory.tick}</span>
            </li>
          ))}
        </ol>
      )}
      <CitizenSaga detail={detail} />
      <CitizenRealm detail={detail} />
      <h3 className="drawer__section">Facts</h3>
      <dl className="facts">
        <Fact label="Sex">{detail.sex}</Fact>
        <Fact label="Home">{detail.home === null ? <em>none</em> : <span className="mono">#{detail.home}</span>}</Fact>
        <Fact label="Carrying">
          <span className="mono">
            F {detail.inventory.food} · W {detail.inventory.wood} · S {detail.inventory.stone}
          </span>
        </Fact>
        <Fact label="Control">{controllerLabel(detail.controller)}</Fact>
        <Fact label="Position">
          {position ? (
            <button type="button" className="link mono" onClick={() => useCivStore.getState().focusOn(position.x, position.y, true)}>
              {position.x}, {position.y}
            </button>
          ) : (
            <em>unknown</em>
          )}
        </Fact>
      </dl>
    </>
  );
}

function TiesTab({ detail }: { detail: CitizenDetail }) {
  const tick = useCivStore((state) => state.frame?.tick ?? 0);
  const names = useCivStore((state) => state.citizenNames);
  const relationships = useMemo(() => detail.relationships.slice().sort((a, b) => b.affinity - a.affinity), [detail.relationships]);
  const exiledUntil = typeof detail.exiled_until === "number" ? detail.exiled_until : null;
  const exiled = exiledUntil !== null && exiledUntil > tick;
  const lineage = detail.lineage ?? [];
  return (
    <>
      <h3 className="drawer__section">Relationships</h3>
      {relationships.length === 0 ? (
        <p className="empty">No relationships yet.</p>
      ) : (
        <ul className="relations">
          {relationships.map((relation) => (
            <li key={relation.id}>
              <button type="button" className="relations__name link" onClick={() => sim.select(relation.id)}>
                {relation.name}
              </button>
              <span className={`relations__affinity mono ${relation.affinity >= 0 ? "is-positive" : "is-negative"}`}>
                {relation.affinity > 0 ? `+${relation.affinity}` : relation.affinity}
                <span className="visually-hidden">{relation.affinity >= 0 ? " likes" : " dislikes"}</span>
              </span>
              <span className="relations__bar" aria-hidden="true">
                <span className={relation.affinity >= 0 ? "is-positive" : "is-negative"} style={{ width: `${Math.min(100, Math.abs(relation.affinity))}%` }} />
              </span>
            </li>
          ))}
        </ul>
      )}
      <RivalsSection detail={detail} />
      <h3 className="drawer__section">Society</h3>
      <dl className="facts">
        <Fact label="Faction">
          {detail.faction ? <span className={`badge ${detail.faction === "Prophet" ? "badge--accent" : "badge--watch"}`}>{detail.faction}</span> : <em>none</em>}
        </Fact>
        <Fact label="Grievance">
          <span className="mono">{typeof detail.grievance === "number" ? Math.round(detail.grievance) : 0}</span>
        </Fact>
        <Fact label="Exile">
          {exiled ? (
            <span className="badge badge--bad">
              until t{exiledUntil} ({exiledUntil - tick} left)
            </span>
          ) : (
            "Free to stay"
          )}
        </Fact>
        <Fact label="Lineage">
          {lineage.length === 0 ? (
            <em>first of their line</em>
          ) : (
            <span className="lineage">
              {lineage.map((ancestor) => (
                <button key={ancestor} type="button" className="link" onClick={() => sim.select(ancestor)}>
                  {names[ancestor] ?? `#${ancestor}`}
                </button>
              ))}
            </span>
          )}
        </Fact>
        <CraftLine detail={detail} />
      </dl>
    </>
  );
}

function MindTab({ detail }: { detail: CitizenDetail }) {
  const genome = detail.genome;
  return (
    <>
      <h3 className="drawer__section">Genes</h3>
      <GeneChips detail={detail} />
      <h3 className="drawer__section">Skills</h3>
      <div className="meters meters--two">
        {SKILL_ORDER.map((skill) => (
          <MagnitudeBar key={skill} label={capitalize(skill)} value={detail.skills[skill] ?? 0} />
        ))}
      </div>
      <h3 className="drawer__section">Personality</h3>
      <div className="meters meters--two">
        {PERSONALITY_ORDER.map((trait) => (
          <MagnitudeBar key={trait} label={capitalize(trait)} value={personalityPercent(detail.personality[trait] ?? 0)} />
        ))}
      </div>
      {genome && (
        <>
          <h3 className="drawer__section">Genome</h3>
          <p className="hint">Inherited from both parents with small mutations; selection keeps what survives.</p>
          <div className="meters meters--two">
            {genomeTraits(genome).map((trait) => (
              <MagnitudeBar key={trait.name} label={capitalize(trait.name)} value={personalityPercent(trait.value)} />
            ))}
          </div>
          <h3 className="drawer__section">Policy weights</h3>
          <div className="meters">
            {POLICY_ORDER.map((name) => {
              const [low, high] = POLICY_LABELS[name];
              return <BalanceBar key={name} low={low} high={high} value={genome.weights?.[name] ?? 0.5} />;
            })}
          </div>
        </>
      )}
    </>
  );
}

function Needs({ source }: { source: CitizenDetail | CitizenSummary }) {
  const warmth = "personality" in source ? warmthValue(source) : null;
  return (
    <div className="needs">
      <NeedBar label="Health" value={source.health} goodness={source.health} />
      <NeedBar label="Energy" value={source.energy} goodness={source.energy} />
      <NeedBar label="Fed" value={100 - source.hunger} goodness={100 - source.hunger} />
      {warmth !== null && <NeedBar label="Warmth" value={warmth} goodness={warmth} />}
    </div>
  );
}

export function CitizenDrawer({ selectedId }: { selectedId: number }) {
  const detail = useCivStore((state) => (state.detail && state.detail.id === selectedId ? state.detail : null));
  const summary = useCivStore((state) => state.frame?.citizens.find((citizen) => citizen.id === selectedId));
  const name = useCivStore((state) => state.citizenNames[selectedId]);
  const following = useCivStore((state) => state.following);
  const settlementId = detail?.settlement ?? summary?.settlement ?? null;
  const settlement = useCivStore((state) =>
    settlementId === null ? undefined : state.frame?.settlements.find((entry) => entry.id === settlementId),
  );
  const [tab, setTab] = useState<Tab>("life");
  const painted = useAfterPaint(selectedId);
  const houseId = useCivStore((state) => (state.detail?.id === selectedId ? state.detail.house : null) ?? summary?.house ?? null);
  const houseName = useCivStore((state) => {
    const fromDetail = state.detail?.id === selectedId ? state.detail.house_name : null;
    if (fromDetail) return fromDetail;
    return houseId === null ? null : (state.frame?.houses?.find((house) => house.id === houseId)?.name ?? null);
  });

  const displayName = detail?.name ?? summary?.name ?? name ?? `Citizen #${selectedId}`;
  const source = detail ?? summary;
  const isAgent = (detail ? isAgentControlled(detail) : false) || (summary?.agent ?? false);
  const sentence = source
    ? citizenSentence({
        name: displayName,
        age: source.age,
        occupation: source.occupation,
        goal: source.goal,
        settlementName: settlement?.name ?? null,
        isLeader: settlement?.leader === selectedId,
        alive: detail?.alive ?? true,
      })
    : `${displayName} is no longer in the world.`;

  return (
    <>
      <header className="drawer__header">
        <div className="drawer__badges">
          <span className="hud-overline">Citizen #{selectedId}</span>
          {isAgent && <span className="hud-badge hud-badge--accent">Outside agent</span>}
          {(detail?.infected || summary?.sick) && <span className="hud-badge hud-badge--bad">{summary?.sick ? "Sick" : "Infected"}</span>}
          {houseId !== null && houseName && (
            <span className="hud-badge">
              <CrestBadge houseId={houseId} />
              {houseName}
            </span>
          )}
        </div>
        <h2 id="drawer-title" className="drawer__sentence">
          {sentence}
        </h2>
        {summary && painted && <WhyLine citizen={selectedId} />}
        <div className="drawer__actions">
          <button
            type="button"
            className="hud-btn"
            aria-pressed={following}
            data-selected={following}
            disabled={!summary}
            onClick={() => useCivStore.getState().setFollowing(!following)}
            title="Keep the camera on this citizen (F)"
          >
            <Icon name="target" size={14} />
            {following ? "Following" : "Follow"}
          </button>
          <ShareCardButton request={{ kind: "citizen", id: selectedId }} />
          <button type="button" className="hud-btn" onClick={() => sim.select(null)} title="Close (Esc)">
            <Icon name="close" size={14} />
            Close
          </button>
        </div>
        {source && <Needs source={source} />}
      </header>
      <div className="drawer__tabs" role="tablist" aria-label="Citizen details">
        {TAB_ORDER.map((entry) => (
          <button
            key={entry}
            type="button"
            role="tab"
            id={`drawer-tab-${entry}`}
            aria-selected={tab === entry}
            aria-controls="drawer-panel"
            className="drawer__tab"
            onClick={() => setTab(entry)}
          >
            {TAB_LABELS[entry]}
          </button>
        ))}
      </div>
      <div className="drawer__body" role="tabpanel" id="drawer-panel" aria-labelledby={`drawer-tab-${tab}`}>
        {detail && painted ? (
          tab === "life" ? (
            <LifeTab detail={detail} />
          ) : tab === "ties" ? (
            <TiesTab detail={detail} />
          ) : tab === "family" ? (
            <FamilyTab detail={detail} />
          ) : tab === "house" ? (
            <HouseTab detail={detail} />
          ) : (
            <MindTab detail={detail} />
          )
        ) : (
          <p className="empty">{summary ? "Reading their story…" : "This citizen is no longer in the world."}</p>
        )}
      </div>
    </>
  );
}

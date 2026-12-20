import { ShareCardButton } from "../cards/ShareCardButton";
import { sim } from "../sim/controller";
import type { Settlement, SettlementRelation } from "../sim/types";
import { useCivStore } from "../store";
import { formatInteger, splitWords } from "../ui/format";
import { Icon } from "../ui/Icon";
import { MagnitudeBar } from "../ui/Meter";
import { SettlementLore, TabooNotice } from "../lore/ui/SettlementLore";
import { cultureLines } from "./settlementWords";
import { SettlementRealm } from "../realm/ui/SettlementRealm";
import { SettlementSaga } from "../saga/ui/SettlementSaga";

export function relationWord(value: number): { word: string; tone: "good" | "watch" | "bad" } {
  if (value <= -40) return { word: "raiding", tone: "bad" };
  if (value <= -10) return { word: "hostile", tone: "bad" };
  if (value >= 40) return { word: "truce", tone: "good" };
  if (value >= 10) return { word: "friendly", tone: "good" };
  return { word: "neutral", tone: "watch" };
}

function RelationItem({ relation }: { relation: SettlementRelation }) {
  const other = useCivStore((state) => state.frame?.settlements.find((entry) => entry.id === relation.id));
  const { word, tone } = relationWord(relation.value);
  return (
    <li className="settlement-relation">
      <button
        type="button"
        className="link"
        disabled={!other}
        onClick={() => {
          if (!other) return;
          useCivStore.getState().selectSettlement(other.id);
          useCivStore.getState().focusOn(other.x, other.y, true);
        }}
      >
        {other?.name ?? `#${relation.id} (gone)`}
      </button>
      <span className={`mono relations__affinity ${relation.value >= 0 ? "is-positive" : "is-negative"}`}>
        {relation.value > 0 ? `+${relation.value}` : relation.value}
      </span>
      <span className={`hud-badge hud-badge--${tone}`}>{word}</span>
    </li>
  );
}

function settlementSentence(settlement: Settlement, leaderName: string | null, parentName: string | null): string {
  const people = `${settlement.population} ${settlement.population === 1 ? "person" : "people"}`;
  const led = leaderName ? `, led by ${leaderName}` : ", with no leader yet";
  const origin = parentName ? `, founded from ${parentName}` : "";
  return `${settlement.name}, ${people}${led}${origin}`;
}

export function SettlementCard({ settlementId }: { settlementId: number }) {
  const settlement = useCivStore((state) => state.frame?.settlements.find((entry) => entry.id === settlementId));
  const leaderName = useCivStore((state) => {
    const leader = state.frame?.settlements.find((entry) => entry.id === settlementId)?.leader ?? null;
    return leader === null ? null : (state.citizenNames[leader] ?? `#${leader}`);
  });
  const parentName = useCivStore((state) => {
    const parent = state.frame?.settlements.find((entry) => entry.id === settlementId)?.parent ?? null;
    return parent === null ? null : (state.frame?.settlements.find((entry) => entry.id === parent)?.name ?? null);
  });
  const close = () => useCivStore.getState().selectSettlement(null);

  if (!settlement) {
    return (
      <header className="drawer__header">
        <h2 id="drawer-title" className="drawer__sentence">
          This settlement is gone.
        </h2>
        <div className="drawer__actions">
          <button type="button" className="hud-btn" onClick={close}>
            <Icon name="close" size={14} />
            Close
          </button>
        </div>
      </header>
    );
  }

  const { prophets, contrarians } = settlement.factions;
  const factionTotal = prophets + contrarians;
  const prophetShare = factionTotal === 0 ? 0 : (prophets / factionTotal) * 100;
  const way = cultureLines(settlement);

  return (
    <>
      <header className="drawer__header">
        <div className="drawer__badges">
          <span className="hud-overline">Settlement</span>
          {settlement.rule && <span className="hud-badge">{splitWords(settlement.rule)}</span>}
        </div>
        <h2 id="drawer-title" className="drawer__sentence">
          {settlementSentence(settlement, leaderName, parentName)}
        </h2>
        <div className="drawer__actions">
          <button type="button" className="hud-btn" onClick={() => useCivStore.getState().focusOn(settlement.x, settlement.y, true)}>
            <Icon name="target" size={14} />
            Go there
          </button>
          {settlement.leader !== null && (
            <button type="button" className="hud-btn" onClick={() => sim.select(settlement.leader)}>
              <Icon name="person" size={14} />
              Leader
            </button>
          )}
          <ShareCardButton request={{ kind: "settlement", id: settlement.id }} />
          <button type="button" className="hud-btn" onClick={close} title="Close (Esc)">
            <Icon name="close" size={14} />
            Close
          </button>
        </div>
        <dl className="stock">
          <div>
            <dt>Food</dt>
            <dd className="mono">{formatInteger(settlement.food)}</dd>
          </div>
          <div>
            <dt>Wood</dt>
            <dd className="mono">{formatInteger(settlement.wood)}</dd>
          </div>
          <div>
            <dt>Stone</dt>
            <dd className="mono">{formatInteger(settlement.stone)}</dd>
          </div>
          <div>
            <dt>Records</dt>
            <dd className="mono">{formatInteger(settlement.records)}</dd>
          </div>
        </dl>
      </header>
      <div className="drawer__body">
        <MagnitudeBar label="Awareness" value={settlement.awareness} />
        <h3 className="drawer__section">Factions</h3>
        <p className="hint">
          {prophets} prophets · {contrarians} contrarians
        </p>
        {factionTotal > 0 && (
          <div className="factions__split" role="img" aria-label={`${Math.round(prophetShare)}% prophets, ${Math.round(100 - prophetShare)}% contrarians`}>
            <span className="factions__prophets" style={{ width: `${prophetShare}%` }} />
            <span className="factions__contrarians" style={{ width: `${100 - prophetShare}%` }} />
          </div>
        )}
        <h3 className="drawer__section">Way of life</h3>
        <TabooNotice settlement={settlement} />
        {way.length > 0 ? (
          <ul className="way-of-life">
            {way.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : (
          <p className="empty">No customs recorded yet.</p>
        )}
        {settlement.library.length > 0 && (
          <>
            <h3 className="drawer__section">Library</h3>
            <p className="hint">{settlement.library.join(", ")}</p>
          </>
        )}
        <SettlementLore settlement={settlement} />
        <SettlementRealm settlement={settlement} />
        <SettlementSaga settlement={settlement} />
        <h3 className="drawer__section">Relations</h3>
        {settlement.relations.length === 0 ? (
          <p className="empty">No contact with other settlements.</p>
        ) : (
          <ul className="settlement-relations">
            {settlement.relations
              .slice()
              .sort((a, b) => a.value - b.value)
              .map((relation) => (
                <RelationItem key={relation.id} relation={relation} />
              ))}
          </ul>
        )}
      </div>
    </>
  );
}

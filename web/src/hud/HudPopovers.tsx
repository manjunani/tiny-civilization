import { useMemo } from "react";
import { BUILDING_STYLES, CARAVAN_COLOR, CRADLE_COLOR, DROUGHT_COLOR, FIRE_COLOR, FLOOD_COLOR, HERD_MUTED, OCCUPATION_COLORS, PILGRIM_COLOR, ROAD_COLOR, SICK_COLOR, hexColor } from "../map/palette";
import "../realm/realm.css";
import { OCCUPATIONS } from "../sim/types";
import { useCivStore, type HistorySample } from "../store";
import { GeneOverlayControl } from "../story/ui/GeneOverlay";
import { DirectivesPanel } from "../ui/DirectivesPanel";
import { formatInteger } from "../ui/format";
import { InfluenceToolbar } from "../ui/InfluenceToolbar";
import { NetPanel } from "../ui/NetPanel";
import { Sparkline } from "../ui/Sparkline";
import { useThrottledCiv } from "../sim/useThrottled";

const foodOf = (sample: HistorySample) => sample.food;
const housesOf = (sample: HistorySample) => sample.houses;
const settlementsOf = (sample: HistorySample) => sample.settlements;

export function StatsPopover() {
  const history = useCivStore((state) => state.history);
  const births = useCivStore((state) => state.frame?.stats.births ?? 0);
  const deaths = useCivStore((state) => state.frame?.stats.deaths ?? 0);
  return (
    <div className="hud-popover hud-popover--stats glass" role="dialog" aria-label="World history">
      <div className="spark-grid">
        <div>
          <h3 className="hud-overline">Population</h3>
          <Sparkline samples={history} />
          <p className="hint">
            {formatInteger(births)} births · {formatInteger(deaths)} deaths
          </p>
        </div>
        <div>
          <h3 className="hud-overline">Food in store</h3>
          <Sparkline samples={history} value={foodOf} label="Food" />
        </div>
        <div>
          <h3 className="hud-overline">Houses</h3>
          <Sparkline samples={history} value={housesOf} label="Houses" />
        </div>
        <div>
          <h3 className="hud-overline">Settlements</h3>
          <Sparkline samples={history} value={settlementsOf} label="Settlements" />
        </div>
      </div>
    </div>
  );
}

export function SettlementsPopover() {
  const settlements = useThrottledCiv((state) => state.frame?.settlements);
  const relationsOverlay = useCivStore((state) => state.relationsOverlay);
  const sorted = useMemo(() => (settlements ?? []).slice().sort((a, b) => b.population - a.population), [settlements]);
  return (
    <div className="hud-popover hud-popover--settlements glass" role="dialog" aria-label="Settlements">
      <header className="hud-popover__head">
        <h3 className="hud-overline">Settlements</h3>
        <button
          type="button"
          className="hud-btn hud-btn--small"
          aria-pressed={relationsOverlay}
          data-selected={relationsOverlay}
          onClick={() => useCivStore.getState().setRelationsOverlay(!relationsOverlay)}
          title="Tint the map by relations: red raids and hostility, green truces and friendship"
        >
          Relations map
        </button>
      </header>
      {sorted.length === 0 ? (
        <p className="empty">No settlements yet. Three houses close together found one.</p>
      ) : (
        <ul className="settlement-list">
          {sorted.map((settlement) => (
            <li key={settlement.id}>
              <button
                type="button"
                className="settlement-list__item"
                onClick={() => {
                  const state = useCivStore.getState();
                  state.selectSettlement(settlement.id);
                  state.focusOn(settlement.x, settlement.y, true);
                  state.setHudPanel(null);
                }}
              >
                <span className="settlement-list__name">{settlement.name}</span>
                <span className="mono">{settlement.population}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PowersPopover() {
  return (
    <div className="hud-popover hud-popover--powers glass" role="dialog" aria-label="Powers">
      <InfluenceToolbar />
      <DirectivesPanel />
    </div>
  );
}

export function NetPopover() {
  return (
    <div className="hud-popover hud-popover--net glass" role="dialog" aria-label="The Net">
      <NetPanel />
    </div>
  );
}

const REALM_LEGEND: readonly { label: string; color: number; shape?: "road" | "round" }[] = [
  { label: "Temple", color: BUILDING_STYLES.Temple.roof },
  { label: "Market", color: BUILDING_STYLES.Market.roof },
  { label: "Worn road", color: ROAD_COLOR, shape: "road" },
  { label: "Caravan", color: CARAVAN_COLOR, shape: "round" },
  { label: "Pilgrims", color: PILGRIM_COLOR, shape: "round" },
  { label: "Sick", color: SICK_COLOR, shape: "round" },
  { label: "Drought", color: DROUGHT_COLOR },
  { label: "Flood", color: FLOOD_COLOR },
  { label: "Wildfire", color: FIRE_COLOR },
  { label: "Far people", color: CRADLE_COLOR, shape: "round" },
];

export function LegendPanel() {
  return (
    <div className="legend-panel glass" role="dialog" aria-label="Legend">
      <h3 className="hud-overline">People</h3>
      <ul className="legend-panel__items">
        {OCCUPATIONS.map((occupation) => (
          <li key={occupation}>
            <span className="legend-dot" style={{ background: hexColor(OCCUPATION_COLORS[occupation]) }} />
            {occupation}
          </li>
        ))}
        <li>
          <span className="legend-dot legend-dot--agent" />
          Outside agent
        </li>
      </ul>
      <h3 className="hud-overline">Map</h3>
      <ul className="legend-panel__items">
        <li>
          <span className="legend-line legend-line--river" />
          River
        </li>
        <li>
          <span className="legend-line legend-line--trade" />
          Trade route
        </li>
        <li>
          <span className="legend-line legend-line--relay" />
          Relay beam
        </li>
        <li>
          <span className="legend-swatch legend-swatch--veil" />
          Not yet explored
        </li>
      </ul>
      <h3 className="hud-overline">Realm</h3>
      <ul className="legend-panel__items">
        <li>
          <svg className="legend-herd" viewBox="0 0 32 32" width="14" height="14" aria-hidden="true">
            <path d="M13 15 9 9 5 7M9 9 8 4M19 15l4-6 4-2M23 9l1-5" fill="none" stroke={hexColor(HERD_MUTED.Reindeer)} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <ellipse cx="16" cy="20" rx="5" ry="7.5" fill={hexColor(HERD_MUTED.Reindeer)} />
          </svg>
          Wild herd (animals, not people)
        </li>
        {REALM_LEGEND.map((entry) => (
          <li key={entry.label}>
            <span className={`legend-glyph ${entry.shape ? `legend-glyph--${entry.shape}` : ""}`} style={{ background: hexColor(entry.color) }} />
            {entry.label}
          </li>
        ))}
      </ul>
      <GeneOverlayControl />
    </div>
  );
}

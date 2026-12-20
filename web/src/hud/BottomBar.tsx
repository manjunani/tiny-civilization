import { useMemo } from "react";
import { BUILDING_STYLES, CARAVAN_COLOR, CRADLE_COLOR, DROUGHT_COLOR, FIRE_COLOR, FLOOD_COLOR, HERD_COLOR, OCCUPATION_COLORS, PILGRIM_COLOR, ROAD_COLOR, SICK_COLOR, hexColor } from "../map/palette";
import "../realm/realm.css";
import { OCCUPATIONS } from "../sim/types";
import { useCivStore, type HistorySample, type HudPanel } from "../store";
import { GeneOverlayControl } from "../story/ui/GeneOverlay";
import { SignalPopover, useBoxHasSpoken } from "../story/ui/SignalPanel";
import { DirectivesPanel } from "../ui/DirectivesPanel";
import { formatInteger } from "../ui/format";
import { Icon, type IconName } from "../ui/Icon";
import { InfluenceToolbar } from "../ui/InfluenceToolbar";
import { NetPanel } from "../ui/NetPanel";
import { Sparkline } from "../ui/Sparkline";
import { PanelHost } from "../studio/PanelHost";

function ChipButton({
  icon,
  label,
  value,
  panel,
}: {
  icon: IconName;
  label: string;
  value: string;
  panel: Exclude<HudPanel, null>;
}) {
  const open = useCivStore((state) => state.hudPanel === panel);
  const toggle = useCivStore((state) => state.toggleHudPanel);
  return (
    <button type="button" className="stat-chip" aria-expanded={open} aria-haspopup="dialog" onClick={() => toggle(panel)} title={`${label}: show history`}>
      <Icon name={icon} size={15} />
      <span className="stat-chip__value mono">{value}</span>
      <span className="stat-chip__label">{label}</span>
    </button>
  );
}

const foodOf = (sample: HistorySample) => sample.food;
const housesOf = (sample: HistorySample) => sample.houses;
const settlementsOf = (sample: HistorySample) => sample.settlements;

function StatsPopover() {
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

function SettlementsPopover() {
  const settlements = useCivStore((state) => state.frame?.settlements);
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

function PowersPopover() {
  return (
    <div className="hud-popover hud-popover--powers glass" role="dialog" aria-label="Powers">
      <InfluenceToolbar />
      <DirectivesPanel />
    </div>
  );
}

function NetPopover() {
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
  { label: "Herd", color: HERD_COLOR, shape: "round" },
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

function ToolButton({ icon, label, panel, disabled }: { icon: IconName; label: string; panel: Exclude<HudPanel, null>; disabled?: boolean }) {
  const open = useCivStore((state) => state.hudPanel === panel);
  const toggle = useCivStore((state) => state.toggleHudPanel);
  return (
    <button type="button" className="hud-tool" aria-expanded={open} disabled={disabled} onClick={() => toggle(panel)}>
      <Icon name={icon} size={16} />
      <span>{label}</span>
    </button>
  );
}

export function BottomBar() {
  const population = useCivStore((state) => state.frame?.stats.population);
  const food = useCivStore((state) => state.frame?.stats.food_total);
  const houses = useCivStore((state) => state.frame?.stats.houses);
  const settlements = useCivStore((state) => state.frame?.settlements.length);
  const panel = useCivStore((state) => state.hudPanel);
  const mode = useCivStore((state) => state.mode);
  const worldMode = useCivStore((state) => state.frame?.stats.mode ?? state.worldSettings.mode);
  const ready = useCivStore((state) => state.connection === "ready");
  const tool = useCivStore((state) => state.tool);
  const logOpen = useCivStore((state) => state.logOpen);
  const boxSpoke = useBoxHasSpoken();
  const powers = mode === "local" && worldMode === "Directive";
  const value = (n: number | undefined) => (n === undefined ? "–" : formatInteger(n));

  return (
    <>
      <div className="bottom-left">
        <div className="stat-chips glass" role="group" aria-label="World at a glance">
          <ChipButton icon="people" label="people" value={value(population)} panel="stats" />
          <ChipButton icon="grain" label="food" value={value(food)} panel="stats" />
          <ChipButton icon="home" label="houses" value={value(houses)} panel="stats" />
          <ChipButton icon="flag" label="settlements" value={value(settlements)} panel="settlements" />
        </div>
        {panel === "stats" && <StatsPopover />}
        {panel === "settlements" && <SettlementsPopover />}
      </div>
      <div className="bottom-right">
        {panel === "powers" && powers && <PowersPopover />}
        {panel === "net" && <NetPopover />}
        {panel === "legend" && <LegendPanel />}
        {panel === "signal" && boxSpoke && <SignalPopover />}
        <PanelHost />
        {tool && (
          <div className="tool-hint glass" role="status">
            Click the map to use the tool. <kbd>Esc</kbd> cancels.
          </div>
        )}
        <div className="hud-tools glass" role="toolbar" aria-label="Tools">
          {powers && <ToolButton icon="wand" label="Powers" panel="powers" disabled={!ready} />}
          <ToolButton icon="globe" label="The Net" panel="net" />
          {boxSpoke && <ToolButton icon="bolt" label="Signal" panel="signal" />}
          <ToolButton icon="live" label="Studio" panel="studio" />
          <ToolButton icon="people" label="Lives" panel="lives" />
          <ToolButton icon="flag" label="Memorial" panel="memorial" />
          <ToolButton icon="star" label="Toybox" panel="toybox" />
          <ToolButton icon="layers" label="Legend" panel="legend" />
          <button type="button" className="hud-tool" aria-expanded={logOpen} onClick={() => useCivStore.getState().setLogOpen(!logOpen)} title="Event log (L)">
            <Icon name="list" size={16} />
            <span>Log</span>
          </button>
          <button type="button" className="hud-tool" disabled={!ready && mode === "local"} onClick={() => useCivStore.getState().setStoryOpen(true)} title="Story & Analysis: chronicle, decisions, genes, charts and the AI historian">
            <Icon name="list" size={16} />
            <span>Story</span>
          </button>
          <button type="button" className="hud-tool hud-tool--hide" onClick={() => useCivStore.getState().setHudHidden(true)} title="Hide all controls (H)">
            <Icon name="fit" size={16} />
            <span>Hide</span>
          </button>
          {mode === "local" && (
            <button type="button" className="hud-tool" disabled={!ready} onClick={() => useCivStore.getState().setLabOpen(true)} title="Seed tournament and fork-and-compare">
              <Icon name="flask" size={16} />
              <span>Lab</span>
            </button>
          )}
        </div>
      </div>
    </>
  );
}

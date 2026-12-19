import { sim } from "../../sim/controller";
import { useCivStore } from "../../store";
import { formatInteger } from "../../ui/format";
import { Icon, type IconName } from "../../ui/Icon";
import type { OriginPanel } from "../slice";
import { FIELD_KINDS, type FieldKind } from "../types";
import { useOrigin } from "./hooks";

const FIELD_TEXT: Record<FieldKind, { title: string; text: string; swatch: string }> = {
  light: { title: "Light", text: "Sunlight by latitude, season and shallows; split among the cells that feed on it.", swatch: "#fde047" },
  chemistry: { title: "Chemistry", text: "Food that seeps from vents in deep water.", swatch: "#2dd4bf" },
  detritus: { title: "Detritus", text: "What the dead leave behind, for mouths to eat.", swatch: "#c2854a" },
};

function compact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 10_000) return `${Math.round(value / 1000)}k`;
  return formatInteger(value);
}

function Chip({ icon, value, label, title }: { icon: IconName; value: string; label: string; title: string }) {
  return (
    <span className="stat-chip origin-chip" title={title}>
      <Icon name={icon} size={15} />
      <span className="stat-chip__value mono">{value}</span>
      <span className="stat-chip__label">{label}</span>
    </span>
  );
}

function ToolButton({ icon, label, panel, title }: { icon: IconName; label: string; panel: Exclude<OriginPanel, null>; title: string }) {
  const open = useOrigin((origin) => origin.panel === panel);
  return (
    <button type="button" className="hud-tool" aria-expanded={open} onClick={() => useCivStore.getState().toggleOriginPanel(panel)} title={title}>
      <Icon name={icon} size={16} />
      <span>{label}</span>
    </button>
  );
}

function FieldsPopover() {
  const kind = useOrigin((origin) => origin.fieldKind);
  return (
    <div className="hud-popover glass origin-fields" role="dialog" aria-label="Field overlays">
      <h3 className="hud-overline">Field overlay</h3>
      <div className="origin-fields__list" role="radiogroup" aria-label="Field overlay">
        <button type="button" role="radio" aria-checked={kind === null} className="origin-field" data-selected={kind === null} onClick={() => sim.setOriginFields(null)}>
          <span className="origin-field__swatch origin-field__swatch--off" aria-hidden="true" />
          <span className="origin-field__text">
            <strong>Off</strong>
            <small>Only the living.</small>
          </span>
        </button>
        {FIELD_KINDS.map((entry) => (
          <button
            key={entry}
            type="button"
            role="radio"
            aria-checked={kind === entry}
            className="origin-field"
            data-selected={kind === entry}
            onClick={() => sim.setOriginFields(entry)}
          >
            <span className="origin-field__swatch" style={{ background: FIELD_TEXT[entry].swatch }} aria-hidden="true" />
            <span className="origin-field__text">
              <strong>{FIELD_TEXT[entry].title}</strong>
              <small>{FIELD_TEXT[entry].text}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function LogPopover() {
  const events = useOrigin((origin) => origin.events);
  const recent = events.slice(-60).reverse();
  return (
    <div className="hud-popover glass origin-log" role="dialog" aria-label="Origin events">
      <h3 className="hud-overline">What happened</h3>
      {recent.length === 0 ? (
        <p className="empty">Nothing notable yet. Origin events and milestones appear here.</p>
      ) : (
        <ol className="origin-log__list">
          {recent.map((event, index) => (
            <li key={`${event.tick}-${index}`}>
              <span className="mono origin-log__tick">t{formatInteger(event.tick)}</span>
              <span>{event.text}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function LegendPopover() {
  return (
    <div className="hud-popover glass origin-legend" role="dialog" aria-label="Legend">
      <h3 className="hud-overline">Reading the ocean</h3>
      <ul className="legend-panel__items">
        <li>
          <span className="origin-legend__bloom" aria-hidden="true" />
          Far away: a glow per tile in the colour of its most common species
        </li>
        <li>
          <span className="legend-dot" style={{ background: "#7dd3fc" }} aria-hidden="true" />
          Closer: one dot per organism, coloured by pigment
        </li>
        <li>
          <span className="origin-legend__cell" aria-hidden="true" />
          Up close: bodies drawn from their genes (spikes, flagella, eyes)
        </li>
        <li>
          <span className="legend-line origin-legend__bond" aria-hidden="true" />
          Bond between cells of one colony
        </li>
        <li>
          <span className="origin-legend__ring origin-legend__ring--signal" aria-hidden="true" />
          Sending a signal
        </li>
        <li>
          <span className="origin-legend__ring origin-legend__ring--mating" aria-hidden="true" />
          Mating
        </li>
      </ul>
      <p className="hint">Click any organism to read the rules it lives by.</p>
    </div>
  );
}

export function OriginBottomBar() {
  const stats = useOrigin((origin) => origin.frame?.tail.stats ?? null);
  const panel = useOrigin((origin) => origin.panel);
  const value = (n: number | undefined) => (n === undefined ? "–" : compact(n));
  return (
    <>
      <div className="bottom-left">
        <div className="stat-chips glass" role="group" aria-label="Life at a glance">
          <Chip icon="people" value={value(stats?.organisms)} label="organisms" title="Organisms alive now" />
          <Chip
            icon="tree"
            value={value(stats?.species_alive)}
            label="species"
            title={stats ? `${formatInteger(stats.species_alive)} species alive of ${formatInteger(stats.species_total)} ever` : "Species alive"}
          />
          <Chip icon="target" value={value(stats?.colonies)} label="colonies" title="Groups of bonded cells sharing energy" />
          <Chip icon="grain" value={value(stats?.biomass)} label="biomass" title="Matter held in living bodies" />
          <Chip icon="bolt" value={value(stats?.max_generation)} label="max gen" title="The longest line of divisions so far" />
        </div>
      </div>
      <div className="bottom-right">
        {panel === "fields" && <FieldsPopover />}
        {panel === "log" && <LogPopover />}
        {panel === "legend" && <LegendPopover />}
        <div className="hud-tools glass" role="toolbar" aria-label="Tools">
          <ToolButton icon="tree" label="Tree of life" panel="tree" title="Every lineage over time" />
          <ToolButton icon="layers" label="Fields" panel="fields" title="Light, chemistry and detritus overlays" />
          <ToolButton icon="info" label="Legend" panel="legend" title="What the marks mean" />
          <ToolButton icon="list" label="Log" panel="log" title="Origin events and milestones" />
        </div>
      </div>
    </>
  );
}

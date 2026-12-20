import { Suspense } from "react";
import { preloadable } from "../ui/preloadable";
import "../realm/realm.css";
import { useCivStore, type HudPanel } from "../store";
import { SignalPopover, useBoxHasSpoken } from "../story/ui/SignalPanel";
import { formatInteger } from "../ui/format";
import { Icon, type IconName } from "../ui/Icon";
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

const StatsPopover = preloadable(() => import("./HudPopovers").then((module) => module.StatsPopover));
const SettlementsPopover = preloadable(() => import("./HudPopovers").then((module) => module.SettlementsPopover));
const PowersPopover = preloadable(() => import("./HudPopovers").then((module) => module.PowersPopover));
const NetPopover = preloadable(() => import("./HudPopovers").then((module) => module.NetPopover));
const LegendPanel = preloadable(() => import("./HudPopovers").then((module) => module.LegendPanel));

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
        <Suspense fallback={null}>
          {panel === "stats" && <StatsPopover />}
          {panel === "settlements" && <SettlementsPopover />}
        </Suspense>
      </div>
      <div className="bottom-right">
        <Suspense fallback={null}>
          {panel === "powers" && powers && <PowersPopover />}
          {panel === "net" && <NetPopover />}
          {panel === "legend" && <LegendPanel />}
        </Suspense>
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

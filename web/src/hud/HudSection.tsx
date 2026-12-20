import type { ReactNode } from "react";
import { useCivStore, type HudSection as HudSectionName } from "../store";
import { useCompact } from "./useCompact";

export function useSectionCollapsed(section: HudSectionName): boolean {
  const compact = useCompact();
  return useCivStore((state) => state.collapsed[section] ?? compact);
}

export function HudSection({ section, label, className, children }: { section: HudSectionName; label: string; className: string; children: ReactNode }) {
  const collapsed = useSectionCollapsed(section);
  const compact = useCompact();
  const toggle = () => {
    const state = useCivStore.getState();
    const current = state.collapsed[section] ?? compact;
    useCivStore.setState({ collapsed: { ...state.collapsed, [section]: !current } });
  };
  return (
    <div className={`${className} hud-section`} data-collapsed={collapsed}>
      <button type="button" className="hud-section__toggle glass" aria-expanded={!collapsed} onClick={toggle} title={collapsed ? `Show ${label}` : `Hide ${label}`}>
        <span className="hud-section__chevron" aria-hidden="true">
          {collapsed ? "▸" : "▾"}
        </span>
        <span>{label}</span>
      </button>
      {!collapsed && children}
    </div>
  );
}

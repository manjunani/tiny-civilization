import type { KeyboardEvent } from "react";
import { TIER_NAMES } from "../contract";
import { cosmosController } from "../controller";
import { useCosmos } from "../hooks";
import { SCALE_INFO, SCALE_VIEWS, availableTier, isAvailable } from "../scale";

export function ScaleSwitcher() {
  const scale = useCosmos((state) => state.scale);
  const hasView = useCosmos((state) => state.view !== null);
  if (!hasView || availableTier(scale) < 1) return null;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowUp") cosmosController.stepView(1);
    else if (event.key === "ArrowDown") cosmosController.stepView(-1);
    else return;
    event.preventDefault();
  };
  return (
    <div className="scale-switcher glass" role="radiogroup" aria-label="Scale" onKeyDown={onKeyDown}>
      {SCALE_VIEWS.slice()
        .reverse()
        .map((view) => {
          const info = SCALE_INFO[view];
          const open = isAvailable(scale, view);
          const selected = scale.view === view;
          return (
            <button
              key={view}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              className="scale-switcher__item"
              data-selected={selected}
              disabled={!open}
              onClick={() => cosmosController.pickView(view)}
              title={open ? info.hint : `Reach ${TIER_NAMES[info.tier]} to open`}
            >
              <span className="scale-switcher__tier mono">{info.tier === 0 ? "0" : TIER_NAMES[info.tier].replace("Type ", "")}</span>
              <span>{info.name}</span>
            </button>
          );
        })}
    </div>
  );
}

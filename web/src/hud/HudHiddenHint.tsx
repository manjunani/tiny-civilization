import { useCivStore } from "../store";

export function HudHiddenHint() {
  return (
    <button type="button" className="hud-hidden-hint" onClick={() => useCivStore.getState().setHudHidden(false)} title="Show the controls again (H)">
      Press <kbd>H</kbd> or tap here to show the controls
    </button>
  );
}

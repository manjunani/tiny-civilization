import { Icon } from "./Icon";
import { useNewVersionStore } from "./newVersion";

export function NewVersionPrompt() {
  const shown = useNewVersionStore((state) => state.available && !state.dismissed);
  const dismiss = useNewVersionStore((state) => state.dismiss);
  if (!shown) return null;
  return (
    <div className="new-version toast toast--calm" role="status" aria-live="polite">
      <span className="toast__icon">
        <Icon name="refresh" size={16} />
      </span>
      <div className="toast__body">
        <span className="toast__text">A new version is available. Reload to pick it up; the world keeps running.</span>
        <div className="new-version__actions">
          <button type="button" className="hud-btn hud-btn--small" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
      <button type="button" className="hud-icon-btn" onClick={dismiss}>
        <Icon name="close" size={12} />
        <span className="visually-hidden">Not now</span>
      </button>
    </div>
  );
}

import { clampPercent } from "./format";

export function MagnitudeBar({ label, value, max = 100 }: { label: string; value: number; max?: number }) {
  const percent = clampPercent((value / max) * 100);
  return (
    <div className="meter meter--compact">
      <div className="meter__head">
        <span>{label}</span>
        <span className="meter__value mono">{Math.round(value)}</span>
      </div>
      <div
        className="meter__track"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.round(value)}
      >
        <div className="meter__fill meter__fill--magnitude" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function BalanceBar({ low, high, value }: { low: string; high: string; value: number }) {
  const percent = clampPercent((value <= 1 ? value : value / 100) * 100);
  return (
    <div className="meter meter--compact balance">
      <div className="meter__head">
        <span>{low}</span>
        <span className="meter__value mono">{(percent / 100).toFixed(2)}</span>
        <span>{high}</span>
      </div>
      <div
        className="meter__track balance__track"
        role="meter"
        aria-label={`${low} to ${high}`}
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={Number((percent / 100).toFixed(2))}
        aria-valuetext={`${Math.round(percent)}% toward ${high}`}
      >
        <span className="balance__marker" style={{ left: `${percent}%` }} />
      </div>
    </div>
  );
}

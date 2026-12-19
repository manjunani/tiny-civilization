import { useId, useState } from "react";
import "../cosmos.css";
import { CAP_LABELS, CLIMBER_LABELS, barModel, formatPower, gateText, sourceShares } from "../kardashev";
import { useKardashev } from "../hooks";
import { CosmosPreviewBadge } from "./PreviewBadge";

export function KardashevBar() {
  const kardashev = useKardashev();
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  if (!kardashev) return null;
  const model = barModel(kardashev);
  const shares = sourceShares(kardashev.sources);
  const gate = kardashev.next_gate;
  return (
    <section className="kardashev glass" aria-label="Kardashev rating">
      <header className="kardashev__head">
        <span className="hud-overline">Kardashev</span>
        <span className="kardashev__value mono">{model.value}</span>
        <span className="kardashev__type">{model.label}</span>
      </header>
      <div
        className="kardashev__track"
        role="meter"
        aria-label={`Kardashev rating within ${model.label}`}
        aria-valuemin={model.segmentStart}
        aria-valuemax={model.segmentStart + 1}
        aria-valuenow={kardashev.milli / 1000}
        aria-valuetext={`${model.value}, ${model.label}`}
      >
        <div className="kardashev__fill" style={{ width: `${model.fill * 100}%` }} />
        {model.ticks.map((tick) => (
          <span key={tick.label} className="kardashev__tick" style={{ left: `${tick.at * 100}%` }} title={`${tick.label} era`} />
        ))}
        {model.ceiling !== null && (
          <span className="kardashev__ceiling" style={{ left: `${model.ceiling * 100}%` }} title={CAP_LABELS.EarthCeiling} />
        )}
      </div>
      <div className="kardashev__scale mono" aria-hidden="true">
        <span>{model.segmentStart}.0</span>
        <span>{formatPower(kardashev.millidex)}</span>
        <span>{model.segmentStart + 1}.0</span>
      </div>
      {kardashev.capped_by && <p className="kardashev__cap">{CAP_LABELS[kardashev.capped_by]}</p>}
      <button type="button" className="kardashev__toggle" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(!open)}>
        {open ? "Hide sources" : "Sources and next gate"}
      </button>
      {open && (
        <div id={detailsId} className="kardashev__details">
          <ul className="kardashev__sources">
            {shares.map((share) => (
              <li key={share.label}>
                <span className="kardashev__source-name">{share.label}</span>
                <span className="kardashev__source-bar" aria-hidden="true">
                  <span style={{ width: `${Math.max(2, share.share * 100)}%` }} />
                </span>
                <span className="mono">{Math.round(share.share * 100)}%</span>
              </li>
            ))}
            {shares.length === 0 && <li className="kardashev__empty">No energy counted yet.</li>}
          </ul>
          <p className="kardashev__gate">
            <span className="hud-overline">Next gate</span>
            <span>{gateText(gate)}</span>
          </p>
          {gate && (
            <span className="kardashev__gate-bar" aria-hidden="true">
              <span style={{ width: `${gate.progress_milli / 10}%` }} />
            </span>
          )}
          {kardashev.climber !== "Humans" && <p className="kardashev__climber">Climbing: {CLIMBER_LABELS[kardashev.climber]}</p>}
          {kardashev.tier >= 5 && <p className="kardashev__note">Type V is a game rule: 4 + log(1 + universes at Type IV) / log 17.</p>}
        </div>
      )}
      <CosmosPreviewBadge />
    </section>
  );
}

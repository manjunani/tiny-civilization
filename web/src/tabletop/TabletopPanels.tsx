import { useEffect, useRef, useState } from "react";
import { useCivStore } from "../store";
import { GeneChips, WhyLine } from "../story/ui/CitizenStory";
import { BannerClock, BANNER_MS, buildPanelModels, type PanelModels } from "./panels/feed";
import { PANEL_MAX_REDRAWS_PER_SECOND } from "./panels/layout";
import type { PanelBar, PanelTone } from "./panels/models";
import type { TabletopSource } from "./source";

const REDRAW_MS = 1000 / PANEL_MAX_REDRAWS_PER_SECOND;

function usePanelModels(source: TabletopSource, note: string | null): PanelModels {
  const clock = useRef(new BannerClock());
  const build = () => {
    const inputs = source.panels();
    return buildPanelModels(inputs, note, clock.current.visible(inputs.bannerNonce, performance.now()));
  };
  const [models, setModels] = useState<PanelModels>(build);
  const latestNote = useRef(note);
  latestNote.current = note;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last = 0;
    const refresh = () => {
      timer = null;
      last = performance.now();
      const inputs = source.panels();
      setModels(buildPanelModels(inputs, latestNote.current, clock.current.visible(inputs.bannerNonce, last)));
    };
    const schedule = () => {
      if (timer !== null) return;
      timer = setTimeout(refresh, Math.max(0, REDRAW_MS - (performance.now() - last)));
    };
    const stop = source.onPanels(schedule);
    const expiry = setInterval(schedule, BANNER_MS / 2);
    schedule();
    return () => {
      stop();
      clearInterval(expiry);
      if (timer !== null) clearTimeout(timer);
    };
  }, [source, note]);

  return models;
}

function KBar({ bar }: { bar: PanelBar }) {
  return (
    <div className="tt-panel__bar">
      <div className="tt-panel__bar-head">
        <span>Kardashev {bar.value}</span>
        <span className="tt-panel__gold">{bar.label}</span>
      </div>
      <div
        className="tt-panel__track"
        role="meter"
        aria-label="Kardashev rating within this type"
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={Number(bar.fill.toFixed(2))}
      >
        <span className="tt-panel__fill" style={{ transform: `scaleX(${bar.fill})` }} />
        {bar.ticks.map((at) => (
          <span key={at} className="tt-panel__tick" style={{ left: `${at * 100}%` }} />
        ))}
        {bar.ceiling !== null && <span className="tt-panel__ceiling" style={{ left: `${bar.ceiling * 100}%` }} title="Earth's ceiling without a Singularity" />}
      </div>
    </div>
  );
}

const TONE_CLASS: Readonly<Record<PanelTone, string>> = { gold: "tt-panel__banner--gold", bad: "tt-panel__banner--bad", neutral: "" };

export function TabletopPanels({ source, note }: { source: TabletopSource; note: string | null }) {
  const models = usePanelModels(source, note);
  const detail = useCivStore((state) => (state.selectedId !== null && state.detail?.id === state.selectedId && !state.origin.active ? state.detail : null));
  const selectedId = useCivStore((state) => (state.origin.active ? null : state.selectedId));
  const { time, ticker, inspector } = models;
  return (
    <aside className="tt-panels" aria-label="Table panels">
      <section className="tt-panel glass" aria-label="Time">
        <header className="tt-panel__head">
          <h2 className="tt-panel__title">{time.heading}</h2>
          <span className="tt-panel__speed" data-paused={time.speed === "Paused"}>
            {time.speed}
          </span>
        </header>
        <p className="tt-panel__muted">{time.date}</p>
        {time.bar && <KBar bar={time.bar} />}
        {time.chips.length > 0 && (
          <dl className="tt-panel__chips">
            {time.chips.map((chip) => (
              <div key={chip.label} className="tt-panel__chip">
                <dt>{chip.label}</dt>
                <dd className="mono">{chip.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {time.note && (
          <p className="tt-panel__note" role="status">
            {time.note}
          </p>
        )}
      </section>
      <section className="tt-panel glass" aria-label="Events" aria-live="polite">
        {ticker.banner ? (
          <div className={`tt-panel__banner ${TONE_CLASS[ticker.banner.tone]}`}>
            <span className="tt-panel__overline">{ticker.banner.overline}</span>
            <strong className="tt-panel__banner-title">{ticker.banner.title}</strong>
            <span className="tt-panel__muted">{ticker.banner.text}</span>
          </div>
        ) : (
          <h2 className="tt-panel__title">What is happening</h2>
        )}
        {ticker.lines.length === 0 ? (
          <p className="tt-panel__muted">{ticker.empty}</p>
        ) : (
          <ul className="tt-panel__ticker">
            {ticker.lines.map((line, index) => (
              <li key={`${index}:${line.text}`} data-tier={line.tier}>
                {line.text}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="tt-panel glass" aria-label="Inspector">
        <h2 className="tt-panel__title">{inspector.title}</h2>
        {inspector.subtitle && <p className="tt-panel__muted">{inspector.subtitle}</p>}
        {detail ? (
          <GeneChips detail={detail} />
        ) : (
          inspector.chips.length > 0 && (
            <div className="tt-panel__genes" role="list" aria-label="Traits">
              {inspector.chips.map((chip) => (
                <span key={chip.text} role="listitem" className="tt-panel__gene" style={{ background: chip.color }}>
                  {chip.text}
                </span>
              ))}
            </div>
          )
        )}
        {selectedId !== null ? (
          <WhyLine citizen={selectedId} />
        ) : (
          inspector.why && (
            <p className="why-line">
              <span className="why-line__label">Why</span> {inspector.why}
            </p>
          )
        )}
        {inspector.rules.length > 0 && (
          <ol className="tt-panel__rules">
            {inspector.rules.map((rule, index) => (
              <li key={`${index}:${rule.text}`}>
                <span>{rule.text}</span>
                {rule.note && (
                  <span className="tt-panel__rule-note" data-new={rule.note === "new"}>
                    {rule.note}
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
        {inspector.empty && !detail && <p className="tt-panel__muted">{inspector.empty}</p>}
      </section>
    </aside>
  );
}

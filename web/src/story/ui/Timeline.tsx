import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { tierEvents } from "../../sim/eventTiers";
import { TICKS_PER_DAY } from "../../sim/time";
import { useCivStore } from "../../store";
import { useStoryStore, type TickWindow } from "../storyStore";
import { useThrottledCiv } from "../../sim/useThrottled";

const WIDTH = 1000;
const HEIGHT = 120;
const PLOT_TOP = 14;
const PLOT_BOTTOM = 96;
const TICKS_PER_SEASON = 180;
const TICKS_PER_YEAR = 720;

const PRESETS: { label: string; span: number | null }[] = [
  { label: "Last day", span: TICKS_PER_DAY },
  { label: "Last season", span: TICKS_PER_SEASON },
  { label: "Last year", span: TICKS_PER_YEAR },
  { label: "All time", span: null },
];

export function tickLabel(tick: number): string {
  const year = Math.floor(tick / TICKS_PER_YEAR) + 1;
  const day = Math.floor((tick % TICKS_PER_YEAR) / TICKS_PER_DAY) + 1;
  const hour = tick % TICKS_PER_DAY;
  return `Y${year} d${day} ${String(hour).padStart(2, "0")}h`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function Timeline() {
  const history = useCivStore((state) => state.history);
  const events = useThrottledCiv((state) => state.events);
  const now = useCivStore((state) => state.frame?.tick ?? 0);
  const window = useStoryStore((state) => state.window);
  const setWindow = useStoryStore((state) => state.setWindow);
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ start: number; end: number } | null>(null);

  const start = Math.min(history[0]?.tick ?? 0, window?.from ?? Number.POSITIVE_INFINITY, now);
  const end = Math.max(now, start + 1);
  const span = end - start;
  const xOf = (tick: number) => ((tick - start) / span) * WIDTH;

  const populationPath = useMemo(() => {
    if (history.length < 2) return "";
    const peak = Math.max(1, ...history.map((sample) => sample.population));
    return history
      .map((sample, index) => {
        const x = ((sample.tick - start) / span) * WIDTH;
        const y = PLOT_BOTTOM - (sample.population / peak) * (PLOT_BOTTOM - PLOT_TOP);
        return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [history, start, span]);

  const markers = useMemo(() => tierEvents(events).filter((entry) => entry.tier <= 2 && entry.event.tick >= start), [events, start]);

  const tickAt = (clientX: number): number => {
    const svg = svgRef.current;
    if (!svg) return start;
    const rect = svg.getBoundingClientRect();
    const fraction = rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
    return Math.round(start + clamp(fraction, 0, 1) * span);
  };

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const tick = tickAt(event.clientX);
    setDrag({ start: tick, end: tick });
  };
  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    setDrag({ start: drag.start, end: tickAt(event.clientX) });
  };
  const onPointerUp = () => {
    if (!drag) return;
    const from = Math.min(drag.start, drag.end);
    const to = Math.max(drag.start, drag.end);
    setDrag(null);
    setWindow(to - from < 2 ? null : { from, to });
  };

  const shown: TickWindow | null = drag ? { from: Math.min(drag.start, drag.end), to: Math.max(drag.start, drag.end) } : window;

  return (
    <section className="story-pane story-timeline" aria-labelledby="story-timeline-title">
      <header className="story-pane__head">
        <h2 id="story-timeline-title" className="story-pane__title">
          Timeline
        </h2>
        <div className="story-timeline__presets" role="group" aria-label="Pick a window">
          {PRESETS.map((preset) => {
            const selected = preset.span === null ? window === null : window !== null && window.to === now && window.to - window.from === preset.span;
            return (
              <button
                key={preset.label}
                type="button"
                className="btn btn--small"
                data-selected={selected}
                aria-pressed={selected}
                onClick={() => setWindow(preset.span === null ? null : { from: Math.max(0, now - preset.span), to: now })}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </header>
      <svg
        ref={svgRef}
        className="story-timeline__svg"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Population over time with ${markers.length} major events. Drag to choose a window.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
      >
        <rect x={0} y={PLOT_TOP} width={WIDTH} height={PLOT_BOTTOM - PLOT_TOP} className="story-timeline__plot" />
        {populationPath && <path d={populationPath} className="story-timeline__line" vectorEffect="non-scaling-stroke" />}
        {markers.map((entry) => (
          <line
            key={entry.event.id}
            x1={xOf(entry.event.tick)}
            x2={xOf(entry.event.tick)}
            y1={entry.tier === 1 ? PLOT_TOP - 10 : PLOT_BOTTOM - 14}
            y2={PLOT_BOTTOM}
            className={entry.tier === 1 ? "story-timeline__mark story-timeline__mark--major" : "story-timeline__mark"}
            vectorEffect="non-scaling-stroke"
          >
            <title>{`${tickLabel(entry.event.tick)} ${entry.event.kind}: ${entry.event.text}`}</title>
          </line>
        ))}
        {shown && (
          <rect x={xOf(shown.from)} y={PLOT_TOP - 12} width={Math.max(1, xOf(shown.to) - xOf(shown.from))} height={PLOT_BOTTOM - PLOT_TOP + 12} className="story-timeline__brush" />
        )}
        <text x={2} y={HEIGHT - 6} className="story-timeline__axis">
          {tickLabel(start)}
        </text>
        <text x={WIDTH - 2} y={HEIGHT - 6} textAnchor="end" className="story-timeline__axis">
          {tickLabel(end)}
        </text>
      </svg>
      <p className="hint">
        {window ? (
          <>
            Window {tickLabel(window.from)} to {tickLabel(window.to)} (ticks {window.from} to {window.to}).{" "}
            <button type="button" className="link" onClick={() => setWindow(null)}>
              Clear
            </button>
          </>
        ) : (
          "Whole history. Drag across the chart, or pick a preset, to study a window."
        )}
      </p>
    </section>
  );
}

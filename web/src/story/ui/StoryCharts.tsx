import { useMemo } from "react";
import { TECHNOLOGIES, type Settlement } from "../../sim/types";
import { TRACE_CHOICES, TRACE_REASONS, type AlleleHistory, type TraceWindow } from "../contract";
import { alleleColor } from "../dna";
import { CHOICE_COLORS, REASON_COLORS, seriesColor } from "../queries";
import { useStoryStore } from "../storyStore";
import { choicePhrase } from "../why";
import { useThrottledCiv } from "../../sim/useThrottled";

const WIDTH = 480;
const HEIGHT = 140;
const PAD = 4;

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function Legend({ keys, palette, label }: { keys: readonly string[]; palette: (key: string) => string; label: (key: string) => string }) {
  return (
    <ul className="chart-legend">
      {keys.map((key) => (
        <li key={key}>
          <span className="chart-legend__swatch" style={{ background: palette(key) }} aria-hidden="true" />
          {label(key)}
        </li>
      ))}
    </ul>
  );
}

function StackedShares({
  title,
  windows,
  field,
  keys,
  palette,
  label,
}: {
  title: string;
  windows: readonly TraceWindow[];
  field: "choice_share" | "reason_mix";
  keys: readonly string[];
  palette: (key: string) => string;
  label: (key: string) => string;
}) {
  const present = keys.filter((key) => windows.some((window) => (window[field][key] ?? 0) > 0));
  const barWidth = windows.length > 0 ? (WIDTH - PAD * 2) / windows.length : 0;
  const latest = windows[windows.length - 1];
  const summary = latest
    ? `Latest window: ${present
        .map((key) => ({ key, share: latest[field][key] ?? 0 }))
        .sort((a, b) => b.share - a.share)
        .slice(0, 3)
        .map((entry) => `${label(entry.key)} ${percent(entry.share)}`)
        .join(", ")}`
    : "No data yet";
  return (
    <figure className="story-chart">
      <figcaption className="story-chart__title">{title}</figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="story-chart__svg" role="img" aria-label={`${title}. ${summary}`}>
        {windows.map((window, index) => {
          let y = HEIGHT - PAD;
          return (
            <g key={window.start_tick}>
              {present.map((key) => {
                const share = window[field][key] ?? 0;
                const height = share * (HEIGHT - PAD * 2);
                y -= height;
                return (
                  <rect key={key} x={PAD + index * barWidth} y={y} width={Math.max(0.5, barWidth - 1)} height={height} fill={palette(key)}>
                    <title>{`t${window.start_tick}-${window.end_tick} ${label(key)} ${percent(share)}`}</title>
                  </rect>
                );
              })}
            </g>
          );
        })}
      </svg>
      <Legend keys={present} palette={palette} label={label} />
    </figure>
  );
}

interface Series {
  name: string;
  color: string;
  values: (number | null)[];
  format: (value: number) => string;
}

function LineChart({ title, series, note }: { title: string; series: Series[]; note?: string }) {
  const count = Math.max(0, ...series.map((entry) => entry.values.length));
  const peak = Math.max(0.0001, ...series.flatMap((entry) => entry.values.filter((value): value is number => value !== null)));
  const xOf = (index: number) => (count <= 1 ? WIDTH / 2 : PAD + (index / (count - 1)) * (WIDTH - PAD * 2));
  const yOf = (value: number) => HEIGHT - PAD - (value / peak) * (HEIGHT - PAD * 2);
  const summary = series
    .map((entry) => {
      const last = [...entry.values].reverse().find((value): value is number => value !== null);
      return last === undefined ? `${entry.name}: no data` : `${entry.name} now ${entry.format(last)}`;
    })
    .join("; ");
  return (
    <figure className="story-chart">
      <figcaption className="story-chart__title">{title}</figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="story-chart__svg" role="img" aria-label={`${title}. ${summary}. Peak ${peak.toFixed(2)}.`}>
        {series.map((entry) => {
          const points = entry.values
            .map((value, index) => (value === null ? null : `${xOf(index).toFixed(1)},${yOf(value).toFixed(1)}`))
            .filter((point): point is string => point !== null);
          return points.length > 0 ? <polyline key={entry.name} points={points.join(" ")} fill="none" stroke={entry.color} strokeWidth={2} /> : null;
        })}
      </svg>
      <p className="story-chart__note">{summary}</p>
      {note && <p className="hint">{note}</p>}
    </figure>
  );
}

function knownOf(settlement: Settlement): string[] {
  return settlement.known ?? settlement.library;
}

function KnowledgeChart() {
  const settlements = useThrottledCiv((state) => state.frame?.settlements);
  const sorted = useMemo(() => (settlements ?? []).slice().sort((a, b) => knownOf(b).length - knownOf(a).length).slice(0, 12), [settlements]);
  return (
    <figure className="story-chart">
      <figcaption className="story-chart__title">Knowledge per settlement</figcaption>
      {sorted.length === 0 ? (
        <p className="empty">No settlements yet.</p>
      ) : (
        <ul className="knowledge-list">
          {sorted.map((settlement) => {
            const known = knownOf(settlement);
            const leading = (settlement.progress ?? []).slice().sort((a, b) => b.fraction - a.fraction)[0];
            return (
              <li key={settlement.id}>
                <span className="knowledge-list__name">{settlement.name}</span>
                <span className="knowledge-list__track" role="meter" aria-label={`${settlement.name} knows ${known.length} of ${TECHNOLOGIES.length} techs`} aria-valuemin={0} aria-valuemax={TECHNOLOGIES.length} aria-valuenow={known.length}>
                  <span className="knowledge-list__fill" style={{ width: `${(known.length / TECHNOLOGIES.length) * 100}%` }} />
                </span>
                <span className="mono">{known.length}</span>
                <span className="hint knowledge-list__next">{leading ? `next ${leading.tech} ${percent(leading.fraction)}` : known.slice(-1)[0] ?? ""}</span>
              </li>
            );
          })}
        </ul>
      )}
    </figure>
  );
}

function AlleleChart({ history, locus }: { history: AlleleHistory | null; locus: string }) {
  const loci = history?.loci ?? [];
  const row = loci.findIndex((entry) => entry.locus === locus);
  const view = loci[row];
  const years = history?.years ?? [];
  const setLocus = useStoryStore((state) => state.setAlleleLocus);
  const width = years.length > 0 ? (WIDTH - PAD * 2) / years.length : 0;
  const last = years[years.length - 1];
  const summary =
    view && last
      ? view.alleles.map((allele) => `${allele.name} ${percent(last.frequencies[row]?.[allele.index] ?? 0)}`).join(", ")
      : "No allele data yet";
  return (
    <figure className="story-chart">
      <figcaption className="story-chart__title">
        Allele frequencies{" "}
        <select className="story-chart__select" value={locus} onChange={(event) => setLocus(event.target.value)} aria-label="Locus">
          {(loci.length > 0 ? loci.map((entry) => entry.locus) : [locus]).map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="story-chart__svg" role="img" aria-label={`Allele frequencies at ${locus} by year. Latest: ${summary}`}>
        {view &&
          years.map((year, index) => {
            let y = HEIGHT - PAD;
            return (
              <g key={year.year}>
                {view.alleles.map((allele) => {
                  const share = year.frequencies[row]?.[allele.index] ?? 0;
                  const height = share * (HEIGHT - PAD * 2);
                  y -= height;
                  return (
                    <rect key={allele.index} x={PAD + index * width} y={y} width={Math.max(0.5, width - 1)} height={height} fill={alleleColor(allele.index)}>
                      <title>{`Year ${year.year + 1}: ${allele.name} ${percent(share)}`}</title>
                    </rect>
                  );
                })}
              </g>
            );
          })}
      </svg>
      {view && <Legend keys={view.alleles.map((allele) => String(allele.index))} palette={(key) => alleleColor(Number(key))} label={(key) => {
        const allele = view.alleles.find((entry) => entry.index === Number(key));
        return allele ? `${allele.name}${allele.rare_recessive ? " (rare recessive)" : ""}` : key;
      }} />}
      <p className="story-chart__note">{summary}</p>
    </figure>
  );
}

export function StoryCharts() {
  const stats = useStoryStore((state) => state.stats);
  const alleles = useStoryStore((state) => state.alleles);
  const locus = useStoryStore((state) => state.alleleLocus);
  const bucket = useStoryStore((state) => state.bucket);
  const setBucket = useStoryStore((state) => state.setBucket);
  const windows = stats?.windows ?? [];
  return (
    <section className="story-pane story-charts" aria-labelledby="story-charts-title">
      <header className="story-pane__head">
        <h2 id="story-charts-title" className="story-pane__title">
          Charts
        </h2>
        <label className="field field--inline">
          <span className="field__label">Bucket</span>
          <select value={bucket} onChange={(event) => setBucket(event.target.value as typeof bucket)}>
            <option value="Day">Day</option>
            <option value="Season">Season</option>
            <option value="Year">Year</option>
          </select>
        </label>
      </header>
      {stats && (
        <p className="hint mono">
          {stats.total.decisions.toLocaleString("en-US")} decisions · switch rate {percent(stats.total.switch_rate)} · flip-flop {percent(stats.total.flip_flop_rate)}
        </p>
      )}
      <div className="story-charts__grid">
        <StackedShares title="Choice share" windows={windows} field="choice_share" keys={TRACE_CHOICES} palette={(key) => seriesColor(CHOICE_COLORS, key)} label={(key) => choicePhrase(key)} />
        <StackedShares title="Reason mix" windows={windows} field="reason_mix" keys={TRACE_REASONS} palette={(key) => seriesColor(REASON_COLORS, key)} label={(key) => key} />
        <LineChart
          title="Plan length"
          series={[{ name: "Hours per decision", color: "#2563eb", values: windows.map((window) => window.plan_length_hours), format: (value) => `${value.toFixed(1)} h` }]}
        />
        <LineChart
          title="Flip-flop rate"
          note="The guard for the movement fix: a flip-flop returns to the choice two decisions back within 12 hours."
          series={[
            { name: "Flip-flop", color: "#dc2626", values: windows.map((window) => window.flip_flop_rate), format: percent },
            { name: "Switch", color: "#a1a1aa", values: windows.map((window) => window.switch_rate), format: percent },
          ]}
        />
        <KnowledgeChart />
        <AlleleChart history={alleles} locus={locus} />
      </div>
    </section>
  );
}

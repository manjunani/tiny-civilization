import { useMemo } from "react";
import { MAX_TIER, TIER_NAMES, type KPoint, type KardashevTier } from "../contract";
import { useCosmos } from "../hooks";
import { CosmosPreviewBadge } from "../hud/PreviewBadge";
import { formatK } from "../kardashev";
import { decadeTicks, formatYears, logX, timelineDomain } from "../timeline";

const WIDTH = 960;
const HEIGHT = 320;
const PAD = { top: 18, right: 24, bottom: 36, left: 64 };

function chooseCurve(core: readonly KPoint[], session: readonly KPoint[]): KPoint[] {
  return core.length >= session.length ? core.slice() : session.slice();
}

export default function UniverseTimeline() {
  const universe = useCosmos((state) => state.view?.universe ?? null);
  const history = useCosmos((state) => state.history);
  const heroes = useCosmos((state) => state.view?.heroes ?? []);
  const currentYear = useCosmos((state) => state.view?.year ?? 0);
  const kardashev = useCosmos((state) => state.view?.kardashev ?? null);
  const curve = useMemo(() => chooseCurve(universe?.k_curve ?? [], history), [universe, history]);
  const marks = universe?.marks ?? [];
  const domain = useMemo(() => timelineDomain(curve, [currentYear, ...marks.map((mark) => mark.year)]), [curve, currentYear, marks]);
  const plotWidth = WIDTH - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const yOf = (milli: number) => PAD.top + (1 - Math.max(0, Math.min(MAX_TIER * 1000, milli)) / (MAX_TIER * 1000)) * plotHeight;
  const xOf = (year: number) => PAD.left + logX(year, domain, plotWidth);
  const path = curve.map((point, index) => `${index === 0 ? "M" : "L"}${xOf(point.year).toFixed(1)},${yOf(point.milli).toFixed(1)}`).join(" ");
  const sortedHeroes = heroes.slice().sort((a, b) => a.year - b.year);
  const summaryText = curve.length > 0 ? `Kardashev from ${formatK(curve[0]?.milli ?? 0)} to ${formatK(curve[curve.length - 1]?.milli ?? 0)} over ${formatYears(curve[curve.length - 1]?.year ?? 0)}` : "No history yet";

  return (
    <section className="cosmos-panel glass" aria-label="Universe timeline">
      <header className="cosmos-panel__head">
        <div>
          <span className="hud-overline">Type IV · the universe</span>
          <h2 className="cosmos-panel__title">The whole run, on a log-time axis</h2>
        </div>
        <CosmosPreviewBadge />
      </header>
      {universe && (
        <dl className="cosmos-facts">
          <div>
            <dt>Galaxies reached</dt>
            <dd className="mono">
              {universe.galaxies_reached} of {universe.galaxies_total}
            </dd>
          </div>
          <div>
            <dt>Still reachable</dt>
            <dd className="mono">{universe.galaxies_reachable}</dd>
          </div>
          <div>
            <dt>Captured</dt>
            <dd className="mono">{Math.round(universe.captured_milli / 10)}%</dd>
          </div>
          <div>
            <dt>Horizon open</dt>
            <dd className="mono">{Math.round(universe.horizon_milli / 10)}%</dd>
          </div>
          {kardashev && (
            <div>
              <dt>Now</dt>
              <dd className="mono">K {formatK(kardashev.milli)}</dd>
            </div>
          )}
        </dl>
      )}
      <svg className="cosmos-timeline" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="img" aria-label={summaryText}>
        {([0, 1, 2, 3, 4, 5] as KardashevTier[]).map((tier) => (
          <g key={tier}>
            <line x1={PAD.left} x2={WIDTH - PAD.right} y1={yOf(tier * 1000)} y2={yOf(tier * 1000)} className="cosmos-timeline__grid" />
            <text x={PAD.left - 8} y={yOf(tier * 1000) + 4} textAnchor="end" className="cosmos-timeline__label">
              {TIER_NAMES[tier]}
            </text>
          </g>
        ))}
        {decadeTicks(domain).map((year) => (
          <g key={year}>
            <line x1={xOf(year)} x2={xOf(year)} y1={PAD.top} y2={PAD.top + plotHeight} className="cosmos-timeline__grid cosmos-timeline__grid--faint" />
            <text x={xOf(year)} y={HEIGHT - 14} textAnchor="middle" className="cosmos-timeline__label">
              {formatYears(year, true)}
            </text>
          </g>
        ))}
        {marks
          .filter((mark) => mark.tier > 0)
          .map((mark) => (
            <g key={mark.tier} className="cosmos-timeline__mark">
              <title>{`${TIER_NAMES[mark.tier]} in year ${formatYears(mark.year, true)}`}</title>
              <line x1={xOf(Math.max(1, mark.year))} x2={xOf(Math.max(1, mark.year))} y1={PAD.top} y2={PAD.top + plotHeight} />
              <text x={xOf(Math.max(1, mark.year)) + 4} y={PAD.top + 12}>
                {TIER_NAMES[mark.tier].replace("Type ", "")}
              </text>
            </g>
          ))}
        {path && <path d={path} className="cosmos-timeline__curve" />}
        {currentYear > 0 && <line x1={xOf(currentYear)} x2={xOf(currentYear)} y1={PAD.top} y2={PAD.top + plotHeight} className="cosmos-timeline__now" />}
        <text x={WIDTH - PAD.right} y={HEIGHT - 2} textAnchor="end" className="cosmos-timeline__label">
          years since the first day (log scale)
        </text>
      </svg>
      {sortedHeroes.length > 0 && (
        <>
          <h3 className="hud-overline cosmos-panel__sub">Heroes</h3>
          <ol className="hero-cards">
            {sortedHeroes.map((hero) => (
              <li key={hero.id} className="hero-card">
                <span className="hero-card__when mono">
                  {TIER_NAMES[hero.tier]} · year {formatYears(hero.year, true)}
                </span>
                <strong className="hero-card__name">{hero.name}</strong>
                <span className="hero-card__deed">{hero.deed}</span>
                <span className="hero-card__gene">
                  <span className="hero-card__chip mono">
                    {hero.locus} {hero.allele}
                  </span>
                  {hero.ancestor && <span>descendant of {hero.ancestor.name}</span>}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

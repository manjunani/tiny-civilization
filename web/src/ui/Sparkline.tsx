import { useMemo } from "react";
import type { HistorySample } from "../store";

const WIDTH = 232;
const HEIGHT = 56;
const PADDING = 3;

interface SparklineProps {
  samples: readonly HistorySample[];
  value?: (sample: HistorySample) => number;
  label?: string;
}

const populationOf = (sample: HistorySample) => sample.population;

export function Sparkline({ samples, value = populationOf, label = "Population" }: SparklineProps) {
  const geometry = useMemo(() => {
    if (samples.length < 2) return null;
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const sample of samples) {
      min = Math.min(min, value(sample));
      max = Math.max(max, value(sample));
    }
    const span = Math.max(1, max - min);
    const stepX = (WIDTH - PADDING * 2) / (samples.length - 1);
    const points = samples.map((sample, index) => {
      const x = PADDING + index * stepX;
      const y = PADDING + (1 - (value(sample) - min) / span) * (HEIGHT - PADDING * 2);
      return [x, y] as const;
    });
    const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    const first = points[0] as readonly [number, number];
    const last = points[points.length - 1] as readonly [number, number];
    const area = `M${first[0].toFixed(1)},${HEIGHT} L${line.replace(/ /g, " L")} L${last[0].toFixed(1)},${HEIGHT} Z`;
    return { line, area, last, min, max };
  }, [samples, value]);

  if (!geometry) {
    return <div className="sparkline sparkline--empty">Collecting data…</div>;
  }

  const firstTick = samples[0]?.tick ?? 0;
  const lastTick = samples[samples.length - 1]?.tick ?? 0;

  return (
    <figure className="sparkline">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        height={HEIGHT}
        role="img"
        aria-label={`${label} from tick ${firstTick} to ${lastTick}, between ${Math.round(geometry.min)} and ${Math.round(geometry.max)}`}
        preserveAspectRatio="none"
      >
        <path d={geometry.area} className="sparkline__area" />
        <polyline points={geometry.line} className="sparkline__line" />
        <circle cx={geometry.last[0]} cy={geometry.last[1]} r={2.5} className="sparkline__dot" />
      </svg>
      <figcaption className="sparkline__range mono">
        <span>min {Math.round(geometry.min)}</span>
        <span>max {Math.round(geometry.max)}</span>
      </figcaption>
    </figure>
  );
}

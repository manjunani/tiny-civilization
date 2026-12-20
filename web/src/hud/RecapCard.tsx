import { useEffect, useMemo, useRef, useState } from "react";
import "../cards/cards.css";
import { useCivStore } from "../store";
import { buildSlides, showEnded, slideAt, slideProgress, slideStart, SLIDESHOW_MS } from "../story/slideshow";

const TICK_MS = 100;
const close = () => useCivStore.getState().setRecap(null);

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

export function RecapCard() {
  const recap = useCivStore((state) => state.recap);
  const mode = useCivStore((state) => state.mode);
  const reducedMotion = usePrefersReducedMotion();
  const slides = useMemo(() => (recap ? buildSlides(recap, recap.chronicle ?? []) : []), [recap]);
  const [elapsed, setElapsed] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  const lastTick = useRef<number | null>(null);

  useEffect(() => {
    setElapsed(0);
    lastTick.current = null;
  }, [recap]);

  useEffect(() => {
    if (!recap || mode !== "live" || paused) {
      lastTick.current = null;
      return;
    }
    const timer = setInterval(() => {
      const now = performance.now();
      const step = lastTick.current === null ? TICK_MS : now - lastTick.current;
      lastTick.current = now;
      setElapsed((value) => value + step);
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [recap, mode, paused]);

  useEffect(() => {
    if (recap && showEnded(elapsed, SLIDESHOW_MS)) close();
  }, [elapsed, recap]);

  if (!recap || mode !== "live" || slides.length === 0) return null;
  const index = slideAt(elapsed, slides.length);
  const slide = slides[index] ?? slides[0];
  if (!slide) return null;
  const go = (next: number) => setElapsed(slideStart(next, slides.length));

  return (
    <section
      className="recap-card recap-show glass"
      aria-roledescription="slideshow"
      aria-labelledby="recap-title"
      data-reduced-motion={reducedMotion}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <p id="recap-title" className="recap-show__overline">
        {recap.title}
      </p>
      <div key={slide.key} className="recap-show__slide" aria-live="polite" aria-atomic="true">
        {index > 0 && <h2 className="recap-card__title">{slide.heading}</h2>}
        <ul className="recap-card__lines">
          {slide.lines.map((line, lineIndex) => (
            <li key={`${lineIndex}:${line}`}>{line}</li>
          ))}
        </ul>
      </div>
      <div className="recap-show__bar">
        <button type="button" className="hud-btn hud-btn--small" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous slide">
          ‹
        </button>
        <ol className="recap-show__dots" aria-label={`Slide ${index + 1} of ${slides.length}${paused ? ", paused" : ""}`}>
          {slides.map((entry, dot) => (
            <li key={entry.key} className="recap-show__dot" data-state={dot < index ? "done" : dot === index ? "current" : "next"}>
              <button type="button" onClick={() => go(dot)} aria-label={`Slide ${dot + 1}`} aria-current={dot === index ? "step" : undefined}>
                <span className="recap-show__fill" style={{ transform: `scaleX(${dot < index ? 1 : dot === index ? slideProgress(elapsed, slides.length) : 0})` }} />
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className="hud-btn hud-btn--small" onClick={() => go(index + 1)} disabled={index >= slides.length - 1} aria-label="Next slide">
          ›
        </button>
        <button type="button" className="hud-btn hud-btn--small" onClick={close}>
          Watch
        </button>
      </div>
    </section>
  );
}

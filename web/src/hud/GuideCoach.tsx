import { useEffect, useRef, type RefObject } from "react";
import { populationCenter } from "../map/geo";
import { mapApi } from "../map/mapApi";
import { ESCAPE_RUNGS } from "../sim/scenarios";
import { useCivStore, type GuideStep } from "../store";
import { coachPlacement } from "./coachPlacement";

const ORIGIN_MS = 2600;
const READ_MS = 9000;

const NEXT: Record<GuideStep, GuideStep | null> = { origin: "click", click: "ladder", ladder: "speed", speed: null };

export function nextGuideStep(step: GuideStep): GuideStep | null {
  return NEXT[step];
}

function advance(step: GuideStep): void {
  const next = nextGuideStep(step);
  if (next) useCivStore.getState().setGuideStep(next);
  else useCivStore.getState().finishGuide();
}

const PILL_CLEARANCE_PX = 10;
const BOTTOM_RESERVED_PX = 76;

function anchorPoint(step: GuideStep): { x: number; y: number } | null {
  if (step === "click") {
    const guide = mapApi.guidePoint();
    if (guide) return guide;
  }
  const frame = useCivStore.getState().frame;
  const center = frame ? populationCenter(frame) : null;
  return center ? mapApi.screenPointOfTile(center.x, center.y) : null;
}

function reservedTop(): number {
  const pill = document.querySelector(".top-center")?.getBoundingClientRect();
  return pill ? pill.bottom + PILL_CLEARANCE_PX : 66;
}

function useAnchoredCoach(ref: RefObject<HTMLDivElement | null>, step: GuideStep | null, blocked: boolean): boolean {
  const anchored = step === "origin" || step === "click";
  useEffect(() => {
    const element = ref.current;
    if (!anchored || blocked || !element || !step) return;
    let frame = 0;
    let last = "";
    const place = () => {
      const view = { width: window.innerWidth, height: window.innerHeight };
      const box = element.getBoundingClientRect();
      const spot = coachPlacement(anchorPoint(step), { width: box.width, height: box.height }, view, reservedTop(), BOTTOM_RESERVED_PX);
      const transform = `translate(${Math.round(spot.x)}px, ${Math.round(spot.y)}px)`;
      if (transform !== last) {
        last = transform;
        element.style.transform = transform;
      }
      element.classList.remove("is-placing");
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [ref, step, anchored, blocked]);
  return anchored;
}

export function GuideCoach() {
  const ref = useRef<HTMLDivElement>(null);
  const step = useCivStore((state) => state.guideStep);
  const selectedId = useCivStore((state) => state.selectedId);
  const rung = useCivStore((state) => state.frame?.stats.escape_rung ?? 0);
  const blocked = useCivStore((state) => state.titleOpen || state.labOpen || state.storyOpen);
  const anchored = useAnchoredCoach(ref, step, blocked);

  useEffect(() => {
    if (step !== "origin") return;
    mapApi.flyToOrigin(true);
    const timer = setTimeout(() => advance("origin"), ORIGIN_MS);
    return () => clearTimeout(timer);
  }, [step]);

  useEffect(() => {
    if (step === "click" && selectedId !== null) advance("click");
  }, [step, selectedId]);

  useEffect(() => {
    if (step !== "ladder" && step !== "speed") return;
    const timer = setTimeout(() => advance(step), READ_MS);
    return () => clearTimeout(timer);
  }, [step]);

  if (!step || blocked) return null;
  const next = ESCAPE_RUNGS.find((entry) => entry.rung === rung + 1);
  const text =
    step === "origin"
      ? "This is where they begin."
      : step === "click"
        ? "Click anyone to see their life."
        : step === "ladder"
          ? `This ladder is their way out.${next ? ` Next: ${next.name}. ${next.need}` : ""}`
          : "Time moves at your pace. Try Years or Ages to watch eras pass.";

  return (
    <div ref={ref} className={`coach coach--${step} ${anchored ? "coach--anchored is-placing" : ""}`} role="status" aria-live="polite">
      <p className="coach__text">{text}</p>
      <div className="coach__actions">
        {step !== "origin" && step !== "click" && (
          <button type="button" className="hud-btn hud-btn--small" onClick={() => advance(step)}>
            {nextGuideStep(step) ? "Next" : "Done"}
          </button>
        )}
        <button type="button" className="hud-btn hud-btn--small hud-btn--quiet" onClick={() => useCivStore.getState().finishGuide()}>
          Skip tour
        </button>
      </div>
    </div>
  );
}

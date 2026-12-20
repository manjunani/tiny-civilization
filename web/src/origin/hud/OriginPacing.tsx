import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { sim } from "../../sim/controller";
import { useCivStore } from "../../store";
import { formatInteger } from "../../ui/format";
import { MILESTONES, milestoneFor } from "../milestones";
import {
  CALM_ORIGIN_SPEED,
  NO_OWNED_SPEED,
  PACING_CARD_MS,
  SKIP_ORIGIN_SPEED,
  SKIP_TICK_BUDGET,
  faster,
  nearTransition,
  restoreTarget,
  showSpeedHint,
  skipRecap,
  slower,
  stageProgress,
  takeSpeed,
  userOverrode,
  type OwnedSpeed,
  type PassedStage,
} from "../pacing";
import type { OriginMilestone } from "../types";
import { speciesLabel, useOrigin, useSpeciesIndex, useThrottled } from "./hooks";

const BAR_REFRESH_MS = 400;

type PacingCard =
  | { kind: "milestone"; nonce: number; name: string; test: string; who: string; tick: number }
  | { kind: "recap"; nonce: number; passed: PassedStage[]; ticks: number };

interface SkipRun {
  before: OriginMilestone[];
  startTick: number;
}

let cardCounter = 0;

function originState() {
  return useCivStore.getState().origin;
}

function EvolutionBar() {
  const frame = useThrottled(
    useOrigin((origin) => origin.frame),
    BAR_REFRESH_MS,
  );
  const milestones = useOrigin((origin) => origin.milestones);
  const progress = useMemo(() => stageProgress(frame, milestones), [frame, milestones]);
  const next = progress.next;
  const percent = next ? Math.round(next.partial * 100) : 100;
  const valueText = next
    ? `${progress.reached} of ${progress.total} stages; next ${next.name}, about ${percent}%`
    : `All ${progress.total} stages reached`;
  return (
    <div className="evo-bar glass" role="progressbar" aria-label="Evolution" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.reached} aria-valuetext={valueText}>
      <div className="evo-bar__head">
        <span className="hud-overline">Evolution</span>
        <span className="evo-bar__next">
          {next ? (
            <>
              Stage <span className="mono">{progress.reached}</span>/<span className="mono">{progress.total}</span> · next {next.name}
              {next.partial > 0 && <span className="mono"> {percent}%</span>}
            </>
          ) : (
            "Every stage reached"
          )}
        </span>
      </div>
      <ol className="evo-bar__track">
        {progress.stages.map((stage) => (
          <li
            key={stage.key}
            className="evo-bar__stage"
            data-reached={stage.reached}
            data-next={next?.key === stage.key}
            title={stage.reached ? `${stage.name}: reached at tick ${formatInteger(stage.tick ?? 0)}` : `${stage.name}: ${stage.test}`}
          >
            <span className="evo-bar__fill" style={{ width: `${Math.round(stage.partial * 100)}%` }} />
            <span className="visually-hidden">{stage.name}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function CardView({ card, onKeep, onFaster, onClose }: { card: PacingCard; onKeep(): void; onFaster(): void; onClose(): void }) {
  return createPortal(
    <section className="origin-pacing-card glass" role="status" aria-live="polite" key={card.nonce}>
      {card.kind === "milestone" ? (
        <>
          <span className="hud-overline">New stage</span>
          <h2 className="origin-pacing-card__title">{card.name}</h2>
          <p className="origin-pacing-card__test">{card.test}.</p>
          <p className="origin-pacing-card__who">
            First seen in {card.who} at tick <span className="mono">{formatInteger(card.tick)}</span>
          </p>
          <div className="origin-pacing-card__actions">
            <button type="button" className="hud-btn hud-btn--small" onClick={onKeep}>
              Keep watching
            </button>
            <button type="button" className="hud-btn hud-btn--small" onClick={onFaster}>
              Speed up
            </button>
          </div>
        </>
      ) : (
        <>
          <span className="hud-overline">While you skipped</span>
          <h2 className="origin-pacing-card__title">
            {card.passed.length === 0 ? "No new stage yet" : card.passed.length === 1 ? "One stage passed" : `${card.passed.length} stages passed`}
          </h2>
          {card.passed.length > 0 ? (
            <ol className="origin-pacing-card__list">
              {card.passed.map((stage) => (
                <li key={stage.key}>
                  <span>{stage.name}</span>
                  <span className="mono">t{formatInteger(stage.tick)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="origin-pacing-card__test">{formatInteger(card.ticks)} ticks went by without a new stage.</p>
          )}
          <div className="origin-pacing-card__actions">
            <button type="button" className="hud-btn hud-btn--small" onClick={onClose}>
              Close
            </button>
          </div>
        </>
      )}
    </section>,
    document.body,
  );
}

export function OriginPacing() {
  const speed = useOrigin((origin) => origin.speed);
  const allReached = useOrigin((origin) => MILESTONES.every((entry) => milestoneFor(origin.milestones, entry.key) !== null));
  const ready = useCivStore((state) => state.connection === "ready");
  const index = useSpeciesIndex();
  const indexRef = useRef(index);
  indexRef.current = index;
  const owned = useRef<OwnedSpeed>(NO_OWNED_SPEED);
  const slowedKeys = useRef(new Set<string>());
  const skip = useRef<SkipRun | null>(null);
  const [skipping, setSkipping] = useState(false);
  const [pickedFaster, setPickedFaster] = useState(false);
  const [card, setCard] = useState<PacingCard | null>(null);

  const apply = (next: number) => {
    const current = originState().speed;
    owned.current = takeSpeed(owned.current, current, next);
    sim.setOriginSpeed(next);
  };

  const restore = () => {
    const target = restoreTarget(owned.current, originState().speed);
    owned.current = NO_OWNED_SPEED;
    if (target !== null) sim.setOriginSpeed(target);
  };

  const endSkip = (milestones: readonly OriginMilestone[], tick: number) => {
    const run = skip.current;
    if (!run) return;
    skip.current = null;
    setSkipping(false);
    setCard({ kind: "recap", nonce: ++cardCounter, passed: skipRecap(run.before, milestones), ticks: Math.max(0, tick - run.startTick) });
    restore();
  };

  const controls = useRef({ apply, restore, endSkip });
  controls.current = { apply, restore, endSkip };

  useEffect(() => {
    const initialFlash = originState().milestoneFlash?.nonce ?? 0;
    let lastFlash = initialFlash;
    return useCivStore.subscribe((state, previous) => {
      const origin = state.origin;
      const before = previous.origin;
      if (!origin.active) return;
      if (origin.milestones.length < before.milestones.length || (before.frame && origin.frame && origin.frame.tick < before.frame.tick)) {
        slowedKeys.current.clear();
        skip.current = null;
        owned.current = NO_OWNED_SPEED;
        setSkipping(false);
        setCard(null);
      }
      if (origin.speed !== before.speed) {
        if (userOverrode(owned.current, origin.speed)) {
          owned.current = NO_OWNED_SPEED;
          if (skip.current) {
            skip.current = null;
            setSkipping(false);
          }
        }
        if (owned.current.mine === null && origin.speed > CALM_ORIGIN_SPEED) setPickedFaster(true);
      }
      const flash = origin.milestoneFlash;
      if (flash && flash.nonce !== lastFlash) {
        lastFlash = flash.nonce;
        if (!skip.current) {
          const hit = milestoneFor(origin.milestones, flash.key);
          const info = MILESTONES.find((entry) => entry.key === flash.key);
          setCard({
            kind: "milestone",
            nonce: ++cardCounter,
            name: info?.name ?? flash.key,
            test: info?.test ?? hit?.text ?? "",
            who: speciesLabel(indexRef.current, hit?.species ?? null, hit?.speciesName ?? null),
            tick: hit?.tick ?? origin.frame?.tick ?? 0,
          });
          if (state.playing && origin.speed > CALM_ORIGIN_SPEED) controls.current.apply(CALM_ORIGIN_SPEED);
        }
      }
      if (origin.frame === before.frame || !origin.frame || !state.playing) return;
      const run = skip.current;
      if (run) {
        const passed = skipRecap(run.before, origin.milestones);
        if (passed.length > 0 || origin.frame.tick - run.startTick >= SKIP_TICK_BUDGET) controls.current.endSkip(origin.milestones, origin.frame.tick);
        return;
      }
      const progress = stageProgress(origin.frame, origin.milestones);
      const closest = progress.closest;
      if (!closest || !nearTransition(closest.partial) || slowedKeys.current.has(closest.key)) return;
      slowedKeys.current.add(closest.key);
      if (origin.speed > CALM_ORIGIN_SPEED) controls.current.apply(slower(origin.speed));
    });
  }, []);

  useEffect(() => {
    if (!card) return;
    const timer = setTimeout(() => {
      setCard(null);
      if (card.kind === "milestone") controls.current.restore();
    }, PACING_CARD_MS);
    return () => clearTimeout(timer);
  }, [card]);

  const startSkip = () => {
    const origin = originState();
    if (!origin.frame) return;
    skip.current = { before: origin.milestones.slice(), startTick: origin.frame.tick };
    setSkipping(true);
    setCard(null);
    apply(SKIP_ORIGIN_SPEED);
  };

  const stopSkip = () => {
    const origin = originState();
    endSkip(origin.milestones, origin.frame?.tick ?? 0);
  };

  const keep = () => {
    owned.current = NO_OWNED_SPEED;
    setCard(null);
  };

  const speedUp = () => {
    const current = originState().speed;
    const target = restoreTarget(owned.current, current) ?? faster(current);
    owned.current = NO_OWNED_SPEED;
    setCard(null);
    sim.setOriginSpeed(target);
  };

  return (
    <div className="origin-pacing">
      <EvolutionBar />
      <div className="origin-pacing__row">
        {showSpeedHint(speed, pickedFaster) && !skipping && (
          <span className="origin-pacing__hint glass" role="note">
            Press <kbd>4</kbd> or <kbd>5</kbd> to let generations pass faster
          </span>
        )}
        {skipping ? (
          <button type="button" className="hud-btn hud-btn--small origin-pacing__skip" onClick={stopSkip}>
            Skipping to the next stage… Stop
          </button>
        ) : (
          <button
            type="button"
            className="hud-btn hud-btn--small origin-pacing__skip"
            disabled={!ready || allReached}
            onClick={startSkip}
            title="Run at Epochs until the next stage, then show what changed"
          >
            Skip ahead
          </button>
        )}
      </div>
      {card && <CardView card={card} onKeep={keep} onFaster={speedUp} onClose={() => setCard(null)} />}
    </div>
  );
}

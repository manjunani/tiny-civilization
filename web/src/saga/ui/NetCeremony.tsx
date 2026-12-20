import { useEffect, useMemo } from "react";
import { NET_TOPIC_LABELS } from "../../sim/scenarios";
import type { CivEvent, NetQuestion, NetTopic } from "../../sim/types";
import { useCivStore } from "../../store";
import { Icon } from "../../ui/Icon";
import { ceremonyView, PHASE_LABELS, pickLiveCeremony, type CeremonyAnswer, type CeremonyLookups, type CeremonyView } from "../ceremony";
import { useCeremonyStore } from "../ceremonyStore";
import "./saga-live.css";
import { useThrottledCiv } from "../../sim/useThrottled";

const NO_QUESTIONS: NetQuestion[] = [];

export function useCeremonyLookups(): CeremonyLookups {
  const settlements = useThrottledCiv((state) => state.frame?.settlements);
  const names = useCivStore((state) => state.citizenNames);
  return useMemo(
    () => ({
      place: (id: number) => settlements?.find((entry) => entry.id === id)?.name ?? null,
      name: (id: number) => names[id] ?? null,
    }),
    [settlements, names],
  );
}

function AnswerRow({ answer, decided }: { answer: CeremonyAnswer; decided: boolean }) {
  const percent = Math.round(answer.share * 100);
  return (
    <li className="ceremony-answer" data-chosen={answer.chosen}>
      <div className="ceremony-answer__head">
        <strong className="ceremony-answer__by">{answer.by}</strong>
        {answer.reputation.label && (
          <span className={`ceremony-rep ceremony-rep--${answer.reputation.tone}`} title="Reputation from earlier ceremonies">
            {answer.reputation.label}
          </span>
        )}
        {answer.chosen && <span className="ceremony-rep ceremony-rep--law">{decided ? "Chosen" : "Chosen, law pending"}</span>}
      </div>
      {answer.text.length > 0 && <p className="ceremony-answer__text">“{answer.text}”</p>}
      <div className="ceremony-bar" role="meter" aria-label={`${answer.by}: ${answer.votes} votes`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <span className="ceremony-bar__fill" style={{ transform: `scaleX(${answer.share})` }} />
      </div>
      <span className="ceremony-answer__votes mono">
        {answer.votes} {answer.votes === 1 ? "voice" : "voices"}
        {answer.votes > 0 ? ` · ${percent}%` : ""}
      </span>
    </li>
  );
}

export function CeremonyBody({ view, showOutcome = true }: { view: CeremonyView; showOutcome?: boolean }) {
  const decided = view.phase === "chosen" || view.phase === "folly";
  const topic = NET_TOPIC_LABELS[view.topic as NetTopic] ?? view.topic;
  return (
    <div className="ceremony-body" data-phase={view.phase}>
      {view.question.length > 0 && <p className="ceremony-body__question">“{view.question}”</p>}
      <p className="ceremony-body__meta">
        {topic}
        {view.place ? ` · ${view.place}` : ""}
        {view.askerName ? ` · asked by ${view.askerName}` : ""}
      </p>
      {view.countdown && (
        <p className="ceremony-body__countdown" aria-live="polite">
          <Icon name="flag" size={12} />
          {view.countdown}
        </p>
      )}
      {view.answers.length > 0 ? (
        <ol className="ceremony-answers">
          {view.answers.map((answer) => (
            <AnswerRow key={answer.citizen} answer={answer} decided={decided} />
          ))}
        </ol>
      ) : (
        view.phase === "asked" && <p className="ceremony-body__waiting">Agents may answer until the ceremony. The people will weigh every answer by how much they trust whoever gave it.</p>
      )}
      {showOutcome && (decided || view.phase === "oracle" || view.phase === "unanswered") && (
        <p className={`ceremony-body__outcome ceremony-body__outcome--${view.phase}`}>{view.headline}</p>
      )}
    </div>
  );
}

export function NetCeremonyMoment() {
  const questions = useCivStore((state) => state.frame?.net_questions ?? NO_QUESTIONS);
  const now = useCivStore((state) => state.frame?.tick ?? 0);
  const events = useThrottledCiv((state) => state.events);
  const terrain = useCivStore((state) => state.terrain);
  const lookups = useCeremonyLookups();
  const dismissed = useCeremonyStore((state) => state.dismissed);
  const pinned = useCeremonyStore((state) => state.pinned);
  const dismiss = useCeremonyStore((state) => state.dismiss);

  useEffect(() => {
    useCeremonyStore.getState().reset();
  }, [terrain]);

  const view = useMemo(() => {
    const log: readonly CivEvent[] = events;
    if (pinned !== null) {
      const question = questions.find((entry) => entry.id === pinned);
      if (question) return ceremonyView(question, now, log, lookups);
    }
    return pickLiveCeremony(questions, now, log, lookups, new Set(dismissed));
  }, [questions, now, events, lookups, dismissed, pinned]);

  if (!view) return null;
  return (
    <section className="ceremony-moment glass" aria-labelledby={`ceremony-${view.id}`} data-phase={view.phase}>
      <header className="ceremony-moment__head">
        <span className="ceremony-moment__overline">
          <Icon name="globe" size={12} />
          The Net ceremony · {PHASE_LABELS[view.phase]}
        </span>
        <button type="button" className="hud-btn hud-btn--small hud-btn--quiet" onClick={() => dismiss(view.id)} aria-label="Hide this ceremony">
          <Icon name="close" size={12} />
        </button>
      </header>
      <h2 id={`ceremony-${view.id}`} className="ceremony-moment__title">
        {view.headline}
      </h2>
      <CeremonyBody view={view} showOutcome={false} />
    </section>
  );
}

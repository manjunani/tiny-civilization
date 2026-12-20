import { useMemo } from "react";
import { ceremonyView, PHASE_LABELS, type CeremonyPhase } from "../saga/ceremony";
import { useCeremonyStore } from "../saga/ceremonyStore";
import { CeremonyBody, useCeremonyLookups } from "../saga/ui/NetCeremony";
import { NET_TOPIC_LABELS } from "../sim/scenarios";
import type { NetQuestion } from "../sim/types";
import { useCivStore } from "../store";
import { answerLabel, describeAnswer } from "./format";
import { Icon } from "./Icon";
import { countdownText, netStartExplanation, nextQuestionText, oracleAnswerTick } from "./netStatus";
import { useThrottledCiv } from "../sim/useThrottled";

const NO_QUESTIONS: NetQuestion[] = [];
const NO_TECH: string[] = [];
const PHASE_TONE: Record<CeremonyPhase, string> = {
  asked: "watch",
  answering: "watch",
  vote: "watch",
  chosen: "good",
  folly: "bad",
  oracle: "neutral",
  unanswered: "neutral",
};

function hasCeremony(question: NetQuestion): boolean {
  return question.vote_tick !== undefined || (question.answers?.length ?? 0) > 0 || question.chosen !== undefined;
}

function QuestionRow({ question, now, agentsPresent, patience }: { question: NetQuestion; now: number; agentsPresent: boolean; patience: number | null }) {
  const settlementName = useCivStore((state) =>
    question.settlement === null
      ? null
      : (state.frame?.settlements.find((entry) => entry.id === question.settlement)?.name ?? null),
  );
  const events = useThrottledCiv((state) => state.events);
  const lookups = useCeremonyLookups();
  const pin = useCeremonyStore((state) => state.pin);
  const ceremony = useMemo(() => (hasCeremony(question) ? ceremonyView(question, now, events, lookups) : null), [question, now, events, lookups]);
  const answer = describeAnswer(question.answered, question.answered_by);
  const open = answer.kind === "open";
  const tone = ceremony ? PHASE_TONE[ceremony.phase] : open ? "watch" : answer.kind === "oracle" ? "neutral" : "good";
  return (
    <li className="net-question">
      <span className="net-question__topic">{NET_TOPIC_LABELS[question.topic] ?? question.topic}</span>
      <span className="net-question__where">
        {question.settlement === null ? "Whole world" : (settlementName ?? `Settlement #${question.settlement}`)}
        <span className="mono"> · t{question.tick}</span>
      </span>
      <span className={`badge badge--${tone}`}>{ceremony ? PHASE_LABELS[ceremony.phase] : answerLabel(answer)}</span>
      {ceremony ? (
        <div className="net-ceremony-row">
          <CeremonyBody view={ceremony} />
          <button type="button" className="btn btn--small net-ceremony-row__watch" onClick={() => pin(question.id)}>
            Show the ceremony
          </button>
        </div>
      ) : (
        <>
          {question.text && <span className="net-question__text">“{question.text}”</span>}
          {open && <span className="net-question__countdown">Open to agents: {countdownText(oracleAnswerTick(question, agentsPresent, patience) - now)}.</span>}
        </>
      )}
    </li>
  );
}

export function NetPanel() {
  const questions = useCivStore((state) => state.frame?.net_questions ?? NO_QUESTIONS);
  const rung = useCivStore((state) => state.frame?.stats.escape_rung ?? 0);
  const technologies = useCivStore((state) => state.frame?.stats.technologies ?? NO_TECH);
  const agents = useCivStore((state) => state.frame?.stats.agents ?? 0);
  const now = useCivStore((state) => state.frame?.tick ?? 0);
  const status = useCivStore((state) => state.frame?.net_status);
  const conditions = useCivStore((state) => status ?? (state.frame as { net_conditions?: unknown } | null)?.net_conditions ?? null);
  const ordered = useMemo(() => questions.slice().sort((a, b) => b.tick - a.tick || b.id - a.id), [questions]);
  const answered = questions.filter((question) => describeAnswer(question.answered, question.answered_by).kind !== "open").length;
  const waiting = netStartExplanation({ rung, technologies, agents }, conditions);
  const nextQuestion = nextQuestionText(status, now);
  const patience = status?.oracle_patience_days ?? null;
  return (
    <section className="card card--net" aria-labelledby="net-title">
      <header className="card__header">
        <Icon name="globe" />
        <h2 id="net-title" className="card__title">
          The Net
        </h2>
        <span className="card__count mono">
          {answered}/{questions.length} answered
        </span>
      </header>
      {ordered.length === 0 ? (
        <p className="empty">{waiting ?? nextQuestion ?? "Contact is open. Linked settlements ask one question a day; the first should arrive within a day."}</p>
      ) : (
        <ul className="net-questions card__scroll">
          {ordered.map((question) => (
            <QuestionRow key={question.id} question={question} now={now} agentsPresent={agents > 0} patience={patience} />
          ))}
        </ul>
      )}
      {ordered.length > 0 && nextQuestion && <p className="hint">{nextQuestion}</p>}
      <p className="hint">Answers are display text from agents or the rule oracle; they are never parsed into actions. At the ceremony the people weigh each answer by how much they trust whoever gave it, and the winner's effect becomes law.</p>
    </section>
  );
}

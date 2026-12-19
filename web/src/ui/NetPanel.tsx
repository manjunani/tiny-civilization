import { useMemo } from "react";
import { NET_TOPIC_LABELS } from "../sim/scenarios";
import type { NetQuestion } from "../sim/types";
import { useCivStore } from "../store";
import { answerLabel, describeAnswer } from "./format";
import { Icon } from "./Icon";

const NO_QUESTIONS: NetQuestion[] = [];
const NET_CONTACT_RUNG = 4;

function QuestionRow({ question }: { question: NetQuestion }) {
  const settlementName = useCivStore((state) =>
    question.settlement === null
      ? null
      : (state.frame?.settlements.find((entry) => entry.id === question.settlement)?.name ?? null),
  );
  const answer = describeAnswer(question.answered, question.answered_by);
  const tone = answer.kind === "open" ? "watch" : answer.kind === "oracle" ? "neutral" : "good";
  return (
    <li className="net-question">
      <span className="net-question__topic">{NET_TOPIC_LABELS[question.topic] ?? question.topic}</span>
      <span className="net-question__where">
        {question.settlement === null ? "Whole world" : (settlementName ?? `Settlement #${question.settlement}`)}
        <span className="mono"> · t{question.tick}</span>
      </span>
      <span className={`badge badge--${tone}`}>{answerLabel(answer)}</span>
    </li>
  );
}

export function NetPanel() {
  const questions = useCivStore((state) => state.frame?.net_questions ?? NO_QUESTIONS);
  const rung = useCivStore((state) => state.frame?.stats.escape_rung ?? 0);
  const ordered = useMemo(() => questions.slice().sort((a, b) => b.tick - a.tick || b.id - a.id), [questions]);
  const answered = questions.filter((question) => describeAnswer(question.answered, question.answered_by).kind !== "open").length;
  if (questions.length === 0 && rung < NET_CONTACT_RUNG) return null;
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
        <p className="empty">Contact is open. Settlements with Radio and Internet will start asking, one question a day.</p>
      ) : (
        <ul className="net-questions card__scroll">
          {ordered.map((question) => (
            <QuestionRow key={question.id} question={question} />
          ))}
        </ul>
      )}
      <p className="hint">Answers are display text from agents or the rule oracle; they are never parsed into actions.</p>
    </section>
  );
}

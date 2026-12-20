import { useEffect, useState } from "react";
import { useCivStore } from "../../store";
import { Icon } from "../../ui/Icon";
import { cooldownLine, optionShare, pollVisible, resultLine, secondsLeft, visibleResult, type VoteRefusal } from "../pollState";
import { usePollStore } from "../pollStore";
import "./saga-live.css";

const REFUSAL_TEXT: Record<VoteRefusal | "offline", string> = {
  "no-poll": "There is no poll open right now.",
  closed: "This poll has closed.",
  "already-voted": "You already voted in this poll.",
  "too-fast": "One moment: one message a second.",
  "unknown-option": "That choice is not in this poll.",
  offline: "Not connected to the server, so the vote was not sent.",
};

function useClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

function timerText(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export function SkyPoll() {
  const live = useCivStore((state) => state.mode === "live");
  const mode = useCivStore((state) => state.frame?.stats.mode ?? null);
  const polls = usePollStore((state) => state.polls);
  const vote = usePollStore((state) => state.vote);
  const [refusal, setRefusal] = useState<string | null>(null);
  const visible = live && pollVisible(polls, mode);
  const now = useClock(visible && (polls.current !== null || polls.result !== null));

  useEffect(() => setRefusal(null), [polls.current?.id]);

  if (!visible) return null;
  const current = polls.current;
  const result = visibleResult(polls, now);
  if (current === null && result === null) return null;

  const left = secondsLeft(polls, now);
  const mine = current !== null && polls.myVote?.poll === current.id ? polls.myVote : null;
  const locked = current === null || left <= 0 || (mine !== null && mine.status !== "refused");
  const cast = (option: number) => {
    const outcome = vote(option);
    setRefusal(outcome === null ? null : REFUSAL_TEXT[outcome]);
  };

  return (
    <section className="sky-poll glass" aria-labelledby="sky-poll-title">
      <header className="sky-poll__head">
        <span className="sky-poll__overline">
          <Icon name="star" size={12} />
          Spectators decide
        </span>
        {current !== null && (
          <span className="sky-poll__timer mono" aria-label={`${left} seconds left`}>
            {timerText(left)}
          </span>
        )}
      </header>
      {current !== null ? (
        <>
          <h2 id="sky-poll-title" className="sky-poll__title">
            What should the sky send?
          </h2>
          <ul className="sky-poll__options">
            {current.options.map((option) => {
              const share = optionShare(option, current);
              const picked = mine?.option === option.index && mine.status !== "refused";
              return (
                <li key={option.index}>
                  <button
                    type="button"
                    className="sky-poll__option"
                    data-picked={picked}
                    disabled={locked}
                    aria-pressed={picked}
                    onClick={() => cast(option.index)}
                  >
                    <span className="sky-poll__fill" style={{ transform: `scaleX(${share})` }} aria-hidden="true" />
                    <span className="sky-poll__label">{option.label}</span>
                    <span className="sky-poll__votes mono">{option.votes}</span>
                  </button>
                  {option.supermajority && <span className="sky-poll__note">Needs two thirds of at least 3 voices.</span>}
                </li>
              );
            })}
          </ul>
          <p className="sky-poll__status" aria-live="polite">
            {refusal ??
              (mine?.status === "accepted"
                ? "Your vote counted. One vote per visitor per poll."
                : mine?.status === "sending"
                  ? "Sending your vote…"
                  : mine?.status === "refused"
                    ? `Not counted: ${mine.error ?? "the server refused it"}.`
                    : `${current.voters} ${current.voters === 1 ? "watcher has" : "watchers have"} voted. One vote per visitor.`)}
          </p>
        </>
      ) : (
        result !== null && (
          <>
            <h2 id="sky-poll-title" className="sky-poll__title">
              {resultLine(result)}
            </h2>
            {cooldownLine(result) && <p className="sky-poll__status">{cooldownLine(result)}</p>}
          </>
        )
      )}
      <p className="sky-poll__hint">Gentle powers only, carried out by the world's own rules. The citizens will wonder what it means.</p>
    </section>
  );
}

import { TICKS_PER_DAY } from "../sim/time";
import type { CivEvent, NetCandidate, NetQuestion } from "../sim/types";

export const CEREMONY_HOURS = 24;
export const CEREMONY_RECENT_TICKS = 2 * TICKS_PER_DAY;

export type CeremonyPhase = "asked" | "answering" | "vote" | "chosen" | "folly" | "oracle" | "unanswered";

export const PENDING_PHASES: ReadonlySet<CeremonyPhase> = new Set(["asked", "answering", "vote"]);
export const DECIDED_PHASES: ReadonlySet<CeremonyPhase> = new Set(["chosen", "folly", "oracle"]);

export interface Reputation {
  citizen: number;
  trusted: boolean;
  charlatan: boolean;
  chosen: number;
  follies: number;
  label: string | null;
  tone: "good" | "bad" | "neutral";
}

export interface CeremonyAnswer {
  citizen: number;
  by: string;
  text: string;
  votes: number;
  share: number;
  chosen: boolean;
  reputation: Reputation;
}

export interface CeremonyView {
  id: number;
  phase: CeremonyPhase;
  topic: string;
  question: string;
  settlement: number | null;
  place: string | null;
  askerName: string | null;
  voteTick: number | null;
  ticksLeft: number;
  countdown: string | null;
  answers: CeremonyAnswer[];
  totalVotes: number;
  chosen: CeremonyAnswer | null;
  outcome: string | null;
  headline: string;
}

export interface CeremonyLookups {
  place(settlement: number): string | null;
  name(citizen: number): string | null;
}

const NO_LOOKUPS: CeremonyLookups = { place: () => null, name: () => null };
const FOLLY_TEXT = /did not help|led (them|people) astray/i;

function wholeOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

function votesOf(value: unknown): number {
  return wholeOrNull(value) ?? 0;
}

export function reputationOf(citizen: number, events: readonly CivEvent[]): Reputation {
  let trusted = false;
  let charlatan = false;
  let lastVerdict = -1;
  let chosen = 0;
  let follies = 0;
  for (const event of events) {
    if (!Array.isArray(event.citizens) || event.citizens[0] !== citizen) continue;
    if (event.kind === "NetCeremony") chosen += 1;
    else if (event.kind === "NetFolly") follies += 1;
    else if ((event.kind === "OracleTrusted" || event.kind === "Charlatan") && event.tick >= lastVerdict) {
      lastVerdict = event.tick;
      trusted = event.kind === "OracleTrusted";
      charlatan = event.kind === "Charlatan";
    }
  }
  let label: string | null = null;
  let tone: Reputation["tone"] = "neutral";
  if (trusted) {
    label = "Trusted oracle";
    tone = "good";
  } else if (charlatan) {
    label = "Charlatan";
    tone = "bad";
  } else if (chosen > 0 || follies > 0) {
    const parts = [chosen > 0 ? `${chosen} chosen` : null, follies > 0 ? `${follies} ${follies === 1 ? "folly" : "follies"}` : null].filter(Boolean);
    label = parts.join(" · ");
    tone = chosen > follies ? "good" : follies > chosen ? "bad" : "neutral";
  }
  return { citizen, trusted, charlatan, chosen, follies, label, tone };
}

export function countdownWords(ticksLeft: number, ticksPerDay: number = TICKS_PER_DAY): string {
  if (!(ticksLeft > 0)) return "now";
  const days = Math.floor(ticksLeft / ticksPerDay);
  const hours = Math.ceil(ticksLeft - days * ticksPerDay);
  const parts = [days > 0 ? `${days} d` : null, hours > 0 ? `${hours} h` : null].filter(Boolean);
  return `in ${parts.join(" ")}`;
}

function voteTickOf(question: NetQuestion): number | null {
  const vote = wholeOrNull(question.vote_tick);
  if (vote !== null && vote > 0) return vote;
  const due = wholeOrNull(question.oracle_due_tick);
  return due !== null && due > 0 ? due : null;
}

function isAnswered(question: NetQuestion): boolean {
  const answered = question.answered;
  return answered !== null && answered !== undefined && answered !== false;
}

function follyFor(question: NetQuestion, chosen: number | null, place: string | null, events: readonly CivEvent[], after: number): boolean {
  if (typeof question.outcome === "string" && FOLLY_TEXT.test(question.outcome)) return true;
  if (chosen === null) return false;
  return events.some(
    (event) =>
      event.kind === "NetFolly" &&
      Array.isArray(event.citizens) &&
      event.citizens[0] === chosen &&
      event.tick >= after &&
      (place === null || typeof event.text !== "string" || event.text.includes(place)),
  );
}

export function ceremonyPhase(question: NetQuestion, now: number, events: readonly CivEvent[] = [], place: string | null = null): CeremonyPhase {
  const answers = Array.isArray(question.answers) ? question.answers : [];
  const chosen = wholeOrNull(question.chosen);
  const voteTick = voteTickOf(question);
  const after = voteTick ?? question.tick ?? 0;
  if (chosen !== null) return follyFor(question, chosen, place, events, after) ? "folly" : "chosen";
  if (typeof question.outcome === "string" && FOLLY_TEXT.test(question.outcome)) return "folly";
  if (isAnswered(question)) return answers.length === 0 && wholeOrNull(question.answered_by) === null ? "oracle" : "chosen";
  if (voteTick !== null && now < voteTick) return answers.length > 0 ? "answering" : "asked";
  if (voteTick === null) return answers.length > 0 ? "answering" : "asked";
  return answers.length > 0 ? "vote" : "unanswered";
}

function cleanAnswers(raw: unknown): NetCandidate[] {
  if (!Array.isArray(raw)) return [];
  const result: NetCandidate[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const candidate = entry as Partial<NetCandidate>;
    const citizen = wholeOrNull(candidate.citizen);
    if (citizen === null || result.some((known) => known.citizen === citizen)) continue;
    result.push({
      citizen,
      by: typeof candidate.by === "string" ? candidate.by : "",
      text: typeof candidate.text === "string" ? candidate.text : "",
      votes: votesOf(candidate.votes),
    });
  }
  return result;
}

function headlineFor(phase: CeremonyPhase, place: string | null, answers: readonly CeremonyAnswer[], chosen: CeremonyAnswer | null, outcome: string | null): string {
  const where = place ?? "A settlement";
  switch (phase) {
    case "asked":
      return `${where} asks The Net`;
    case "answering":
      return `${answers.length} ${answers.length === 1 ? "answer" : "answers"} from beyond so far`;
    case "vote":
      return `${where} is weighing the answers`;
    case "chosen":
      return outcome ?? (chosen ? `${where} made ${chosen.by || "an agent"}'s answer its law` : `${where} has its answer`);
    case "folly":
      return outcome ?? `${where} followed ${chosen?.by || "an agent"}'s answer, and it did not help`;
    case "oracle":
      return "The rule oracle answered";
    case "unanswered":
      return "Nobody from beyond answered in time";
  }
}

export function ceremonyView(question: NetQuestion, now: number, events: readonly CivEvent[] = [], lookups: CeremonyLookups = NO_LOOKUPS): CeremonyView {
  const settlement = wholeOrNull(question.settlement);
  const place = settlement === null ? null : lookups.place(settlement);
  const phase = ceremonyPhase(question, now, events, place);
  const chosenId = wholeOrNull(question.chosen);
  const raw = cleanAnswers(question.answers);
  const totalVotes = raw.reduce((sum, entry) => sum + entry.votes, 0);
  const answers: CeremonyAnswer[] = raw
    .map((entry) => ({
      citizen: entry.citizen,
      by: entry.by || lookups.name(entry.citizen) || `Agent #${entry.citizen}`,
      text: entry.text,
      votes: entry.votes,
      share: totalVotes > 0 ? entry.votes / totalVotes : 0,
      chosen: entry.citizen === chosenId,
      reputation: reputationOf(entry.citizen, events),
    }))
    .sort((a, b) => Number(b.chosen) - Number(a.chosen) || b.votes - a.votes || a.citizen - b.citizen);
  const chosen = answers.find((entry) => entry.chosen) ?? null;
  const voteTick = voteTickOf(question);
  const ticksLeft = voteTick === null ? 0 : Math.max(0, voteTick - now);
  const pending = PENDING_PHASES.has(phase);
  const countdown = pending && voteTick !== null ? (ticksLeft > 0 ? `The ceremony is ${countdownWords(ticksLeft)}` : "The ceremony is under way") : null;
  const asker = wholeOrNull(question.asker);
  const outcome = typeof question.outcome === "string" && question.outcome.trim().length > 0 ? question.outcome.trim() : null;
  return {
    id: question.id,
    phase,
    topic: String(question.topic ?? ""),
    question: typeof question.text === "string" && question.text.trim().length > 0 ? question.text.trim() : "",
    settlement,
    place,
    askerName: asker === null ? null : lookups.name(asker),
    voteTick,
    ticksLeft,
    countdown,
    answers,
    totalVotes,
    chosen,
    outcome,
    headline: headlineFor(phase, place, answers, chosen, outcome),
  };
}

export function isLiveCeremony(view: CeremonyView, now: number): boolean {
  if (PENDING_PHASES.has(view.phase)) return view.phase !== "asked" || view.voteTick !== null;
  if (view.phase === "chosen" || view.phase === "folly") return view.voteTick === null ? false : now - view.voteTick <= CEREMONY_RECENT_TICKS;
  return false;
}

export function pickLiveCeremony(
  questions: readonly NetQuestion[],
  now: number,
  events: readonly CivEvent[] = [],
  lookups: CeremonyLookups = NO_LOOKUPS,
  dismissed: ReadonlySet<number> = new Set(),
): CeremonyView | null {
  let best: CeremonyView | null = null;
  for (const question of questions) {
    if (dismissed.has(question.id)) continue;
    if (!Array.isArray(question.answers) && wholeOrNull(question.vote_tick) === null) continue;
    const view = ceremonyView(question, now, events, lookups);
    if (!isLiveCeremony(view, now)) continue;
    if (best === null || rank(view) > rank(best) || (rank(view) === rank(best) && (view.voteTick ?? 0) > (best.voteTick ?? 0))) best = view;
  }
  return best;
}

function rank(view: CeremonyView): number {
  switch (view.phase) {
    case "vote":
      return 5;
    case "chosen":
    case "folly":
      return 4;
    case "answering":
      return 3;
    case "asked":
      return 2;
    default:
      return 0;
  }
}

export const PHASE_LABELS: Record<CeremonyPhase, string> = {
  asked: "Asked",
  answering: "Answers arriving",
  vote: "Voting",
  chosen: "Law chosen",
  folly: "False answer",
  oracle: "Oracle answered",
  unanswered: "Unanswered",
};

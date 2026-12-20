import { TICKS_PER_DAY } from "../sim/time";
import type { NetQuestion, NetStatus } from "../sim/types";

export const NET_RUNG = 4;
export const ORACLE_DAYS = 3;
export const ORACLE_DAYS_WITH_AGENTS = 5;

export interface NetWorld {
  rung: number;
  technologies: readonly string[];
  agents: number;
}

export function oracleAnswerTick(
  question: Pick<NetQuestion, "tick" | "oracle_due_tick">,
  agentsPresent: boolean,
  patienceDays: number | null = null,
  ticksPerDay: number = TICKS_PER_DAY,
): number {
  if (question.oracle_due_tick !== undefined && question.oracle_due_tick > 0) return question.oracle_due_tick;
  const days = patienceDays !== null && patienceDays > 0 ? patienceDays : agentsPresent ? ORACLE_DAYS_WITH_AGENTS : ORACLE_DAYS;
  return question.tick + days * ticksPerDay;
}

export function nextQuestionText(status: NetStatus | undefined, now: number, ticksPerDay: number = TICKS_PER_DAY): string | null {
  if (!status?.asking || status.next_question_tick === null) return null;
  const left = status.next_question_tick - now;
  if (left <= 0) return "The next question is due now.";
  const hours = left % ticksPerDay;
  const days = Math.floor(left / ticksPerDay);
  return `The next question is due in ${days > 0 ? `${days} d ` : ""}${hours} h.`;
}

export function countdownText(ticksLeft: number, ticksPerDay: number = TICKS_PER_DAY): string {
  if (ticksLeft <= 0) return "the oracle answers any moment";
  const days = Math.floor(ticksLeft / ticksPerDay);
  const hours = ticksLeft % ticksPerDay;
  const parts = [days > 0 ? `${days} d` : null, hours > 0 ? `${hours} h` : null].filter(Boolean);
  return `the oracle answers in ${parts.join(" ")}`;
}

function conditionText(conditions: unknown): string | null {
  if (typeof conditions === "string") return conditions.trim() || null;
  if (typeof conditions !== "object" || conditions === null) return null;
  const record = conditions as Record<string, unknown>;
  if (typeof record.asking === "boolean" && Array.isArray(record.waiting_for)) {
    const waiting = record.waiting_for.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
    if (record.asking || waiting.length === 0) return null;
    return `The Net opens when the civilization has ${waiting.join("; ")}. Until then nobody asks. Once it opens, each linked settlement asks one question a day and the answers show here.`;
  }
  for (const key of ["text", "reason", "explanation", "summary"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return null;
}

export function netStartExplanation(world: NetWorld, serverConditions: unknown = null): string | null {
  const server = typeof serverConditions === "object" && serverConditions !== null ? (serverConditions as { asking?: unknown }) : null;
  if (server?.asking === true) return null;
  const fromServer = conditionText(serverConditions);
  if (fromServer) return fromServer;
  const hasInternet = world.technologies.includes("Internet");
  const relay = world.rung >= NET_RUNG;
  if (hasInternet && relay) return null;
  const now = [hasInternet ? "Internet is known" : "no settlement knows Internet yet", `the ladder is on rung ${world.rung}`].join(", ");
  return `The Net opens once a settlement knows Internet and the Escape Ladder reaches rung ${NET_RUNG} (Relay). Now: ${now}. Then each linked settlement asks one question a day about its most pressing problem, and the answers show here. A question nobody answers goes to the rule oracle after ${ORACLE_DAYS} days, or ${ORACLE_DAYS_WITH_AGENTS} if an agent is in the world.`;
}

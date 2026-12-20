import { SKY_POWERS, type SkyPower } from "../sim/types";

export const POLL_MAX_OPTIONS = 8;
export const POLL_SEND_GAP_MS = 1100;
export const POLL_RESULT_SHOW_MS = 45_000;
export const POLL_MAX_SECONDS = 3600;
export const VOTE_REPLY_WAIT_MS = 3000;
export const VOTE_NO_REPLY = "the server did not answer in time; you can vote again";

export interface PollOption {
  index: number;
  power: SkyPower;
  label: string;
  votes: number;
  supermajority: boolean;
}

export interface OpenPoll {
  id: number;
  options: PollOption[];
  endsAt: number;
  voters: number;
}

export type VoteStatus = "sending" | "accepted" | "refused";

export interface MyVote {
  poll: number;
  option: number;
  status: VoteStatus;
  error: string | null;
}

export interface PollResult {
  poll: number;
  winner: SkyPower | null;
  label: string | null;
  votes: number;
  voters: number;
  applied: boolean;
  note: string;
  at: number;
}

export interface PollState {
  available: boolean;
  current: OpenPoll | null;
  myVote: MyVote | null;
  result: PollResult | null;
  lastSentAt: number | null;
}

export const EMPTY_POLLS: PollState = { available: false, current: null, myVote: null, result: null, lastSentAt: null };

type Loose = Record<string, unknown>;

function isRecord(value: unknown): value is Loose {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function whole(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

function label(value: unknown): string {
  return typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}]/gu, "").slice(0, 40) : "";
}

function power(value: unknown): SkyPower | null {
  return typeof value === "string" && (SKY_POWERS as readonly string[]).includes(value) ? (value as SkyPower) : null;
}

export const SKY_LABELS: Record<SkyPower, string> = {
  Rain: "rain",
  ClearSkies: "clear skies",
  Harvest: "a good harvest",
  Blessing: "a blessing",
  Festival: "a festival",
  Meteor: "a falling star",
};

function readOption(raw: unknown): PollOption | null {
  if (!isRecord(raw)) return null;
  const index = whole(raw.index);
  const sky = power(raw.power);
  if (index === null || sky === null) return null;
  return { index, power: sky, label: label(raw.label) || SKY_LABELS[sky], votes: whole(raw.votes) ?? 0, supermajority: raw.supermajority === true };
}

export function isPollMessage(value: unknown): value is Loose {
  return isRecord(value) && (value.type === "poll" || value.type === "poll_result" || value.type === "vote_result");
}

export function receivePoll(state: PollState, message: unknown, now: number): PollState {
  if (!isRecord(message) || !isRecord(message.poll)) return state;
  const raw = message.poll;
  const id = whole(raw.id);
  if (id === null || !Array.isArray(raw.options)) return state;
  const options: PollOption[] = [];
  for (const entry of raw.options.slice(0, POLL_MAX_OPTIONS)) {
    const option = readOption(entry);
    if (option !== null && !options.some((known) => known.index === option.index)) options.push(option);
  }
  if (options.length === 0) return state;
  const seconds = Math.min(whole(raw.seconds_left) ?? 0, POLL_MAX_SECONDS);
  const current: OpenPoll = { id, options, endsAt: now + seconds * 1000, voters: whole(raw.voters) ?? 0 };
  const sameVote = state.myVote !== null && state.myVote.poll === id ? state.myVote : null;
  const result = state.result !== null && state.result.poll === id ? null : state.result;
  return { ...state, available: true, current, myVote: sameVote, result };
}

export function receiveVoteResult(state: PollState, message: unknown): PollState {
  if (!isRecord(message)) return state;
  const poll = whole(message.poll);
  const vote = state.myVote;
  if (poll === null || vote === null || vote.poll !== poll) return state;
  if (message.ok === true) return { ...state, myVote: { ...vote, status: "accepted", error: null } };
  const error = typeof message.error === "string" && message.error.trim().length > 0 ? message.error.slice(0, 160) : "the vote was not counted";
  return { ...state, myVote: { ...vote, status: "refused", error } };
}

export function receivePollResult(state: PollState, message: unknown, now: number): PollState {
  if (!isRecord(message)) return state;
  const poll = whole(message.poll);
  if (poll === null) return state;
  const winner = power(message.winner);
  const note = typeof message.note === "string" ? message.note.replace(/[\p{Cc}\p{Cf}]/gu, "").slice(0, 200) : "";
  const result: PollResult = {
    poll,
    winner,
    label: winner === null ? null : label(message.label) || SKY_LABELS[winner],
    votes: whole(message.votes) ?? 0,
    voters: whole(message.voters) ?? 0,
    applied: message.applied === true,
    note,
    at: now,
  };
  const current = state.current !== null && state.current.id === poll ? null : state.current;
  return { ...state, available: true, current, result };
}

export function receivePollMessage(state: PollState, message: unknown, now: number): PollState {
  if (!isRecord(message)) return state;
  if (message.type === "poll") return receivePoll(state, message, now);
  if (message.type === "vote_result") return receiveVoteResult(state, message);
  if (message.type === "poll_result") return receivePollResult(state, message, now);
  return state;
}

export function secondsLeft(state: PollState, now: number): number {
  if (state.current === null) return 0;
  return Math.max(0, Math.ceil((state.current.endsAt - now) / 1000));
}

export type VoteRefusal = "no-poll" | "closed" | "already-voted" | "too-fast" | "unknown-option";

export function voteRefusal(state: PollState, option: number, now: number): VoteRefusal | null {
  const current = state.current;
  if (current === null) return "no-poll";
  if (now >= current.endsAt) return "closed";
  if (state.myVote !== null && state.myVote.poll === current.id && state.myVote.status !== "refused") return "already-voted";
  if (state.lastSentAt !== null && now - state.lastSentAt < POLL_SEND_GAP_MS) return "too-fast";
  if (!current.options.some((entry) => entry.index === option)) return "unknown-option";
  return null;
}

export interface CastVote {
  state: PollState;
  message: string | null;
  refusal: VoteRefusal | null;
}

export function castVote(state: PollState, option: number, now: number): CastVote {
  const refusal = voteRefusal(state, option, now);
  if (refusal !== null || state.current === null) return { state, message: null, refusal: refusal ?? "no-poll" };
  const poll = state.current.id;
  return {
    state: { ...state, myVote: { poll, option, status: "sending", error: null }, lastSentAt: now },
    message: JSON.stringify({ type: "vote", poll, option }),
    refusal: null,
  };
}

export function expireStuckVote(state: PollState, now: number): PollState {
  const vote = state.myVote;
  if (vote === null || vote.status !== "sending" || state.lastSentAt === null) return state;
  if (now - state.lastSentAt < VOTE_REPLY_WAIT_MS) return state;
  return { ...state, myVote: { ...vote, status: "refused", error: VOTE_NO_REPLY } };
}

export function visibleResult(state: PollState, now: number): PollResult | null {
  const result = state.result;
  if (result === null || now - result.at > POLL_RESULT_SHOW_MS) return null;
  return result;
}

export function optionShare(option: PollOption, poll: OpenPoll): number {
  const total = poll.options.reduce((sum, entry) => sum + entry.votes, 0);
  return total === 0 ? 0 : option.votes / total;
}

export function resultLine(result: PollResult): string {
  if (result.winner === null) return result.note || "No choice won enough voices; the sky stayed silent.";
  const voices = `${result.votes} of ${result.voters} ${result.voters === 1 ? "voice" : "voices"}`;
  if (!result.applied) return `The sky chose ${result.label ?? SKY_LABELS[result.winner]} (${voices}), but ${result.note || "it could not be done"}.`;
  return `The sky has decided: ${result.label ?? SKY_LABELS[result.winner]} (${voices}).`;
}

export function cooldownLine(result: PollResult): string | null {
  if (result.winner === null || !result.applied) return null;
  return result.winner === "Meteor" ? "A falling star rests for an hour before it can be chosen again." : "The winner rests for 20 minutes before it can be chosen again.";
}

export function pollVisible(state: PollState, mode: string | null | undefined): boolean {
  return state.available && mode === "Directive";
}

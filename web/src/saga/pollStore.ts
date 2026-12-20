import { create } from "zustand";
import { castVote, EMPTY_POLLS, expireStuckVote, receivePollMessage, VOTE_REPLY_WAIT_MS, type PollState, type VoteRefusal } from "./pollState";

type Sender = (text: string) => boolean;

let sender: Sender | null = null;
let replyTimer: ReturnType<typeof setTimeout> | null = null;

function stopReplyTimer(): void {
  if (replyTimer !== null) clearTimeout(replyTimer);
  replyTimer = null;
}

export function bindPollSender(send: Sender | null): void {
  sender = send;
}

interface PollStore {
  polls: PollState;
  receive(message: unknown): void;
  vote(option: number): VoteRefusal | "offline" | null;
  expire(now?: number): void;
  reset(): void;
}

export const usePollStore = create<PollStore>()((set, get) => ({
  polls: EMPTY_POLLS,
  receive: (message) => set((state) => ({ polls: receivePollMessage(state.polls, message, Date.now()) })),
  vote: (option) => {
    const attempt = castVote(get().polls, option, Date.now());
    if (attempt.message === null) return attempt.refusal;
    if (sender === null || !sender(attempt.message)) return "offline";
    set({ polls: attempt.state });
    stopReplyTimer();
    replyTimer = setTimeout(() => {
      replyTimer = null;
      get().expire();
    }, VOTE_REPLY_WAIT_MS + 50);
    return null;
  },
  expire: (now = Date.now()) => set((state) => {
    const polls = expireStuckVote(state.polls, now);
    return polls === state.polls ? state : { polls };
  }),
  reset: () => {
    stopReplyTimer();
    set({ polls: EMPTY_POLLS });
  },
}));

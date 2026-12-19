import type { Frame } from "../sim/types";
import type { StoryMainToWorker, StoryRequest, StoryResultOf, StoryWorkerToMain } from "./contract";
import { normalizeContactList } from "./normalize";
import { useStoryStore } from "./storyStore";

const REQUEST_TIMEOUT_MS = 6000;

type Post = (message: StoryMainToWorker) => boolean;

interface Waiter {
  kind: StoryRequest["kind"];
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

let post: Post = () => false;
let counter = 0;
const waiters = new Map<number, Waiter>();

export function bindStoryPost(next: Post): void {
  post = next;
}

export function isStoryMessage(message: { type: string }): message is StoryWorkerToMain {
  return message.type === "story";
}

export function handleStoryMessage(message: StoryWorkerToMain): void {
  const waiter = waiters.get(message.requestId);
  if (!waiter) return;
  waiters.delete(message.requestId);
  clearTimeout(waiter.timer);
  useStoryStore.getState().setPreview(message.preview);
  if (message.error !== null || message.result === null) {
    waiter.reject(new Error(message.error ?? "The simulation returned nothing."));
    return;
  }
  if (message.result.kind !== waiter.kind) {
    waiter.reject(new Error(`Expected a ${waiter.kind} answer, got ${message.result.kind}.`));
    return;
  }
  waiter.resolve(message.result.value);
}

export function askStory<R extends StoryRequest>(request: R): Promise<StoryResultOf<R["kind"]>> {
  return new Promise((resolve, reject) => {
    const requestId = ++counter;
    const timer = setTimeout(() => {
      waiters.delete(requestId);
      reject(new Error("The simulation did not answer in time."));
    }, REQUEST_TIMEOUT_MS);
    waiters.set(requestId, { kind: request.kind, resolve: resolve as (value: unknown) => void, reject, timer });
    if (!post({ type: "story", requestId, request })) {
      clearTimeout(timer);
      waiters.delete(requestId);
      reject(new Error("Story data exists only for a local world."));
    }
  });
}

export function cancelStoryRequests(): void {
  for (const waiter of waiters.values()) {
    clearTimeout(waiter.timer);
    waiter.reject(new Error("The world was reset."));
  }
  waiters.clear();
}

export function observeStoryFrame(frame: Frame): void {
  if (frame.contact && frame.contact.length > 0) useStoryStore.getState().addContact(frame.contact);
}

export async function fetchLiveContact(baseUrl: string, fetcher: typeof fetch = fetch): Promise<void> {
  const response = await fetcher(`${baseUrl}/api/contact`, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`The server answered ${response.status} for /api/contact.`);
  useStoryStore.getState().addContact(normalizeContactList((await response.json()) as unknown));
}

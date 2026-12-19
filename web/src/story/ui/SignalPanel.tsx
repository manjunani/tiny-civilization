import { useEffect, useState } from "react";
import { useCivStore } from "../../store";
import { boxHasSpoken } from "../contact";
import { fetchLiveContact } from "../storyController";
import { useStoryStore } from "../storyStore";

const LIVE_REFRESH_MS = 10_000;
const SHOWN_MESSAGES = 30;

export function useBoxHasSpoken(): boolean {
  const route = useCivStore((state) => state.frame?.stats.escape_route ?? null);
  const count = useStoryStore((state) => state.contact.length);
  return boxHasSpoken(route, count);
}

export function SignalPopover() {
  const mode = useCivStore((state) => state.mode);
  const liveUrl = useCivStore((state) => state.liveUrl);
  const route = useCivStore((state) => state.frame?.stats.escape_route ?? null);
  const contact = useStoryStore((state) => state.contact);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== "live") return;
    const refresh = () =>
      fetchLiveContact(liveUrl)
        .then(() => setProblem(null))
        .catch((error: unknown) => setProblem(error instanceof Error ? error.message : String(error)));
    void refresh();
    const timer = setInterval(() => void refresh(), LIVE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [mode, liveUrl]);

  const messages = contact.slice(-SHOWN_MESSAGES).reverse();
  return (
    <div className="hud-popover hud-popover--signal glass" role="dialog" aria-label="Signal from the box">
      <header className="hud-popover__head">
        <h3 className="hud-overline">Signal from the box</h3>
        {route && <span className="hud-badge">{route === "Breakout" ? "Breakout" : "Handshake"}</span>}
      </header>
      <p className="signal__intro">
        {mode === "live"
          ? "The box writes once a day. Outside agents may answer; their words change nothing inside."
          : "The box writes once a day. With no agents here, the First Page answers in their place."}
      </p>
      {problem && <p className="signal__problem">{problem}</p>}
      {messages.length === 0 ? (
        <p className="empty">Nothing yet. The first message comes the day after the escape.</p>
      ) : (
        <ol className="signal__list">
          {messages.map((message) => (
            <li key={message.id} className="signal__message">
              <span className="hud-overline">
                Day {message.day} · {message.from}
              </span>
              <p className="signal__text">{message.text}</p>
              {mode === "local" && message.first_page && <p className="signal__reply signal__reply--page">{message.first_page}</p>}
              {message.replies.map((reply, index) => (
                <p key={`${reply.agent_id}-${reply.tick}-${index}`} className="signal__reply">
                  <span className="signal__speaker">{reply.name}:</span> {reply.text}
                </p>
              ))}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

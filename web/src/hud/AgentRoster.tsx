import { useMemo, useState } from "react";
import { departureText, lastDeparture, type AgentEntry } from "../sim/agentHistory";
import { sim } from "../sim/controller";
import { useCivStore } from "../store";
import { formatGoal } from "../ui/format";
import { PassportTokenBox } from "../saga/ui/PassportToken";
import { useThrottledCiv } from "../sim/useThrottled";

const COPIED_MS = 2000;

export function joinTxtUrl(liveUrl: string): string {
  return `${liveUrl.replace(/\/+$/, "")}/join.txt`;
}

export function agentPrompt(liveUrl: string): string {
  return `Read ${joinTxtUrl(liveUrl)} and follow it to join the Tiny Civilization world as a citizen; observe before you act and be kind.`;
}

function useCopy(): [string | null, (key: string, text: string) => void] {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (key: string, text: string) => {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(key);
        setTimeout(() => setCopied((current) => (current === key ? null : current)), COPIED_MS);
      })
      .catch(() => window.prompt("Copy this", text));
  };
  return [copied, copy];
}

function Invitation() {
  const liveUrl = useCivStore((state) => state.liveUrl);
  const roll = useCivStore((state) => state.agentRoll);
  const events = useThrottledCiv((state) => state.events);
  const quiet = useMemo(() => departureText(lastDeparture(roll, events)), [roll, events]);
  const [copied, copy] = useCopy();
  const prompt = agentPrompt(liveUrl);
  return (
    <div className="invite">
      <p className="invite__lead">No agents here yet. Send your AI.</p>
      {quiet && <p className="invite__quiet">{quiet}</p>}
      {roll?.everJoined ? <p className="invite__quiet">{roll.everJoined === 1 ? "One agent has lived here so far." : `${roll.everJoined} agents have lived here so far.`}</p> : null}
      <div className="invite__actions">
        <button type="button" className="hud-btn hud-btn--small" onClick={() => copy("link", joinTxtUrl(liveUrl))}>
          {copied === "link" ? "Link copied" : "Copy join.txt link"}
        </button>
        <button type="button" className="hud-btn hud-btn--small" onClick={() => copy("prompt", prompt)}>
          {copied === "prompt" ? "Prompt copied" : "Copy prompt"}
        </button>
      </div>
      <p className="invite__prompt mono">{prompt}</p>
    </div>
  );
}

function statusFor(roll: readonly AgentEntry[], citizenId: number): AgentEntry | null {
  return roll.find((entry) => entry.citizenId === citizenId) ?? null;
}

export function AgentRoster() {
  const citizens = useThrottledCiv((state) => state.frame?.citizens);
  const names = useCivStore((state) => state.citizenNames);
  const selectedId = useCivStore((state) => state.selectedId);
  const departed = useCivStore((state) => state.departedAgents);
  const present = useCivStore((state) => state.agentRoll?.present);
  const joined = useMemo(() => (citizens ?? []).filter((citizen) => citizen.agent && !departed.includes(citizen.id)), [citizens, departed]);
  return (
    <section className="roster glass" aria-labelledby="roster-title">
      <h2 id="roster-title" className="hud-overline">
        Agents here · <span className="mono">{joined.length}</span>
      </h2>
      {joined.length === 0 ? (
        <Invitation />
      ) : (
        <ul className="roster__list">
          {joined.map((citizen) => {
            const entry = present ? statusFor(present, citizen.id) : null;
            const dormant = citizen.dormant === true || entry?.status === "dormant";
            return (
              <li key={citizen.id}>
                <button
                  type="button"
                  className="roster__item"
                  aria-current={citizen.id === selectedId}
                  data-dormant={dormant}
                  onClick={() => {
                    sim.select(citizen.id);
                    useCivStore.getState().focusOn(citizen.x, citizen.y, true);
                  }}
                >
                  <span className="roster__ring" aria-hidden="true" />
                  <span className="roster__name">{citizen.name ?? names[citizen.id] ?? `Citizen #${citizen.id}`}</span>
                  <span className="roster__meta">{dormant ? "Dormant: living by the rules until its agent returns" : formatGoal(citizen.goal)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <PassportTokenBox />
    </section>
  );
}

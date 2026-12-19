import { useRef, useState } from "react";
import { fetchChronicle } from "../../sim/controller";
import type { ChronicleEntry } from "../../sim/types";
import { useCivStore } from "../../store";
import { useStoryStore } from "../storyStore";
import { estimateAsk, HistorianError, type HistorianAsk } from "./client";
import { contextPackInput } from "./context";
import { forgetHistorianKey, historian, useHistorianStore } from "./historianStore";
import { historianKeyring } from "./keyring";
import { HISTORIAN_MODELS, dollarsFor, type HistorianMode } from "./models";
import { buildContextPack, configText } from "./prompt";

interface Prepared {
  tick: number;
  config: string;
  pack: string;
}

const numberFormat = new Intl.NumberFormat("en-US");

async function prepareContext(includeAgentSpeech: boolean): Promise<Prepared> {
  const civ = useCivStore.getState();
  const story = useStoryStore.getState();
  let chronicle: ChronicleEntry[] = [];
  try {
    chronicle = await fetchChronicle();
  } catch {
    chronicle = [];
  }
  const detail = civ.detail && civ.detail.id === civ.selectedId ? civ.detail : null;
  const pack = buildContextPack(
    contextPackInput({
      frame: civ.frame,
      events: civ.events,
      history: civ.history,
      chronicle,
      stats: story.stats,
      traces: story.page?.records ?? [],
      contact: story.contact,
      detail,
      names: civ.citizenNames,
      window: story.window,
      includeAgentSpeech,
      source: civ.mode,
    }),
  );
  const config = configText({
    seed: civ.mode === "local" ? civ.seed : null,
    map: civ.terrain?.map ?? civ.worldSettings.map,
    mode: civ.frame?.stats.mode ?? civ.worldSettings.mode,
    scenario: civ.frame?.stats.scenario ?? null,
    source: civ.mode,
    startingCitizens: civ.mode === "local" ? civ.worldSettings.citizens : null,
  });
  return { tick: civ.frame?.tick ?? 0, config, pack };
}

function KeyBox() {
  const hasKey = useHistorianStore((state) => state.hasKey);
  const inputRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const acceptKey = () => {
    const input = inputRef.current;
    if (!input) return;
    const accepted = historianKeyring.set(input.value);
    input.value = "";
    if (!accepted) {
      setProblem("That does not look like an API key.");
      return;
    }
    setProblem(null);
    useHistorianStore.getState().setHasKey(true);
  };
  if (hasKey) {
    return (
      <div className="historian__key historian__key--set">
        <span className="badge badge--good">Key in this tab's memory</span>
        <button type="button" className="btn btn--small" onClick={forgetHistorianKey}>
          Forget key
        </button>
      </div>
    );
  }
  return (
    <form
      className="historian__key"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        acceptKey();
      }}
    >
      <label className="field">
        <span className="field__label">Anthropic API key</span>
        <input
          ref={inputRef}
          type="password"
          name="historian-session-field"
          autoComplete="new-password"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          data-1p-ignore="true"
          data-lpignore="true"
          data-bwignore="true"
          data-form-type="other"
          className="historian__key-input"
          placeholder="sk-ant-…"
        />
      </label>
      <button type="submit" className="btn btn--small">
        Use key
      </button>
      <p className="hint">
        Kept only in this tab's memory, never saved, never put in a link, sent only to api.anthropic.com. Forget clears it; closing the tab does too.
      </p>
      {problem && <p className="historian__error">{problem}</p>}
    </form>
  );
}

function Meter() {
  const used = useHistorianStore((state) => state.used);
  const percent = Math.min(100, (used / historian.cap) * 100);
  return (
    <div className="historian__meter">
      <div className="meter__head">
        <span>Session tokens</span>
        <span className="mono">
          {numberFormat.format(used)} / {numberFormat.format(historian.cap)}
        </span>
      </div>
      <div className="meter__track" role="meter" aria-label="Session tokens used" aria-valuemin={0} aria-valuemax={historian.cap} aria-valuenow={used}>
        <div className={`meter__fill ${percent > 85 ? "meter__fill--bad" : "meter__fill--magnitude"}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function Answers() {
  const entries = useHistorianStore((state) => state.entries);
  if (entries.length === 0) return null;
  return (
    <ol className="historian__answers">
      {entries.map((entry) => (
        <li key={entry.id} className="historian__answer">
          <p className="historian__question">
            <span className="badge">{HISTORIAN_MODELS[entry.mode].label}</span> {entry.question}
          </p>
          {entry.refused ? (
            <p className="historian__error">The model declined this request. Nothing was retried.</p>
          ) : (
            entry.text.split(/\n{2,}/).map((paragraph, index) => <p key={index}>{paragraph}</p>)
          )}
          {entry.truncated && <p className="hint">The answer hit its length limit.</p>}
          <p className="hint mono">
            in {numberFormat.format(entry.usage.input)} · cache write {numberFormat.format(entry.usage.cacheWrite)} · cache read {numberFormat.format(entry.usage.cacheRead)} · out{" "}
            {numberFormat.format(entry.usage.output)}
          </p>
        </li>
      ))}
    </ol>
  );
}

export function HistorianPanel() {
  const mode = useCivStore((state) => state.mode);
  const hasKey = useHistorianStore((state) => state.hasKey);
  const busy = useHistorianStore((state) => state.busy);
  const error = useHistorianStore((state) => state.error);
  const agentSpeechChoice = useHistorianStore((state) => state.agentSpeech);
  const exactCount = useHistorianStore((state) => state.exactCount);
  const used = useHistorianStore((state) => state.used);
  const includeAgentSpeech = agentSpeechChoice ?? mode !== "live";
  const [question, setQuestion] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [preparing, setPreparing] = useState(false);

  const askFor = (modeName: HistorianMode): HistorianAsk | null => (prepared ? { mode: modeName, config: prepared.config, pack: prepared.pack, question } : null);
  const signature = (ask: HistorianAsk) => `${ask.mode}:${ask.pack.length}:${ask.question}`;

  const prepare = async () => {
    setPreparing(true);
    useHistorianStore.getState().setError(null);
    useHistorianStore.getState().setExactCount(null);
    try {
      setPrepared(await prepareContext(includeAgentSpeech));
    } finally {
      setPreparing(false);
    }
  };

  const run = async (action: () => Promise<void>) => {
    const store = useHistorianStore.getState();
    store.setBusy(true);
    store.setError(null);
    try {
      await action();
    } catch (failure) {
      store.setError(failure instanceof HistorianError || failure instanceof Error ? historianKeyring.scrub(failure.message) : "The request failed.");
    } finally {
      useHistorianStore.getState().setUsed(historian.usedTokens);
      useHistorianStore.getState().setBusy(false);
    }
  };

  const send = (modeName: HistorianMode) => {
    const ask = askFor(modeName);
    if (!ask) return;
    void run(async () => {
      const answer = await historian.ask(ask);
      useHistorianStore.getState().addEntry({ mode: modeName, question: ask.question.trim(), ...answer });
    });
  };

  const countExactly = () => {
    const ask = askFor("question");
    if (!ask) return;
    void run(async () => {
      const tokens = await historian.countTokens(ask);
      useHistorianStore.getState().setExactCount({ signature: signature(ask), tokens });
    });
  };

  const questionAsk = askFor("question");
  const deepAsk = askFor("deep");
  const questionEstimate = questionAsk ? estimateAsk(questionAsk) : null;
  const deepEstimate = deepAsk ? estimateAsk(deepAsk) : null;
  const remaining = historian.cap - used;
  const ready = hasKey && prepared !== null && question.trim().length > 0 && !busy;

  return (
    <section className="historian" aria-labelledby="historian-title">
      <header className="story-pane__head">
        <h2 id="historian-title" className="story-pane__title">
          AI historian
        </h2>
        <p className="hint">Asks Claude about this world's history. Its words stay on this page and never reach the simulation.</p>
      </header>
      <KeyBox />
      <Meter />
      <label className="historian__toggle">
        <input
          type="checkbox"
          checked={includeAgentSpeech}
          onChange={(event) => {
            useHistorianStore.getState().setAgentSpeech(event.target.checked);
            setPrepared(null);
          }}
        />
        Include what outside agents said, marked as untrusted quotes{mode === "live" ? " (off by default on a shared world)" : ""}
      </label>
      <div className="historian__prepare">
        <button type="button" className="btn btn--small" onClick={() => void prepare()} disabled={preparing || busy}>
          {prepared ? "Rebuild context" : "Build context"}
        </button>
        {prepared && (
          <span className="hint mono">
            context from tick {prepared.tick}, {numberFormat.format(prepared.pack.length)} characters
          </span>
        )}
      </div>
      <label className="field">
        <span className="field__label">Question</span>
        <textarea
          className="historian__question-input"
          rows={3}
          maxLength={800}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Why did Ashford starve in its third winter?"
        />
      </label>
      {questionEstimate && deepEstimate && (
        <dl className="historian__estimate">
          <div>
            <dt>Question ({HISTORIAN_MODELS.question.label})</dt>
            <dd className="mono">
              about {numberFormat.format(questionEstimate.total)} tokens at most, ≤ ${dollarsFor(HISTORIAN_MODELS.question, questionEstimate.input, questionEstimate.maxOutput).toFixed(4)}
            </dd>
          </div>
          <div>
            <dt>Deep read ({HISTORIAN_MODELS.deep.label})</dt>
            <dd className="mono">
              about {numberFormat.format(deepEstimate.total)} tokens at most, ≤ ${dollarsFor(HISTORIAN_MODELS.deep, deepEstimate.input, deepEstimate.maxOutput).toFixed(4)}
            </dd>
          </div>
          {exactCount && questionAsk && exactCount.signature === signature(questionAsk) && (
            <div>
              <dt>Exact input count</dt>
              <dd className="mono">{numberFormat.format(exactCount.tokens)} tokens</dd>
            </div>
          )}
        </dl>
      )}
      <div className="historian__actions">
        <button type="button" className="btn btn--small" disabled={!ready} onClick={countExactly} title="Ask the API for the exact input token count (no answer is generated)">
          Count exactly
        </button>
        <button type="button" className="btn btn--primary btn--small" disabled={!ready || !questionEstimate || questionEstimate.total > remaining} onClick={() => send("question")}>
          Ask
        </button>
        <button type="button" className="btn btn--small" disabled={!ready || !deepEstimate || deepEstimate.total > remaining} onClick={() => send("deep")}>
          Deep read
        </button>
        {busy && <span className="hint">Waiting for the answer…</span>}
      </div>
      {!hasKey && <p className="hint">Type a key to ask questions.</p>}
      {error && (
        <p className="historian__error" role="alert">
          {error}
        </p>
      )}
      <Answers />
    </section>
  );
}

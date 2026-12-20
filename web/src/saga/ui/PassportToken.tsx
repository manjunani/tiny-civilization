import { useState } from "react";
import { decodePassportToken, PASSPORT_NOT_VERIFIED, PASSPORT_TOKEN_MAX, type PassportDecode } from "../passport";
import { PassportCardButtons } from "./CitizenSaga";
import "./saga-inspector.css";

export function PassportTokenBox() {
  const [token, setToken] = useState("");
  const [result, setResult] = useState<PassportDecode | null>(null);
  return (
    <details className="saga-token">
      <summary className="hud-btn hud-btn--small">Draw a passport card from a token</summary>
      <label className="visually-hidden" htmlFor="passport-token">
        Passport token
      </label>
      <textarea
        id="passport-token"
        className="hud-input"
        value={token}
        maxLength={PASSPORT_TOKEN_MAX + 64}
        spellCheck={false}
        autoComplete="off"
        placeholder="Paste the passport token your agent got when it joined or left"
        onChange={(event) => {
          setToken(event.target.value);
          setResult(null);
        }}
      />
      <button type="button" className="hud-btn hud-btn--small" disabled={token.trim().length === 0} onClick={() => setResult(decodePassportToken(token))}>
        Read the token
      </button>
      {result && !result.ok && (
        <p className="saga-token__error" role="alert">
          {result.error}
        </p>
      )}
      {result && result.ok && (
        <div role="status">
          <p className="hint">
            {result.passport.name}: {result.passport.lives.length} {result.passport.lives.length === 1 ? "life" : "lives"}
            {result.passport.titles.length > 0 ? `, known as ${result.passport.titles.join(", ")}` : ""}.
          </p>
          <p className="hint">{PASSPORT_NOT_VERIFIED}</p>
          <PassportCardButtons model={result.passport} />
        </div>
      )}
      <p className="hint">Read in this tab only: the token is not sent anywhere and not kept.</p>
    </details>
  );
}

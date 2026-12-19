import { sim } from "../sim/controller";
import { LIVE_SERVER } from "../sim/liveServer";
import { useCivStore } from "../store";

export function FatalError() {
  const message = useCivStore((state) => state.fatalError);
  const mode = useCivStore((state) => state.mode);
  const origin = useCivStore((state) => state.origin.active);
  if (!message) return null;
  return (
    <div className="fatal" role="alert">
      <h2 className="fatal__title">The simulation could not start</h2>
      <p className="fatal__message">{message}</p>
      <div className="fatal__actions">
        {mode === "local" && (
          <button type="button" className="btn btn--primary" onClick={() => (origin ? sim.startOrigin() : sim.startLocal())}>
            Try again
          </button>
        )}
        {LIVE_SERVER.available && (
          <button type="button" className="btn" onClick={() => sim.startLive()}>
            Watch a live server instead
          </button>
        )}
      </div>
    </div>
  );
}

export function LoadingVeil() {
  const connection = useCivStore((state) => state.connection);
  const hasTerrain = useCivStore((state) => state.terrain !== null);
  const fatal = useCivStore((state) => state.fatalError !== null);
  if (hasTerrain || fatal) return null;
  const text =
    connection === "connecting"
      ? "Connecting to the server…"
      : connection === "closed"
        ? "Server unreachable, retrying…"
        : connection === "ended"
          ? "The live stream has ended for now. Reload to watch again."
          : "Growing a world…";
  return (
    <div className="veil" role="status">
      {text}
    </div>
  );
}

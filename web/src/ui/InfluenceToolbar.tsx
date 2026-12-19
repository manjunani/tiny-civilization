import { sim } from "../sim/controller";
import { useCivStore, type InfluenceTool } from "../store";

interface TargetedTool {
  kind: "targeted";
  tool: InfluenceTool;
  label: string;
  hint: string;
}

interface InstantTool {
  kind: "instant";
  label: string;
  run(): void;
}

const TOOLS: (TargetedTool | InstantTool)[] = [
  { kind: "targeted", tool: "DropFood", label: "Drop food", hint: "Click a tile to drop 200 food." },
  { kind: "instant", label: "Drought", run: () => sim.setWeather("Drought") },
  { kind: "instant", label: "Rain", run: () => sim.setWeather("Rain") },
  { kind: "targeted", tool: "Blight", label: "Blight", hint: "Click a tile to blight the land within 6 tiles." },
  { kind: "targeted", tool: "Bless", label: "Bless", hint: "Click a citizen to bless them." },
  { kind: "targeted", tool: "SpawnCitizen", label: "Spawn citizen", hint: "Click a walkable tile to spawn a citizen." },
  { kind: "targeted", tool: "Meteor", label: "Meteor", hint: "Click a tile to strike it with a meteor." },
];

const SETTLE_HINT = "Click a tile to set where the civilization should settle.";

export function InfluenceToolbar() {
  const tool = useCivStore((state) => state.tool);
  const ready = useCivStore((state) => state.connection === "ready");
  const setTool = useCivStore((state) => state.setTool);
  const active = TOOLS.find((entry): entry is TargetedTool => entry.kind === "targeted" && entry.tool === tool);
  const hint = tool === "Settle" ? SETTLE_HINT : active?.hint;

  return (
    <div className="influence" role="toolbar" aria-label="Influence">
      <span className="influence__title overline">Influence</span>
      {TOOLS.map((entry) =>
        entry.kind === "targeted" ? (
          <button
            key={entry.label}
            type="button"
            className="btn btn--small"
            aria-pressed={tool === entry.tool}
            data-selected={tool === entry.tool}
            disabled={!ready}
            onClick={() => setTool(tool === entry.tool ? null : entry.tool)}
          >
            {entry.label}
          </button>
        ) : (
          <button key={entry.label} type="button" className="btn btn--small" disabled={!ready} onClick={entry.run}>
            {entry.label}
          </button>
        ),
      )}
      {hint && (
        <span className="influence__hint" role="status">
          {hint} <kbd>Esc</kbd> cancels
        </span>
      )}
    </div>
  );
}

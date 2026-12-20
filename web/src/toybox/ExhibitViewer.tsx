import { useEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon";
import { formatInteger } from "../ui/format";
import type { Exhibit } from "./exhibit";
import { replayExhibit } from "./museum";
import { tileImage } from "./reelRender";
import { useToyboxStore } from "./toyboxStore";
import "./toybox.css";

type Focus = { list: "settlement" | "ruin" | "citizen"; index: number } | null;

const MAX_CANVAS_WIDTH = 1200;

function drawExhibit(canvas: HTMLCanvasElement, exhibit: Exhibit, focus: Focus): void {
  const { width, height, tiles } = exhibit.map;
  const scale = Math.max(1, Math.min(12, Math.floor(MAX_CANVAS_WIDTH / width)));
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tileImage(tiles, width, height), 0, 0, canvas.width, canvas.height);
  const radius = Math.max(3, scale * 1.2);
  const dot = (x: number, y: number, fill: string, focused: boolean) => {
    ctx.beginPath();
    ctx.arc((x + 0.5) * scale, (y + 0.5) * scale, focused ? radius * 1.8 : radius, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, scale * 0.35);
    ctx.strokeStyle = focused ? "#ffffff" : "#111318";
    ctx.stroke();
  };
  exhibit.ruins.forEach((ruin, index) => dot(ruin.x, ruin.y, "#9ca3af", focus?.list === "ruin" && focus.index === index));
  exhibit.settlements.forEach((settlement, index) => dot(settlement.x, settlement.y, "#2563eb", focus?.list === "settlement" && focus.index === index));
  exhibit.notable.forEach((citizen, index) => {
    if (citizen.x !== null && citizen.y !== null) dot(citizen.x, citizen.y, "#f5b83d", focus?.list === "citizen" && focus.index === index);
  });
}

function PlaceList({
  title,
  items,
  list,
  onFocus,
}: {
  title: string;
  items: readonly { name: string; note: string; extra?: string }[];
  list: "settlement" | "ruin" | "citizen";
  onFocus(focus: Focus): void;
}) {
  if (items.length === 0) return null;
  return (
    <section className="exhibit__section">
      <h3 className="hud-overline">{title}</h3>
      <ul className="exhibit__list">
        {items.map((item, index) => (
          <li key={`${item.name}-${index}`}>
            <button type="button" className="exhibit__item" onMouseEnter={() => onFocus({ list, index })} onFocus={() => onFocus({ list, index })} onMouseLeave={() => onFocus(null)} onBlur={() => onFocus(null)}>
              <span className="exhibit__name">{item.name}</span>
              {item.extra && <span className="hint mono">{item.extra}</span>}
              {item.note && <span className="hint">{item.note}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function ExhibitViewer() {
  const exhibit = useToyboxStore((state) => state.exhibit);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [focus, setFocus] = useState<Focus>(null);
  const close = () => useToyboxStore.getState().openExhibit(null);

  useEffect(() => {
    if (exhibit && canvasRef.current) drawExhibit(canvasRef.current, exhibit, focus);
  }, [exhibit, focus]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab" || event.key === "Enter" || event.key === " ") return;
      event.stopPropagation();
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  if (!exhibit) return null;
  const replayable = exhibit.seed !== null && exhibit.settings !== null;
  return (
    <div className="exhibit" role="dialog" aria-modal="true" aria-label={`Museum exhibit: ${exhibit.title}`}>
      <header className="exhibit__bar">
        <button ref={closeRef} type="button" className="btn btn--icon-text" onClick={close}>
          <Icon name="back" />
          <span>Leave the museum</span>
        </button>
        <div className="exhibit__heading">
          <p className="hud-overline">Museum exhibit · read only</p>
          <h1 className="exhibit__title">{exhibit.title}</h1>
        </div>
        {replayable && (
          <button type="button" className="btn btn--primary" onClick={() => replayExhibit(exhibit)} title="Rebuild this world from its seed and commands on the live map">
            Replay this world
          </button>
        )}
      </header>
      <div className="exhibit__body">
        <figure className="exhibit__map">
          <canvas ref={canvasRef} className="exhibit__canvas" aria-label={`Map of ${exhibit.title}: blue settlements, grey ruins, gold notable citizens`} />
          <figcaption className="hint">
            <span className="exhibit__key exhibit__key--town" /> settlements <span className="exhibit__key exhibit__key--ruin" /> ruins <span className="exhibit__key exhibit__key--person" /> notable citizens
          </figcaption>
        </figure>
        <aside className="exhibit__side">
          {exhibit.epitaph && <blockquote className="exhibit__epitaph">{exhibit.epitaph}</blockquote>}
          <dl className="exhibit__facts">
            <div>
              <dt>Year</dt>
              <dd className="mono">{formatInteger(exhibit.year)}</dd>
            </div>
            <div>
              <dt>Era</dt>
              <dd>{exhibit.era}</dd>
            </div>
            <div>
              <dt>People</dt>
              <dd className="mono">{formatInteger(exhibit.population)}</dd>
            </div>
            <div>
              <dt>Highest rung</dt>
              <dd className="mono">{exhibit.maxRung}</dd>
            </div>
            {exhibit.seed !== null && (
              <div>
                <dt>Seed</dt>
                <dd className="mono">{exhibit.seed}</dd>
              </div>
            )}
            {exhibit.simVersion !== null && (
              <div>
                <dt>Simulation</dt>
                <dd className="mono">v{exhibit.simVersion}</dd>
              </div>
            )}
            {exhibit.exportedOn && (
              <div>
                <dt>Exhibited</dt>
                <dd className="mono">{exhibit.exportedOn}</dd>
              </div>
            )}
          </dl>
          <PlaceList title="Notable citizens" list="citizen" items={exhibit.notable} onFocus={setFocus} />
          <PlaceList
            title="Settlements at the end"
            list="settlement"
            items={exhibit.settlements.map((settlement) => ({ ...settlement, extra: `${formatInteger(settlement.population)} people` }))}
            onFocus={setFocus}
          />
          <PlaceList title="Ruins" list="ruin" items={exhibit.ruins} onFocus={setFocus} />
          {exhibit.chronicle.length > 0 && (
            <section className="exhibit__section">
              <h3 className="hud-overline">Chronicle</h3>
              <ol className="exhibit__chronicle">
                {exhibit.chronicle.map((chapter, index) => (
                  <li key={`${chapter.year}-${index}`}>
                    <span className="hint mono">
                      Year {chapter.year}
                      {chapter.era ? ` · ${chapter.era}` : ""}
                    </span>
                    {chapter.title && <strong>{chapter.title}</strong>}
                    {chapter.text && <p>{chapter.text}</p>}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

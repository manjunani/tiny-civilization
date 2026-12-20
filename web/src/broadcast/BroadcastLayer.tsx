import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Minimap } from "../hud/Minimap";
import { liveCaptions } from "../capture/compose";
import { startRecording, stopRecording } from "../capture/recorder";
import { takeSnapshot } from "../capture/snapshot";
import { useDirectorStore } from "../director/directorStore";
import { mapApi } from "../map/mapApi";
import { useCivStore } from "../store";
import { Icon } from "../ui/Icon";
import { advanceCaptions, captionsFromEvents, EMPTY_QUEUE, enqueueCaptions, type CaptionQueue } from "./captions";
import { agentBugText, overlayFacts } from "./facts";
import { dimBars, insideRect, overlayLayout, type Rect, type Size } from "./layout";
import "./broadcast.css";
import { useThrottledCiv } from "../sim/useThrottled";

const CAPTION_STEP_MS = 250;
const MINIMAP_NATURAL_WIDTH = 230;

function box(rect: Rect): CSSProperties {
  return { left: rect.x, top: rect.y, width: rect.width, height: rect.height };
}

function useViewSize(): Size {
  const [view, setView] = useState<Size>(() => mapApi.viewSize());
  useEffect(() => {
    const update = () => {
      const next = mapApi.viewSize();
      setView((previous) => (previous.width === next.width && previous.height === next.height ? previous : next));
    };
    update();
    window.addEventListener("resize", update);
    const timer = setInterval(update, 1000);
    return () => {
      window.removeEventListener("resize", update);
      clearInterval(timer);
    };
  }, []);
  return view;
}

function useBigCaptions(enabled: boolean): CaptionQueue {
  const [queue, setQueue] = useState<CaptionQueue>(EMPTY_QUEUE);
  useEffect(() => {
    if (!enabled) {
      setQueue(EMPTY_QUEUE);
      return;
    }
    const unsubscribe = useCivStore.subscribe((state, previous) => {
      if (state.fresh === previous.fresh || state.fresh.shown.length === 0) return;
      const captions = captionsFromEvents(state.fresh.shown);
      if (captions.length > 0) setQueue((current) => enqueueCaptions(current, captions, performance.now()));
    });
    const timer = setInterval(() => setQueue((current) => advanceCaptions(current, performance.now())), CAPTION_STEP_MS);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, [enabled]);
  useEffect(() => {
    liveCaptions.big = enabled ? queue.current : null;
  }, [enabled, queue]);
  useEffect(
    () => () => {
      liveCaptions.big = null;
    },
    [],
  );
  return queue;
}

interface PlateEntry {
  id: number;
  name: string;
  x: number;
  y: number;
}

function usePlates(platesOn: boolean): PlateEntry[] {
  const key = useCivStore((state) =>
    platesOn ? (state.frame?.settlements ?? []).map((entry) => `${entry.id}:${entry.x}:${entry.y}:${entry.name}`).join("|") : "",
  );
  return useMemo(() => {
    if (key.length === 0) return [];
    return key.split("|").map((part) => {
      const [id, x, y, ...name] = part.split(":");
      return { id: Number(id), x: Number(x), y: Number(y), name: name.join(":") };
    });
  }, [key]);
}

function useTrackers(plates: readonly PlateEntry[], safe: Rect | null, followId: number | null) {
  const plateRefs = useRef(new Map<number, HTMLDivElement>());
  const followRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const place = (element: HTMLElement, point: { x: number; y: number } | null) => {
      if (!point || !insideRect(point, safe)) {
        element.style.visibility = "hidden";
        return;
      }
      element.style.visibility = "visible";
      element.style.transform = `translate(${Math.round(point.x)}px, ${Math.round(point.y)}px) translate(-50%, -100%)`;
    };
    const loop = () => {
      for (const plate of plates) {
        const element = plateRefs.current.get(plate.id);
        if (element) place(element, mapApi.screenPointOfTile(plate.x, plate.y));
      }
      const follow = followRef.current;
      if (follow) place(follow, followId === null ? null : mapApi.citizenScreenPoint(followId));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [plates, safe, followId]);
  return { plateRefs, followRef };
}

function LadderBar({ rect, rung, total, label }: { rect: Rect; rung: number; total: number; label: string }) {
  return (
    <div className="broadcast__panel broadcast__ladder" style={box(rect)} role="img" aria-label={label}>
      <span className="broadcast__ladder-label">{label}</span>
      <span className="broadcast__ladder-track" aria-hidden="true">
        {Array.from({ length: total }, (_, index) => (
          <span key={index} className="broadcast__ladder-step" data-lit={index < rung} />
        ))}
      </span>
    </div>
  );
}

function BroadcastControls({ exit, recording, vertical }: { exit: Rect; recording: boolean; vertical: boolean }) {
  const style: CSSProperties = { right: `calc(100% - ${exit.x + exit.width}px)`, top: exit.y + exit.height + 8 };
  return (
    <div className="broadcast__controls" style={style} role="toolbar" aria-label="Capture">
      <button type="button" className="broadcast__control" onClick={() => void takeSnapshot(vertical)} title={vertical ? "Save a 1080 x 1920 PNG" : "Save a PNG"}>
        <Icon name="download" size={14} />
        <span>Snapshot</span>
      </button>
      {recording ? (
        <button type="button" className="broadcast__control" onClick={() => stopRecording()} title="Stop and download the WebM">
          <Icon name="pause" size={14} />
          <span>Stop</span>
        </button>
      ) : (
        <>
          <button type="button" className="broadcast__control" onClick={() => startRecording(30)} title="Record 30 seconds as WebM">
            <Icon name="live" size={14} />
            <span>Rec 30 s</span>
          </button>
          <button type="button" className="broadcast__control" onClick={() => startRecording(60)} title="Record 60 seconds as WebM">
            <Icon name="live" size={14} />
            <span>Rec 60 s</span>
          </button>
        </>
      )}
    </div>
  );
}

export default function BroadcastLayer() {
  const preset = useDirectorStore((state) => state.overlay);
  const caption = useDirectorStore((state) => state.caption);
  const bigCaptions = useDirectorStore((state) => state.bigCaptions);
  const recording = useDirectorStore((state) => state.recording);
  const frame = useThrottledCiv((state) => state.frame);
  const mode = useCivStore((state) => state.mode);
  const seed = useCivStore((state) => state.seed);
  const names = useCivStore((state) => state.citizenNames);
  const events = useThrottledCiv((state) => state.events);
  const selectedId = useCivStore((state) => state.selectedId);
  const following = useCivStore((state) => state.following);
  const view = useViewSize();
  const layout = useMemo(() => overlayLayout(preset, view), [preset, view]);
  const facts = useMemo(
    () => overlayFacts({ frame, mode, seed, names, events, selectedId, following }),
    [frame, mode, seed, names, events, selectedId, following],
  );
  const plates = usePlates(layout.plates);
  const queue = useBigCaptions(bigCaptions);
  const followId = facts.follow?.id ?? null;
  const { plateRefs, followRef } = useTrackers(plates, layout.safe, followId);
  const big = bigCaptions ? queue.current : null;

  return (
    <div className="broadcast" data-preset={preset} aria-label="Broadcast overlay">
      {layout.safe && dimBars(layout.view, layout.safe).map((bar, index) => <div key={index} className="broadcast__dim" style={box(bar)} />)}
      {layout.safe && <div className="broadcast__safe" style={box(layout.safe)} aria-hidden="true" />}
      {plates.map((plate) => (
        <div
          key={plate.id}
          ref={(element) => {
            if (element) plateRefs.current.set(plate.id, element);
            else plateRefs.current.delete(plate.id);
          }}
          className="broadcast__plate"
        >
          {plate.name}
        </div>
      ))}
      {facts.follow && (
        <div ref={followRef} className="broadcast__plate broadcast__plate--follow">
          <strong>{facts.follow.name}</strong>
          <span>{facts.follow.detail}</span>
        </div>
      )}
      {layout.topBar && (
        <div className="broadcast__panel broadcast__top" style={box(layout.topBar)}>
          <span className="broadcast__title">{facts.title}</span>
          <span className="broadcast__when">{facts.when}</span>
        </div>
      )}
      {layout.ladder && <LadderBar rect={layout.ladder} rung={facts.ladder.rung} total={facts.ladder.total} label={facts.ladder.label} />}
      {layout.bug && facts.agents > 0 && (
        <div className="broadcast__bug" style={box(layout.bug)} role="status">
          <span className="broadcast__bug-dot" aria-hidden="true" />
          {agentBugText(facts.agents)}
        </div>
      )}
      {layout.ticker && (
        <div className="broadcast__panel broadcast__ticker" style={box(layout.ticker)}>
          {facts.ticker.map((item) => (
            <span key={item.label} className="broadcast__ticker-item">
              <strong>{item.value}</strong> {item.label}
            </span>
          ))}
          {facts.headline && <span className="broadcast__headline">{facts.headline}</span>}
        </div>
      )}
      {layout.minimap && (
        <div
          className="broadcast__minimap"
          style={{ left: layout.minimap.x, top: layout.minimap.y, transform: `scale(${layout.minimap.width / MINIMAP_NATURAL_WIDTH})` }}
        >
          <Minimap />
        </div>
      )}
      <div className="broadcast__captions" aria-live="polite">
        {caption && (
          <div key={caption.nonce} className="broadcast__panel broadcast__lower-third" style={box(layout.lowerThird)}>
            <strong className="broadcast__lower-title">{caption.title}</strong>
            <span className="broadcast__lower-text">{caption.text}</span>
          </div>
        )}
        {big && (
          <div key={big.key} className="broadcast__big" data-tone={big.tone} style={{ left: layout.bigCaption.x, top: layout.bigCaption.y, width: layout.bigCaption.width }}>
            <span className="broadcast__big-title">{big.title}</span>
            <span className="broadcast__big-text">{big.text}</span>
          </div>
        )}
      </div>
      {recording && (
        <div className="broadcast__rec" role="status">
          <span className="broadcast__rec-dot" aria-hidden="true" />
          Recording {recording.seconds} s
        </div>
      )}
      {layout.exit && <BroadcastControls exit={layout.exit} recording={recording !== null} vertical={preset === "9:16"} />}
      {layout.exit && (
        <button
          type="button"
          className="broadcast__exit"
          style={box(layout.exit)}
          onClick={() => useDirectorStore.getState().setOverlay("off")}
          title="Leave the broadcast view (Esc)"
        >
          <Icon name="close" size={16} />
          <span className="visually-hidden">Leave the broadcast view</span>
        </button>
      )}
    </div>
  );
}

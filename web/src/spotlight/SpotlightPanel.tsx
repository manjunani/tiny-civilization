import { useEffect, useMemo, useRef, useState } from "react";
import { ShareCardButton } from "../cards/ShareCardButton";
import { sim } from "../sim/controller";
import { useCivStore } from "../store";
import { Icon } from "../ui/Icon";
import { beatsFor, deathOf, endingLine, isNewBeat, lastEventId, type Beat } from "./beats";
import { ARC_LABELS, pickSpotlight, scoreCitizens, SPOTLIGHT_SIZE, type Candidate } from "./score";
import "./spotlight.css";
import { useThrottledCiv } from "../sim/useThrottled";

const RECOMPUTE_MS = 1000;
const ENDED_HOLD_MS = 20_000;

interface Slot {
  candidate: Candidate;
  endedAt: number | null;
  endedLine: string | null;
}

let heldSlots: Slot[] = [];

function useHeartbeat(intervalMs: number): number {
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setBeat((value) => value + 1), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return beat;
}

function nextSlots(previous: readonly Slot[], now: number): Slot[] {
  const state = useCivStore.getState();
  const frame = state.frame;
  if (!frame) return [];
  const candidates = scoreCitizens({ citizens: frame.citizens, events: state.events, settlements: frame.settlements, names: state.citizenNames, tick: frame.tick });
  const alive = new Set(frame.citizens.map((citizen) => citizen.id));
  const ended = previous
    .filter((slot) => !alive.has(slot.candidate.id))
    .map((slot) =>
      slot.endedAt !== null ? slot : { ...slot, endedAt: now, endedLine: endingLine(deathOf(state.events, slot.candidate.id), frame.tick) },
    )
    .filter((slot) => slot.endedAt !== null && now - slot.endedAt < ENDED_HOLD_MS);
  const living = pickSpotlight(
    candidates,
    previous.filter((slot) => alive.has(slot.candidate.id)).map((slot) => slot.candidate.id),
    SPOTLIGHT_SIZE - ended.length,
  );
  const byId = new Map(living.map((candidate) => [candidate.id, candidate]));
  const ordered: Slot[] = [];
  for (const slot of previous) {
    const endedSlot = ended.find((entry) => entry.candidate.id === slot.candidate.id);
    if (endedSlot) {
      ordered.push(endedSlot);
      continue;
    }
    const fresh = byId.get(slot.candidate.id);
    if (fresh) {
      ordered.push({ candidate: fresh, endedAt: null, endedLine: null });
      byId.delete(slot.candidate.id);
    }
  }
  for (const candidate of byId.values()) if (ordered.length < SPOTLIGHT_SIZE) ordered.push({ candidate, endedAt: null, endedLine: null });
  return ordered;
}

function follow(candidate: Candidate): void {
  const state = useCivStore.getState();
  const citizen = state.frame?.citizens.find((entry) => entry.id === candidate.id);
  sim.select(candidate.id);
  if (citizen) state.focusOn(citizen.x, citizen.y, true);
  useCivStore.getState().setFollowing(true);
}

function BeatList({ beats, since, ending }: { beats: readonly Beat[]; since: number; ending: string | null }) {
  if (beats.length === 0 && !ending) return <p className="hint spotlight__quiet">No beats yet. Their story is waiting to start.</p>;
  return (
    <ol className="spotlight__beats">
      {ending && <li className="spotlight__beat spotlight__beat--end">{ending}</li>}
      {beats.map((beat) => (
        <li key={beat.id} className="spotlight__beat" data-new={isNewBeat(beat, since)}>
          <span className="spotlight__beat-when mono">Year {beat.year}</span>
          <span className="spotlight__beat-kind">{beat.label}</span>
          <span className="spotlight__beat-text">{beat.text}</span>
        </li>
      ))}
    </ol>
  );
}

function LifeCard({ slot, since }: { slot: Slot; since: number }) {
  const events = useThrottledCiv((state) => state.events);
  const beats = useMemo(() => beatsFor(events, slot.candidate.id), [events, slot.candidate.id]);
  const { candidate } = slot;
  const ended = slot.endedLine !== null;
  return (
    <li className="spotlight__card" data-arc={candidate.arc} data-ended={ended}>
      <header className="spotlight__card-head">
        <span className="hud-badge">{ARC_LABELS[candidate.arc]}</span>
        <h4 className="spotlight__name">{candidate.name}</h4>
      </header>
      <p className="spotlight__why">{candidate.why}</p>
      <BeatList beats={beats} since={since} ending={slot.endedLine} />
      <div className="spotlight__actions">
        <button type="button" className="hud-btn hud-btn--small" disabled={ended} onClick={() => follow(candidate)} title={`Follow ${candidate.name}`}>
          <Icon name="target" size={14} />
          Follow
        </button>
        <ShareCardButton request={{ kind: "citizen", id: candidate.id }} compact />
      </div>
    </li>
  );
}

export default function SpotlightPanel({ onClose }: { onClose(): void }) {
  const heartbeat = useHeartbeat(RECOMPUTE_MS);
  const hasFrame = useCivStore((state) => state.frame !== null);
  const openedAt = useRef<number | null>(null);
  openedAt.current ??= lastEventId(useCivStore.getState().events);
  const [slots, setSlots] = useState<Slot[]>(heldSlots);
  useEffect(() => {
    heldSlots = nextSlots(heldSlots, performance.now());
    setSlots(heldSlots);
  }, [heartbeat, hasFrame]);

  return (
    <section className="hud-popover spotlight glass" role="dialog" aria-labelledby="spotlight-title">
      <header className="hud-popover__head spotlight__head">
        <h3 id="spotlight-title" className="hud-overline">
          Lives to watch
        </h3>
        <button type="button" className="hud-icon-btn" onClick={onClose} title="Close lives to watch">
          <Icon name="close" size={14} />
          <span className="visually-hidden">Close lives to watch</span>
        </button>
      </header>
      {slots.length === 0 ? (
        <p className="empty">Nobody's story stands out yet. Orphans, prodigies, exiles and the last of a house appear here as the world makes them.</p>
      ) : (
        <ol className="spotlight__list">
          {slots.map((slot) => (
            <LifeCard key={slot.candidate.id} slot={slot} since={openedAt.current ?? Number.NEGATIVE_INFINITY} />
          ))}
        </ol>
      )}
    </section>
  );
}

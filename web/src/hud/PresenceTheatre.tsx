import { useEffect, useRef, type RefObject } from "react";
import { mapApi } from "../map/mapApi";
import { sim } from "../sim/controller";
import type { PresenceBanner, SpeechBubble } from "../sim/presence";
import { useCivStore } from "../store";

const PRUNE_MS = 1000;
const PRESENCE_LABELS: Record<PresenceBanner["kind"], string> = {
  joined: "Agent joined",
  left: "Agent left",
  spoke: "Agent spoke",
  dormant: "Agent dormant",
  returned: "Agent back",
};
const BUBBLE_LIFT_PX = 30;

function useAnchoredToCitizen(citizen: number | null, ref: RefObject<HTMLElement | null>, lift: number): void {
  useEffect(() => {
    const element = ref.current;
    if (!element || citizen === null) return;
    let frame = 0;
    let last = "";
    const place = () => {
      const point = mapApi.citizenScreenPoint(citizen);
      const transform = point ? `translate(${Math.round(point.x)}px, ${Math.round(point.y - lift)}px)` : "translate(-9999px, -9999px)";
      if (transform !== last) {
        last = transform;
        element.style.transform = transform;
      }
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [citizen, ref, lift]);
}

function Bubble({ bubble }: { bubble: SpeechBubble }) {
  const ref = useRef<HTMLDivElement>(null);
  useAnchoredToCitizen(bubble.citizen, ref, BUBBLE_LIFT_PX);
  return (
    <div ref={ref} className="speech-bubble" role="note" aria-label={`${bubble.name} says`}>
      <span className="speech-bubble__who">{bubble.name}</span>
      <span className="speech-bubble__text">{bubble.text}</span>
    </div>
  );
}

function Beam({ banner }: { banner: PresenceBanner }) {
  const ref = useRef<HTMLDivElement>(null);
  useAnchoredToCitizen(banner.citizen, ref, 0);
  return <div ref={ref} className={`presence-beam presence-beam--${banner.kind}`} aria-hidden="true" />;
}

function BannerRow({ banner }: { banner: PresenceBanner }) {
  const label = PRESENCE_LABELS[banner.kind];
  return (
    <li className={`presence-banner presence-banner--${banner.kind} glass`}>
      <span className="presence-banner__kind">{label}</span>
      {banner.citizen !== null && banner.kind !== "left" ? (
        <button
          type="button"
          className="presence-banner__name"
          onClick={() => {
            const citizen = useCivStore.getState().frame?.citizens.find((entry) => entry.id === banner.citizen);
            if (!citizen) return;
            sim.select(citizen.id);
            useCivStore.getState().focusOn(citizen.x, citizen.y, true);
          }}
        >
          {banner.text}
        </button>
      ) : (
        <span className="presence-banner__name">{banner.text}</span>
      )}
    </li>
  );
}

export function PresenceTheatre() {
  const banners = useCivStore((state) => state.presence.banners);
  const bubbles = useCivStore((state) => state.presence.bubbles);
  const empty = banners.length === 0 && bubbles.length === 0;

  useEffect(() => {
    if (empty) return;
    const timer = setInterval(() => useCivStore.getState().prunePresence(Date.now()), PRUNE_MS);
    return () => clearInterval(timer);
  }, [empty]);

  if (empty) return null;
  return (
    <>
      <div className="presence-layer" aria-hidden={bubbles.length === 0}>
        {banners
          .filter((banner) => (banner.kind === "joined" || banner.kind === "left" || banner.kind === "returned") && banner.citizen !== null)
          .map((banner) => (
            <Beam key={`beam-${banner.id}`} banner={banner} />
          ))}
        {bubbles.map((bubble) => (
          <Bubble key={`${bubble.citizen}-${bubble.until}`} bubble={bubble} />
        ))}
      </div>
      {banners.length > 0 && (
        <ul className="presence-banners" aria-live="polite">
          {banners.map((banner) => (
            <BannerRow key={banner.id} banner={banner} />
          ))}
        </ul>
      )}
    </>
  );
}

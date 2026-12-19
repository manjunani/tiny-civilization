import { useEffect } from "react";
import { cosmosBannerView } from "../cosmos/banners";
import { useKardashev } from "../cosmos/hooks";
import { SHOCK_LABELS } from "../sim/scenarios";
import { storyBannerView } from "../story/banners";
import type { CivEvent, ShockKind } from "../sim/types";
import { useCivStore } from "../store";
import { eraSummaryFacts, splitWords } from "../ui/format";
import { Icon } from "../ui/Icon";

const ERA_MS = 9000;
const BANNER_MS = 6500;

interface BannerView {
  overline: string;
  title: string;
  text: string;
  tone: "gold" | "bad" | "neutral";
}

export function bannerView(event: CivEvent, era: string | undefined, shockKind: string | undefined): BannerView {
  switch (event.kind) {
    case "EraReached":
      return { overline: "A new era", title: era ? `The ${splitWords(String(era))} era` : "A new era", text: event.text, tone: "gold" };
    case "RungReached":
      return { overline: "Escape ladder", title: "A rung is reached", text: event.text, tone: "gold" };
    case "RungLost":
      return { overline: "Escape ladder", title: "A rung is lost", text: event.text, tone: "bad" };
    case "Shock": {
      const label = shockKind ? (SHOCK_LABELS[shockKind as ShockKind] ?? splitWords(shockKind)) : "A shock";
      return { overline: "Shock", title: label, text: event.text, tone: "bad" };
    }
    case "Schism":
      return { overline: "Society", title: "A schism", text: event.text, tone: "bad" };
    default:
      return { overline: splitWords(event.kind), title: splitWords(event.kind), text: event.text, tone: "neutral" };
  }
}

export function Banner() {
  const banner = useCivStore((state) => state.banners[0] ?? null);
  const era = useCivStore((state) => state.frame?.stats.era);
  const shockKind = useCivStore((state) => state.frame?.shock?.kind);
  const dismiss = useCivStore((state) => state.dismissBanner);
  const kardashevTier = useKardashev()?.tier ?? null;

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => dismiss(banner.nonce), banner.event.kind === "EraReached" ? ERA_MS : BANNER_MS);
    return () => clearTimeout(timer);
  }, [banner, dismiss]);

  if (!banner) return null;
  const view =
    cosmosBannerView(banner.event.kind, banner.event.text, kardashevTier) ??
    storyBannerView(banner.event.kind, banner.event.text) ??
    bannerView(banner.event, era, shockKind);
  const { facts } = banner.event.kind === "EraReached" ? eraSummaryFacts(banner.event.summary) : { facts: [] };
  const duration = banner.event.kind === "EraReached" ? ERA_MS : BANNER_MS;
  return (
    <aside className={`banner banner--${view.tone}`} role="status" aria-live="polite" key={banner.nonce}>
      <div className="banner__rule" aria-hidden="true" />
      <div className="banner__content">
        <span className="banner__overline">{view.overline}</span>
        <h2 className="banner__title">{view.title}</h2>
        <p className="banner__text">{view.text}</p>
        {facts.length > 0 && (
          <dl className="banner__facts">
            {facts.slice(0, 5).map((fact) => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd className="mono">{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <button type="button" className="hud-icon-btn banner__close" onClick={() => dismiss(banner.nonce)}>
        <Icon name="close" size={14} />
        <span className="visually-hidden">Dismiss</span>
      </button>
      <div className="banner__timer" style={{ animationDuration: `${duration}ms` }} aria-hidden="true" />
    </aside>
  );
}

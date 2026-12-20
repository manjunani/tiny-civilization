import { useState } from "react";
import { useCivStore } from "../store";
import { Icon } from "../ui/Icon";
import type { CardRequest } from "./cardData";
import type { CardFormat } from "./layout";
import "./cards.css";
import { importWithRetry } from "../ui/importWithRetry";

const FORMATS: readonly { format: CardFormat; label: string; hint: string }[] = [
  { format: "4:5", label: "4:5", hint: "Feed post, 1080 by 1350" },
  { format: "9:16", label: "9:16", hint: "Story or reel, 1080 by 1920" },
];

export function ShareCardButton({ request, label = "Card", compact = false }: { request: CardRequest; label?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<CardFormat | null>(null);

  const make = async (format: CardFormat) => {
    setBusy(format);
    try {
      const module = await importWithRetry(() => import("./render"));
      await module.shareCard(request, format);
      setOpen(false);
    } catch (error) {
      useCivStore.getState().pushNotice(`The card could not be made: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <span className={`share-card ${compact ? "share-card--compact" : ""}`}>
      <button
        type="button"
        className={compact ? "share-card__icon" : "hud-btn"}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
        title="Save a shareable picture card"
      >
        <Icon name="download" size={14} />
        {compact ? <span className="visually-hidden">{label}</span> : label}
      </button>
      {open && (
        <span className="share-card__menu glass" role="menu" aria-label="Card shape">
          {FORMATS.map((entry) => (
            <button
              key={entry.format}
              type="button"
              role="menuitem"
              className="hud-btn hud-btn--small"
              disabled={busy !== null}
              onClick={() => void make(entry.format)}
              title={entry.hint}
            >
              {busy === entry.format ? "Drawing…" : entry.label}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

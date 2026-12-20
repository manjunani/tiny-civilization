import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { downloadBlob } from "../capture/snapshot";
import { sim } from "../sim/controller";
import { worldShareUrl } from "../sim/deepLink";
import { useCivStore, type WorldSettings } from "../store";
import { Icon } from "../ui/Icon";
import { ACHIEVEMENTS, achievementsFile, MAX_ACHIEVEMENT_BYTES, mergeUnlocks, parseAchievements } from "./achievements";
import { CRADLE_NAMES } from "./cradles";
import { dailyCard, dailyChallenge, progressText } from "./daily";
import { downloadJson, readJsonFile } from "./files";
import { CURATED_GALLERY, galleryFile, MAX_GALLERY_BYTES, MAX_HOOK, MAX_TITLE, mergeGallery, parseEntry, parseGallery, type GalleryEntry } from "./gallery";
import { MAX_REEL_YEARS } from "./highlights";
import { useToyboxStore, type ToyboxTab } from "./toyboxStore";
import "./toybox.css";
import { importWithRetry } from "../ui/importWithRetry";
import { useThrottledCiv } from "../sim/useThrottled";

const TABS: readonly { id: ToyboxTab; label: string }[] = [
  { id: "reel", label: "Reel" },
  { id: "gallery", label: "Seeds" },
  { id: "daily", label: "Daily" },
  { id: "badges", label: "Badges" },
  { id: "museum", label: "Museum" },
];

const REEL_YEAR_CHOICES = [1, 5, 10, 20, 30, MAX_REEL_YEARS] as const;

function notice(message: string, tone: "warning" | "calm" = "warning"): void {
  useCivStore.getState().pushNotice(message, tone);
}

function failure(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function settingsSummary(settings: WorldSettings): string {
  const place = settings.map === "Earth" ? (settings.start ? `Earth, ${CRADLE_NAMES[settings.start]}` : "Earth") : "Island";
  const mode = settings.mode === "Directive" && settings.scenario ? `Directive: ${settings.scenario.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}` : settings.mode;
  return `${place} · ${mode} · ${settings.citizens} people`;
}

function openWorld(seed: number, settings: WorldSettings, simVersion: string | null = null): void {
  useCivStore.getState().setHudPanel(null);
  sim.startLocal(seed, settings, { version: simVersion, what: "This seed" });
  sim.play();
}

function FilePicker({ label, onFile }: { label: string; onFile(file: File): void }) {
  const ref = useRef<HTMLInputElement>(null);
  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) onFile(file);
  };
  return (
    <>
      <button type="button" className="hud-btn" onClick={() => ref.current?.click()}>
        <Icon name="add" size={14} />
        {label}
      </button>
      <input ref={ref} type="file" accept=".json,application/json" className="visually-hidden" tabIndex={-1} aria-hidden="true" onChange={change} />
    </>
  );
}

function ReelPreview({ canvas }: { canvas: HTMLCanvasElement | null }) {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = holder.current;
    if (!host || !canvas) return;
    canvas.classList.add("toybox-reel__canvas");
    host.appendChild(canvas);
    return () => {
      if (canvas.parentElement === host) host.removeChild(canvas);
    };
  }, [canvas]);
  return <div ref={holder} className="toybox-reel__preview" aria-hidden="true" />;
}

const PHASE_TEXT = {
  idle: "",
  preparing: "Choosing the most dramatic moments…",
  simulating: "Re-living the world from its seed to reach each moment",
  recording: "Recording 30 seconds",
  done: "",
  error: "",
} as const;

function ReelTab() {
  const reel = useToyboxStore((state) => state.reel);
  const years = useToyboxStore((state) => state.reelYears);
  const mode = useCivStore((state) => state.mode);
  const busy = reel.phase === "preparing" || reel.phase === "simulating" || reel.phase === "recording";
  const run = () => void importWithRetry(() => import("./reelController")).then((module) => module.makeReel(years)).catch((error: unknown) => notice(`The reel could not start: ${failure(error)}`));
  const cancel = () => void importWithRetry(() => import("./reelController")).then((module) => module.cancelReel());
  return (
    <section className="toybox__section" aria-labelledby="toybox-reel">
      <h3 id="toybox-reel" className="hud-overline">
        Highlight reel
      </h3>
      <label className="toybox__field">
        <span>Make a 30-second vertical reel of the last</span>
        <select className="hud-input toybox__select" value={years} disabled={busy} onChange={(event) => useToyboxStore.getState().setReelYears(Number(event.target.value))}>
          {REEL_YEAR_CHOICES.map((choice) => (
            <option key={choice} value={choice}>
              {choice} {choice === 1 ? "year" : "years"}
            </option>
          ))}
        </select>
      </label>
      <div className="toybox__row">
        {busy ? (
          <button type="button" className="hud-btn" onClick={cancel}>
            <Icon name="close" size={14} />
            Cancel
          </button>
        ) : (
          <button type="button" className="hud-btn toybox__primary" onClick={run}>
            <Icon name="live" size={14} />
            Make the reel
          </button>
        )}
      </div>
      {busy && (
        <>
          <div className="toybox__progress" role="progressbar" aria-label={PHASE_TEXT[reel.phase]} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(reel.fraction * 100)}>
            <span style={{ width: `${Math.round(reel.fraction * 100)}%` }} />
          </div>
          <p className="hint" role="status">
            {PHASE_TEXT[reel.phase]}
            {reel.phase !== "preparing" ? ` (${Math.round(reel.fraction * 100)}%)` : ""}
          </p>
        </>
      )}
      {reel.message && (
        <p className={reel.phase === "error" ? "toybox__error" : "hint"} role={reel.phase === "error" ? "alert" : "status"}>
          {reel.message}
        </p>
      )}
      {reel.phase === "recording" && <ReelPreview canvas={reel.canvas} />}
      <p className="hint">
        {mode === "live"
          ? "The shared world is cut from the frames this tab has seen (about the last few minutes of play)."
          : "Your world is re-simulated from its seed and your commands in a background worker, so the reel can reach back in time."}{" "}
        Keep this tab in front while it records. The 1080 x 1920 WebM goes to your downloads; nothing is uploaded.
      </p>
    </section>
  );
}

function GalleryRow({ entry, onRemove }: { entry: GalleryEntry; onRemove?: () => void }) {
  const [shared, setShared] = useState<string | null>(null);
  const share = async () => {
    const url = worldShareUrl(window.location.href, entry.seed, entry.settings);
    try {
      await navigator.clipboard.writeText(url);
      notice("Link copied.", "calm");
    } catch {
      setShared(url);
    }
  };
  return (
    <li className="toybox-gallery__row">
      <div className="toybox-gallery__text">
        <strong>{entry.title}</strong>
        {entry.hook && <span>{entry.hook}</span>}
        <span className="hint mono">
          Seed {entry.seed} · {settingsSummary(entry.settings)}
        </span>
        {shared && <input className="hud-input mono" readOnly value={shared} aria-label="Share link" onFocus={(event) => event.target.select()} />}
      </div>
      <div className="toybox-gallery__actions">
        <button type="button" className="hud-btn hud-btn--small" onClick={() => openWorld(entry.seed, entry.settings, entry.simVersion)}>
          Open
        </button>
        <button type="button" className="hud-btn hud-btn--small" onClick={() => void share()} title="Copy a link that opens this seed">
          <Icon name="link" size={12} />
          <span className="visually-hidden">Copy link to {entry.title}</span>
        </button>
        {onRemove && (
          <button type="button" className="hud-btn hud-btn--small" onClick={onRemove} title="Remove from your seeds">
            <Icon name="close" size={12} />
            <span className="visually-hidden">Remove {entry.title}</span>
          </button>
        )}
      </div>
    </li>
  );
}

function GalleryTab() {
  const mine = useToyboxStore((state) => state.gallery);
  const seed = useCivStore((state) => state.seed);
  const settings = useCivStore((state) => state.worldSettings);
  const local = useCivStore((state) => state.mode === "local" && !state.origin.active);
  const [title, setTitle] = useState("");
  const [hook, setHook] = useState("");
  const add = () => {
    const entry = parseEntry({ seed, ...settings, cradle: settings.start, title, hook, sim: useCivStore.getState().frame?.sim_version });
    if (!entry) return;
    if (mine.some((existing) => existing.key === entry.key)) {
      notice("That world is already in your seeds.", "calm");
      return;
    }
    useToyboxStore.getState().setGallery(mergeGallery(mine, [entry]));
    setTitle("");
    setHook("");
  };
  const importFile = async (file: File) => {
    try {
      const incoming = parseGallery(await readJsonFile(file, MAX_GALLERY_BYTES, "gallery file"));
      const merged = mergeGallery(useToyboxStore.getState().gallery, incoming);
      useToyboxStore.getState().setGallery(merged);
      notice(`Added ${merged.length - mine.length} of ${incoming.length} seeds.`, "calm");
    } catch (error) {
      notice(failure(error));
    }
  };
  return (
    <>
      <section className="toybox__section" aria-labelledby="toybox-mine">
        <h3 id="toybox-mine" className="hud-overline">
          Your seeds (this session)
        </h3>
        {local && (
          <div className="toybox-gallery__add">
            <input className="hud-input" maxLength={MAX_TITLE} placeholder={`Name for seed ${seed}`} value={title} onChange={(event) => setTitle(event.target.value)} aria-label="Name for this world" />
            <input className="hud-input" maxLength={MAX_HOOK} placeholder="One line: why it is worth watching" value={hook} onChange={(event) => setHook(event.target.value)} aria-label="Why this world is worth watching" />
            <button type="button" className="hud-btn" onClick={add}>
              <Icon name="add" size={14} />
              Add this world
            </button>
          </div>
        )}
        {mine.length > 0 && (
          <ul className="toybox-gallery">
            {mine.map((entry) => (
              <GalleryRow key={entry.key} entry={entry} onRemove={() => useToyboxStore.getState().setGallery(mine.filter((other) => other.key !== entry.key))} />
            ))}
          </ul>
        )}
        <div className="toybox__row">
          <button type="button" className="hud-btn" disabled={mine.length === 0} onClick={() => downloadJson("tiny-civilization-seeds.json", galleryFile(mine))}>
            <Icon name="download" size={14} />
            Export file
          </button>
          <FilePicker label="Import file" onFile={(file) => void importFile(file)} />
        </div>
        <p className="hint">Nothing is kept after you close the tab: export the file to keep your seeds.</p>
      </section>
      <section className="toybox__section" aria-labelledby="toybox-curated">
        <h3 id="toybox-curated" className="hud-overline">
          Curated seeds
        </h3>
        <ul className="toybox-gallery">
          {CURATED_GALLERY.map((entry) => (
            <GalleryRow key={entry.key} entry={entry} />
          ))}
        </ul>
      </section>
    </>
  );
}

function DailyTab() {
  const today = useMemo(() => dailyChallenge(new Date()), []);
  const run = useToyboxStore((state) => state.daily);
  const frame = useThrottledCiv((state) => state.frame);
  const seed = useCivStore((state) => state.seed);
  const local = useCivStore((state) => state.mode === "local");
  const [busy, setBusy] = useState(false);
  const playing = run !== null && local && seed === run.challenge.seed;
  const play = () => {
    useToyboxStore.getState().setDaily({ challenge: today, progress: { state: "open", year: null } });
    openWorld(today.seed, today.settings);
  };
  const card = async () => {
    if (!run || !frame) return;
    setBusy(true);
    try {
      const { renderCard } = await importWithRetry(() => import("../cards/render"));
      const blob = await renderCard(dailyCard(run.challenge, run.progress, frame, useCivStore.getState().events), "4:5");
      downloadBlob(blob, `tiny-civilization-daily-${run.challenge.date}.png`);
    } catch (error) {
      notice(`The card could not be made: ${failure(error)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="toybox__section" aria-labelledby="toybox-daily">
      <h3 id="toybox-daily" className="hud-overline">
        Daily challenge · {today.date} (UTC)
      </h3>
      <p className="toybox__headline">{today.title}</p>
      <p>{today.goalText}</p>
      <p className="hint mono">
        Seed {today.seed} · {settingsSummary(today.settings)}
      </p>
      <p className="hint">Everyone gets the same world today. It changes at midnight UTC.</p>
      <div className="toybox__row">
        <button type="button" className="hud-btn toybox__primary" onClick={play}>
          <Icon name="play" size={14} />
          {playing ? "Start today's challenge again" : "Play today's challenge"}
        </button>
      </div>
      {playing && run && (
        <>
          <p role="status">
            <strong>{progressText(run.progress, frame)}</strong>
          </p>
          <div className="toybox__row">
            <button type="button" className="hud-btn" disabled={busy || !frame} onClick={() => void card()}>
              <Icon name="download" size={14} />
              {busy ? "Drawing…" : "Save result card (PNG)"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function BadgesTab() {
  const unlocks = useToyboxStore((state) => state.unlocks);
  const earned = new Map(unlocks.map((entry) => [entry.id, entry]));
  const importFile = async (file: File) => {
    try {
      const incoming = parseAchievements(await readJsonFile(file, MAX_ACHIEVEMENT_BYTES, "badge file"));
      const merged = mergeUnlocks(useToyboxStore.getState().unlocks, incoming);
      useToyboxStore.getState().setUnlocks(merged);
      notice(`Badge file read: ${merged.length} of ${ACHIEVEMENTS.length} badges.`, "calm");
    } catch (error) {
      notice(failure(error));
    }
  };
  return (
    <section className="toybox__section" aria-labelledby="toybox-badges">
      <h3 id="toybox-badges" className="hud-overline">
        Badges · {earned.size} of {ACHIEVEMENTS.length}
      </h3>
      <ul className="toybox-badges">
        {ACHIEVEMENTS.map((badge) => {
          const unlock = earned.get(badge.id);
          return (
            <li key={badge.id} className="toybox-badge" data-earned={unlock !== undefined}>
              <Icon name="star" size={16} />
              <span className="toybox-badge__text">
                <strong>{badge.title}</strong>
                <span className="hint">{badge.text}</span>
                {unlock && (
                  <span className="hint mono">
                    Year {unlock.year}
                    {unlock.seed !== null ? ` · seed ${unlock.seed}` : ""}
                    {unlock.on ? ` · ${unlock.on}` : ""}
                  </span>
                )}
              </span>
              <span className="visually-hidden">{unlock ? "Earned" : "Not yet earned"}</span>
            </li>
          );
        })}
      </ul>
      <div className="toybox__row">
        <button type="button" className="hud-btn" disabled={unlocks.length === 0} onClick={() => downloadJson("tiny-civilization-badges.json", achievementsFile(unlocks))}>
          <Icon name="download" size={14} />
          Export file
        </button>
        <FilePicker label="Import file" onFile={(file) => void importFile(file)} />
      </div>
      <p className="hint">Badges last for this session only. Export the file to carry them to another day.</p>
    </section>
  );
}

function MuseumTab() {
  const [busy, setBusy] = useState(false);
  const ready = useCivStore((state) => state.frame !== null && !state.origin.active);
  const exportNow = async () => {
    setBusy(true);
    try {
      const module = await importWithRetry(() => import("./museum"));
      await module.exportExhibit();
    } catch (error) {
      notice(`The exhibit could not be made: ${failure(error)}`);
    } finally {
      setBusy(false);
    }
  };
  const open = async (file: File) => {
    try {
      const module = await importWithRetry(() => import("./museum"));
      await module.openExhibitFile(file);
      useCivStore.getState().setHudPanel(null);
    } catch (error) {
      notice(failure(error));
    }
  };
  return (
    <section className="toybox__section" aria-labelledby="toybox-museum">
      <h3 id="toybox-museum" className="hud-overline">
        World museum
      </h3>
      <p>Save this world as an exhibit: its map, chronicle, notable citizens, ruins, an epitaph, and the seed and commands to rebuild it.</p>
      <div className="toybox__row">
        <button type="button" className="hud-btn" disabled={busy || !ready} onClick={() => void exportNow()}>
          <Icon name="download" size={14} />
          {busy ? "Gathering…" : "Export exhibit"}
        </button>
        <FilePicker label="Open an exhibit" onFile={(file) => void open(file)} />
      </div>
      <p className="hint">Exhibits open read-only in a viewer; the running world is not touched. Files stay on your computer.</p>
    </section>
  );
}

export default function ToyboxPanel({ onClose }: { onClose(): void }) {
  const tab = useToyboxStore((state) => state.tab);
  return (
    <div className="hud-popover hud-popover--toybox toybox glass" role="dialog" aria-label="Toybox: reels, seeds, daily challenge, badges and museum">
      <header className="hud-popover__head">
        <h2 className="hud-overline">Toybox</h2>
        <button type="button" className="hud-icon-btn" onClick={onClose} title="Close (Esc)">
          <Icon name="close" size={14} />
          <span className="visually-hidden">Close the toybox</span>
        </button>
      </header>
      <div className="toybox__tabs" role="tablist" aria-label="Toybox tools">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            id={`toybox-tab-${entry.id}`}
            aria-selected={tab === entry.id}
            aria-controls="toybox-panel"
            className="toybox__tab"
            onClick={() => useToyboxStore.getState().setTab(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <div id="toybox-panel" role="tabpanel" aria-labelledby={`toybox-tab-${tab}`} className="toybox__body">
        {tab === "reel" && <ReelTab />}
        {tab === "gallery" && <GalleryTab />}
        {tab === "daily" && <DailyTab />}
        {tab === "badges" && <BadgesTab />}
        {tab === "museum" && <MuseumTab />}
      </div>
    </div>
  );
}


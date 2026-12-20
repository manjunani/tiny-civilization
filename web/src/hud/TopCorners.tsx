import { useEffect, useMemo, useState } from "react";
import { hasRealmNews, RealmPanel } from "../realm/ui/RealmPanel";
import { sim } from "../sim/controller";
import { liveShareUrl, worldShareUrl } from "../sim/deepLink";
import { LIVE_SERVER } from "../sim/liveServer";
import { SCENARIOS } from "../sim/scenarios";
import { SHOCK_LABELS } from "../sim/scenarios";
import { ERAS, MAX_FIREWALL, type ScenarioStatus, type ShockKind } from "../sim/types";
import { useCivStore, type ConnectionState } from "../store";
import { formatInteger, splitWords } from "../ui/format";
import { Icon } from "../ui/Icon";
import { ERA_TECHNOLOGIES, eraIndex } from "./tech";

const CONNECTION_LABELS: Record<ConnectionState, { text: string; tone: "good" | "watch" | "bad" | "idle" }> = {
  idle: { text: "Idle", tone: "idle" },
  loading: { text: "Loading", tone: "watch" },
  ready: { text: "Running in this tab", tone: "good" },
  connecting: { text: "Connecting", tone: "watch" },
  live: { text: "Live", tone: "good" },
  closed: { text: "Disconnected", tone: "bad" },
  ended: { text: "Stream ended", tone: "idle" },
  error: { text: "Error", tone: "bad" },
};

const SCENARIO_TONES: Record<ScenarioStatus, "watch" | "good" | "bad"> = { Active: "watch", Won: "good", Lost: "bad" };

function useTransientLabel(initial: string): [string, (label: string) => void] {
  const [label, setLabel] = useState(initial);
  useEffect(() => {
    if (label === initial) return;
    const timer = setTimeout(() => setLabel(initial), 2000);
    return () => clearTimeout(timer);
  }, [label, initial]);
  return [label, setLabel];
}

function LiveForm() {
  const liveUrl = useCivStore((state) => state.liveUrl);
  const [draft, setDraft] = useState(liveUrl);
  useEffect(() => setDraft(liveUrl), [liveUrl]);
  return (
    <form
      className="menu__form"
      onSubmit={(event) => {
        event.preventDefault();
        useCivStore.getState().setHudPanel(null);
        sim.startLive(draft);
      }}
    >
      <label className="menu__field">
        <span className="hud-overline">Live server</span>
        <input
          className="hud-input mono"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          readOnly={LIVE_SERVER.locked}
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      <button type="submit" className="hud-btn">
        Connect
      </button>
    </form>
  );
}

function MenuPanel() {
  const mode = useCivStore((state) => state.mode);
  const ready = useCivStore((state) => state.connection === "ready");
  const hasFrame = useCivStore((state) => state.frame !== null);
  const seed = useCivStore((state) => state.seed);
  const settings = useCivStore((state) => state.worldSettings);
  const devMode = useCivStore((state) => state.devMode);
  const smoothMap = useCivStore((state) => state.smoothMap);
  const earthMap = useCivStore((state) => state.terrain?.map === "Earth");
  const origin = useCivStore((state) => state.origin.active);
  const terrainReady = useCivStore((state) => state.terrain !== null);
  const [shareLabel, setShareLabel] = useTransientLabel("Copy replay link");
  const [worldLabel, setWorldLabel] = useTransientLabel("Copy world link");
  const [liveLabel, setLiveLabel] = useTransientLabel("Copy live link");
  const selectedId = useCivStore((state) => state.selectedId);

  const copyLink = async (link: string, done: (label: string) => void, label: string) => {
    try {
      await navigator.clipboard.writeText(link);
      done(label);
    } catch {
      window.prompt("Copy this link", link);
    }
  };
  const [chronicleBusy, setChronicleBusy] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const close = () => useCivStore.getState().setHudPanel(null);

  const share = async () => {
    try {
      const link = await sim.shareLink();
      try {
        await navigator.clipboard.writeText(link);
        setShareLabel("Link copied");
      } catch {
        window.prompt("Copy this replay link", link);
      }
    } catch (error) {
      useCivStore.getState().pushNotice(error instanceof Error ? error.message : String(error));
    }
  };

  const chronicle = async () => {
    setChronicleBusy(true);
    try {
      await sim.downloadChronicle();
    } catch (error) {
      useCivStore.getState().pushNotice(`Chronicle failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setChronicleBusy(false);
    }
  };

  return (
    <div className="hud-popover hud-popover--menu glass" role="dialog" aria-label="Menu">
      {origin ? (
        <p className="menu__world">
          <span className="hud-overline">This world</span>
          <span>
            Origin · life from cells · seed <span className="mono">{seed}</span>
          </span>
        </p>
      ) : mode === "local" ? (
        <p className="menu__world">
          <span className="hud-overline">This world</span>
          <span>
            {settings.map} · {settings.mode}
            {settings.scenario ? ` · ${SCENARIOS[settings.scenario].title}` : ""} · seed <span className="mono">{seed}</span>
          </span>
        </p>
      ) : (
        <p className="menu__world">
          <span className="hud-overline">Watching</span>
          <span>A shared world on a server</span>
        </p>
      )}
      <div className="menu__list">
        <button
          type="button"
          className="menu__item"
          onClick={() => {
            close();
            useCivStore.getState().openNewWorld("new");
          }}
        >
          <Icon name="add" size={16} />
          New world…
        </button>
        <button
          type="button"
          className="menu__item"
          disabled={!terrainReady}
          onClick={() => useCivStore.getState().setTabletopOpen(true)}
          title="The same world as a diorama on a table, in 3D. With a Quest 3, put it on your real table."
        >
          <Icon name="layers" size={16} />
          3D tabletop
        </button>
        {mode === "local" && !origin && (
          <button type="button" className="menu__item" disabled={!ready} onClick={() => void share()} title="Seed and your commands live in the link's fragment; nothing is uploaded">
            <Icon name="link" size={16} />
            {shareLabel}
          </button>
        )}
        {mode === "local" && !origin && (
          <button
            type="button"
            className="menu__item"
            onClick={() => void copyLink(worldShareUrl(window.location.href, seed, settings), setWorldLabel, "World link copied")}
            title="Seed, mode, map and cradle in the address: anyone who opens it starts this same world from day one"
          >
            <Icon name="link" size={16} />
            {worldLabel}
          </button>
        )}
        {mode === "local" && !origin && (
          <button
            type="button"
            className="menu__item"
            onClick={() => useCivStore.getState().openNewWorld("remix")}
            title="Start again from the same seed and settings, then nudge it your own way"
          >
            <Icon name="refresh" size={16} />
            Remix this world…
          </button>
        )}
        {mode === "live" && (
          <button
            type="button"
            className="menu__item"
            onClick={() => void copyLink(liveShareUrl(window.location.href, selectedId), setLiveLabel, "Live link copied")}
            title={selectedId === null ? "A link that opens this shared world" : "A link that opens this shared world on the selected citizen"}
          >
            <Icon name="link" size={16} />
            {selectedId === null ? liveLabel : liveLabel === "Copy live link" ? `Copy live link to #${selectedId}` : liveLabel}
          </button>
        )}
        {!origin && (
          <button type="button" className="menu__item" disabled={!hasFrame || chronicleBusy} onClick={() => void chronicle()}>
            <Icon name="download" size={16} />
            {chronicleBusy ? "Writing the chronicle…" : "Download chronicle"}
          </button>
        )}
        {origin && (
          <button
            type="button"
            className="menu__item"
            onClick={() => {
              close();
              sim.startLocal();
            }}
          >
            <Icon name="people" size={16} />
            Back to forty people
          </button>
        )}
        {mode === "live" && (
          <button
            type="button"
            className="menu__item"
            onClick={() => {
              close();
              sim.startLocal();
            }}
          >
            <Icon name="home" size={16} />
            Back to my own world
          </button>
        )}
        <button
          type="button"
          className="menu__item"
          aria-pressed={smoothMap}
          disabled={!earthMap}
          onClick={() => useCivStore.getState().setSmoothMap(!smoothMap)}
          title={earthMap ? "Smooth map blends the Earth's terrain with relief shading and drawn coastlines; classic tiles show every tile as a square. The simulation is the same either way." : "Map style applies to the Earth map"}
        >
          <Icon name="globe" size={16} />
          Smooth map
          <span className="menu__state">{smoothMap ? "On" : "Off · classic tiles"}</span>
        </button>
        <button type="button" className="menu__item" aria-pressed={devMode} onClick={() => useCivStore.getState().setDevMode(!devMode)}>
          <Icon name="code" size={16} />
          {devMode ? "Hide tick and Step" : "Show tick and Step"}
        </button>
        <button type="button" className="menu__item" aria-expanded={aboutOpen} onClick={() => setAboutOpen((value) => !value)}>
          <Icon name="info" size={16} />
          About
        </button>
      </div>
      {aboutOpen && (
        <div className="menu__about">
          <p>
            Tiny Civilization runs entirely in this tab. Nothing is stored: no cookies, no local storage. Closing the tab ends the world.
          </p>
          <p>
            Map data: Natural Earth (public domain) and NOAA ETOPO elevation (public domain). Coastlines and terrain only; names of places
            and people are invented.
          </p>
        </div>
      )}
      {LIVE_SERVER.available && <LiveForm />}
    </div>
  );
}

function TechTree() {
  const technologies = useCivStore((state) => state.frame?.stats.technologies);
  const era = useCivStore((state) => state.frame?.stats.era);
  const mode = useCivStore((state) => state.mode);
  const ready = useCivStore((state) => state.connection === "ready");
  const worldMode = useCivStore((state) => state.frame?.stats.mode ?? state.worldSettings.mode);
  const [granting, setGranting] = useState(false);
  const known = useMemo(() => new Set<string>(technologies ?? []), [technologies]);
  const currentEra = eraIndex(era);
  const canGrant = mode === "local" && ready && worldMode === "Directive";
  return (
    <div className="hud-popover hud-popover--tech glass" role="dialog" aria-label="Technology tree">
      <header className="hud-popover__head">
        <h3 className="hud-overline">Technology</h3>
        {canGrant && (
          <button type="button" className="hud-btn hud-btn--small" aria-pressed={granting} data-selected={granting} onClick={() => setGranting((value) => !value)}>
            {granting ? "Done granting" : "Grant a tech"}
          </button>
        )}
      </header>
      <ol className="tech-tree">
        {ERAS.map((name, index) => (
          <li key={name} className={`tech-tree__era ${index < currentEra ? "is-past" : ""} ${index === currentEra ? "is-current" : ""}`} aria-current={index === currentEra ? "step" : undefined}>
            <span className="tech-tree__name">{name}</span>
            <ul className="tech-tree__techs">
              {ERA_TECHNOLOGIES[name].map((tech) => {
                const discovered = known.has(tech);
                if (granting && canGrant && !discovered) {
                  return (
                    <li key={tech}>
                      <button type="button" className="tech-chip tech-chip--grant" onClick={() => sim.grantTech(tech)}>
                        + {tech}
                      </button>
                    </li>
                  );
                }
                return (
                  <li key={tech} className={`tech-chip ${discovered ? "tech-chip--known" : ""}`} aria-label={`${tech}${discovered ? ", discovered" : ", not yet discovered"}`}>
                    {discovered && <span aria-hidden="true">✓ </span>}
                    {tech}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}

function WardenControl() {
  const firewall = useCivStore((state) => state.frame?.stats.firewall ?? state.worldSettings.firewall);
  const local = useCivStore((state) => state.mode === "local" && state.connection === "ready");
  const [draft, setDraft] = useState(firewall);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(firewall);
  }, [firewall, editing]);
  const commit = () => {
    setEditing(false);
    if (draft !== firewall) sim.setFirewall(draft);
  };
  return (
    <label className="warden">
      <span className="warden__head">
        <span className="hud-overline">Warden firewall</span>
        <span className="mono">{draft}</span>
      </span>
      <input
        type="range"
        className="hud-range"
        min={0}
        max={MAX_FIREWALL}
        step={5}
        value={draft}
        disabled={!local}
        aria-valuetext={`${draft}, upkeep ${(1 + draft / 100).toFixed(2)} times`}
        onChange={(event) => {
          setEditing(true);
          setDraft(Number(event.target.value));
        }}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={() => {
          if (editing) commit();
        }}
      />
      <span className="hint">Each rung's upkeep costs {(1 + draft / 100).toFixed(2)}×. The only lever in Freedom mode.</span>
    </label>
  );
}

export function SealStatus() {
  const seal = useCivStore((state) => state.seal);
  const mode = useCivStore((state) => state.mode);
  if (mode === "live") {
    return <p className="seal-line">The live world runs on the server; its sealed-box checks run there.</p>;
  }
  if (seal.status === "unknown") return <p className="seal-line">Checking the box…</p>;
  if (seal.status === "sealed") {
    return (
      <p className="seal-line seal-line--good">
        <Icon name="shield" size={14} /> Sealed: civ.wasm declares 0 imports, so the simulation cannot reach the network, files, clock or this
        page. Agent text is display only.
      </p>
    );
  }
  const list = seal.imports.map((entry) => `${entry.module}.${entry.name} (${entry.kind})`).join(", ");
  return (
    <p className="seal-line seal-line--bad" role="alert">
      <Icon name="warning" size={14} /> Open: civ.wasm imports {list}
    </p>
  );
}

function BoxPopover() {
  return (
    <div className="hud-popover hud-popover--box glass" role="dialog" aria-label="The box">
      <WardenControl />
      <SealStatus />
    </div>
  );
}

function ConnectionDot() {
  const connection = useCivStore((state) => state.connection);
  const label = CONNECTION_LABELS[connection];
  return (
    <span className={`conn conn--${label.tone}`} role="status" title={label.text}>
      <span className="conn__dot" aria-hidden="true" />
      <span className="visually-hidden">{label.text}</span>
    </span>
  );
}

export function TopLeft() {
  const open = useCivStore((state) => state.hudPanel === "menu");
  const toggle = useCivStore((state) => state.toggleHudPanel);
  return (
    <div className="top-left">
      <div className="brand-pill glass">
        <button type="button" className="hud-icon-btn" aria-expanded={open} aria-haspopup="dialog" onClick={() => toggle("menu")} title="Menu">
          <Icon name="menu" size={18} />
          <span className="visually-hidden">Menu</span>
        </button>
        <span className="brand-pill__name">Tiny Civilization</span>
        <ConnectionDot />
      </div>
      {open && <MenuPanel />}
    </div>
  );
}

function ScenarioChip() {
  const status = useCivStore((state) => state.frame?.stats.scenario_status ?? null);
  const mode = useCivStore((state) => state.mode);
  const scenario = useCivStore((state) => state.worldSettings.scenario);
  if (status === null) return null;
  const info = mode === "local" && scenario ? SCENARIOS[scenario] : null;
  const tone = SCENARIO_TONES[status] ?? "watch";
  return (
    <span className={`scenario-pill glass scenario-pill--${tone}`} role="status" title={info ? `${info.start} Win: ${info.win} Fail: ${info.fail}` : undefined}>
      <span className="scenario-pill__name">{info?.title ?? "Scenario"}</span>
      <span className="scenario-pill__status">{status}</span>
    </span>
  );
}

function ShockChip() {
  const shock = useCivStore((state) => state.frame?.shock ?? null);
  const tick = useCivStore((state) => state.frame?.tick ?? 0);
  if (!shock || shock.until_tick < tick) return null;
  const label = SHOCK_LABELS[shock.kind as ShockKind] ?? splitWords(String(shock.kind));
  const days = Math.max(0, Math.ceil((shock.until_tick - tick) / 24));
  const severity = Math.round(shock.severity <= 1 ? shock.severity * 100 : shock.severity);
  return (
    <span className="shock-pill glass" role="status" title={`Severity ${severity}, until tick ${formatInteger(shock.until_tick)}`}>
      <Icon name="warning" size={14} />
      <span>{label}</span>
      <span className="mono">{days}d</span>
    </span>
  );
}

function RealmChip() {
  const open = useCivStore((state) => state.hudPanel === "realm");
  const toggle = useCivStore((state) => state.toggleHudPanel);
  const news = useCivStore((state) => hasRealmNews(state.frame));
  const wars = useCivStore((state) => (state.frame?.ties ?? []).filter((tie) => tie.standing === "War").length);
  if (!news) return null;
  return (
    <button type="button" className="realm-chip glass" aria-expanded={open} aria-haspopup="dialog" onClick={() => toggle("realm")} title="Faiths, diplomacy, sickness and the far people">
      <span>Realm</span>
      {wars > 0 && <span className="mono realm-chip__count">{wars} at war</span>}
    </button>
  );
}

export function TopRight() {
  const era = useCivStore((state) => state.frame?.stats.era);
  const panel = useCivStore((state) => state.hudPanel);
  const toggle = useCivStore((state) => state.toggleHudPanel);
  const seal = useCivStore((state) => state.seal.status);
  const mode = useCivStore((state) => state.mode);
  const firewall = useCivStore((state) => state.frame?.stats.firewall ?? 0);
  return (
    <div className="top-right">
      <div className="top-right__row">
        <ShockChip />
        <ScenarioChip />
        <RealmChip />
        <button
          type="button"
          className="era-chip glass"
          aria-expanded={panel === "tech"}
          aria-haspopup="dialog"
          onClick={() => toggle("tech")}
          title="Open the technology tree"
        >
          <span className="era-chip__label">Era</span>
          <span className="era-chip__name">{era ? splitWords(String(era)) : "–"}</span>
        </button>
        <button
          type="button"
          className={`box-chip glass ${mode === "local" && seal === "open" ? "box-chip--bad" : ""}`}
          aria-expanded={panel === "box"}
          aria-haspopup="dialog"
          onClick={() => toggle("box")}
          title="Warden firewall and the sealed box"
        >
          <Icon name={mode === "local" && seal === "open" ? "warning" : "shield"} size={15} />
          <span>Box</span>
          {firewall > 0 && <span className="mono box-chip__value">{firewall}</span>}
        </button>
      </div>
      {panel === "tech" && <TechTree />}
      {panel === "box" && <BoxPopover />}
      {panel === "realm" && <RealmPanel />}
    </div>
  );
}

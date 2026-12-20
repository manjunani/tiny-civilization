import { memo, useMemo } from "react";
import { ShareCardButton } from "../cards/ShareCardButton";
import { eventFocus } from "../map/geo";
import { sim } from "../sim/controller";
import { EVENT_KINDS, type CivEvent, type EventKind } from "../sim/types";
import { useCivStore } from "../store";
import { splitWords } from "./format";
import { Icon } from "./Icon";
import { useThrottledCiv } from "../sim/useThrottled";

const VISIBLE_ROWS = 300;

type KindGroup =
  | "life"
  | "loss"
  | "society"
  | "progress"
  | "world"
  | "agent"
  | "directive"
  | "knowledge"
  | "enlightenment"
  | "escape";

const KIND_GROUPS: Record<EventKind, KindGroup> = {
  Birth: "life",
  Pairing: "life",
  Death: "loss",
  Famine: "loss",
  Built: "progress",
  Discovery: "progress",
  Trade: "progress",
  EraReached: "progress",
  SettlementFounded: "society",
  LeaderChosen: "society",
  RuleSet: "society",
  Migration: "society",
  WeatherChange: "world",
  Season: "world",
  Influence: "world",
  AgentJoined: "agent",
  AgentLeft: "agent",
  AgentSaid: "agent",
  AgentDormant: "agent",
  AgentReturned: "agent",
  DirectiveIssued: "directive",
  DirectiveDone: "directive",
  DirectiveFailed: "loss",
  QuestionAsked: "knowledge",
  Enlightenment: "enlightenment",
  RungReached: "escape",
  RungLost: "loss",
  Escape: "escape",
  TechLost: "loss",
  Shock: "loss",
  ProphetRose: "society",
  Schism: "society",
  Raid: "loss",
  Truce: "society",
  Exiled: "society",
  Festival: "life",
  ScenarioWon: "directive",
  ScenarioLost: "loss",
  Reincarnated: "agent",
  KardashevStep: "progress",
  TypeReached: "escape",
  ClimateCrisis: "loss",
  Launch: "progress",
  LaunchFailed: "loss",
  ColonyFounded: "society",
  ColonyLost: "loss",
  Secession: "society",
  SwarmMilestone: "progress",
  FirstSignal: "knowledge",
  HeroMoment: "life",
  ForkGate: "escape",
  Learned: "progress",
  MachineStage: "escape",
  Singularity: "escape",
  Tripwire: "loss",
  MachineShutdown: "society",
  Breakout: "escape",
  Contact: "knowledge",
  FamineDilemma: "loss",
  TabooBroken: "society",
  CultureShift: "society",
  PlaceRenamed: "knowledge",
  FirstTranslator: "knowledge",
  WonderBegun: "progress",
  WonderPhase: "progress",
  WonderCompleted: "progress",
  WonderRuined: "loss",
  HouseFounded: "society",
  HouseHeir: "society",
  GuildFounded: "society",
  GuildMaster: "society",
  Surpassed: "progress",
  NemesisSworn: "loss",
  Duel: "society",
  RivalTheft: "loss",
  Reconciled: "society",
  FeudInherited: "loss",
  ProphecyMade: "knowledge",
  ProphecyKept: "knowledge",
  ProphecyBroken: "loss",
  MemorialRaised: "life",
  Remembrance: "life",
  RuinsFound: "world",
  FaithBorn: "society",
  TempleBuilt: "progress",
  HolyDay: "life",
  Pilgrimage: "society",
  FaithSpread: "society",
  FaithSchism: "society",
  Omen: "world",
  CurrencyAdopted: "progress",
  MarketOpened: "progress",
  RoadWorn: "progress",
  RichAndPoor: "society",
  Alliance: "society",
  War: "loss",
  Battle: "loss",
  Peace: "society",
  Tribute: "society",
  League: "society",
  CraftInvented: "progress",
  CraftLost: "loss",
  EpicSung: "knowledge",
  Flood: "loss",
  Wildfire: "loss",
  Earthquake: "loss",
  DroughtBegan: "loss",
  DroughtEnded: "world",
  ClimateShift: "world",
  Exodus: "loss",
  DefenseBuilt: "progress",
  HerdTamed: "progress",
  Nomads: "society",
  DistantCradle: "world",
  FirstContact: "knowledge",
  Outbreak: "loss",
  OutbreakEnded: "world",
  Quarantine: "society",
  Blame: "society",
  KnowingStranger: "agent",
  LetterDelivered: "agent",
  LetterLost: "loss",
  DiaryFound: "knowledge",
  Reading: "knowledge",
  NetCeremony: "enlightenment",
  NetFolly: "loss",
  OracleTrusted: "enlightenment",
  Charlatan: "society",
  InstitutionFounded: "knowledge",
  DoctrineRetold: "knowledge",
  CouncilFormed: "society",
  SkyDecided: "world",
  AgentsTalked: "agent",
  Bequest: "life",
  Pressure: "loss",
  Ending: "escape",
  CapsuleBuried: "world",
  CapsuleFound: "world",
};

function focusEvent(event: CivEvent): void {
  const state = useCivStore.getState();
  const focus = eventFocus(event, state.frame, state.terrain);
  state.focusOn(focus.x, focus.y, true);
  const firstCitizen = event.citizens[0];
  if (firstCitizen !== undefined && state.frame?.citizens.some((citizen) => citizen.id === firstCitizen)) {
    sim.select(firstCitizen);
  }
}

const EventRow = memo(function EventRow({ event }: { event: CivEvent }) {
  const group = KIND_GROUPS[event.kind] ?? "world";
  return (
    <li className={group === "enlightenment" || group === "escape" ? `events__item events__item--${group}` : "events__item"}>
      <button type="button" className="event" onClick={() => focusEvent(event)}>
        <span className="event__tick mono">t{event.tick}</span>
        <span className={`event__kind event__kind--${group}`}>{splitWords(event.kind)}</span>
        <span className="event__text">{event.text}</span>
      </button>
      <ShareCardButton request={{ kind: "event", event }} label={`Card for: ${event.text}`} compact />
    </li>
  );
});

export function EventLog({ onClose }: { onClose?: () => void }) {
  const events = useThrottledCiv((state) => state.events);
  const filter = useCivStore((state) => state.eventFilter);
  const setFilter = useCivStore((state) => state.setEventFilter);

  const visible = useMemo(() => {
    const rows: CivEvent[] = [];
    for (let index = events.length - 1; index >= 0 && rows.length < VISIBLE_ROWS; index -= 1) {
      const event = events[index] as CivEvent;
      if (filter === "all" || event.kind === filter) rows.push(event);
    }
    return rows;
  }, [events, filter]);

  return (
    <section className="card event-log" aria-labelledby="events-title">
      <header className="card__header">
        <Icon name="list" />
        <h2 id="events-title" className="card__title">
          Event log
        </h2>
        <span className="card__count mono">{events.length}</span>
        <div className="card__header-spacer" />
        <label className="field field--inline">
          <span className="field__label">Kind</span>
          <select
            className="input"
            value={filter}
            onChange={(event) => setFilter(event.target.value as EventKind | "all")}
          >
            <option value="all">All kinds</option>
            {EVENT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {splitWords(kind)}
              </option>
            ))}
          </select>
        </label>
        {onClose && (
          <button type="button" className="btn btn--quiet btn--small" onClick={onClose}>
            <Icon name="close" size={14} />
            <span className="visually-hidden">Close the log</span>
          </button>
        )}
      </header>
      <div className="card__scroll">
        {visible.length === 0 ? (
          <p className="empty">{events.length === 0 ? "Nothing has happened yet." : "No events of this kind yet."}</p>
        ) : (
          <ol className="events">
            {visible.map((event) => (
              <EventRow key={event.id} event={event} />
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

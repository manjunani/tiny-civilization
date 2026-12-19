import type { BodyTable, CosmosFrameView, CosmosView, EonsSpeed, StarTable } from "../cosmos/contract";
import { EONS_SPEEDS } from "../cosmos/contract";
import { cosmosController } from "../cosmos/controller";
import { canEnterEons } from "../cosmos/kardashev";
import { tabletopTierFor, type ScaleView, type TabletopTier } from "../cosmos/scale";
import { currentKardashev, useCosmosStore } from "../cosmos/store";
import { citizenSentence } from "../hud/sentences";
import { ORIGIN_SPEEDS } from "../origin/slice";
import type { OriginFrameView } from "../origin/types";
import { sim } from "../sim/controller";
import { speedName } from "../sim/time";
import { SPEEDS, type CivEvent, type Frame, type Speed, type TerrainView } from "../sim/types";
import { useCivStore } from "../store";
import type { DnaEntry } from "../story/contract";
import { dnaEntriesFromPairs } from "../story/dna";
import { normalizeDnaEntries } from "../story/normalize";
import { useStoryStore } from "../story/storyStore";
import { whyLine } from "../story/why";
import { dialDetents, dialModeFor, eonsDetentLabel, type Detent, type DialMode } from "./dialDetents";
import type { InspectorInput, PanelMode, TickerInput, TimeInput } from "./panels/models";

export interface TabletopViewState {
  origin: boolean;
  speed: number;
  playing: boolean;
  live: boolean;
  selectedId: number | null;
  following: boolean;
  organism: { x: number; y: number } | null;
  names: Readonly<Record<number, string>>;
  eons: boolean;
  eonsSpeed: number;
  eonsReady: boolean;
  scaleView: ScaleView;
}

export interface TabletopCosmos {
  view: CosmosView;
  frame: CosmosFrameView | null;
  bodies: BodyTable | null;
  stars: StarTable | null;
  preview: boolean;
  tier: TabletopTier;
  playing: boolean;
  eonsSpeed: number;
}

export interface PanelInputs {
  time: Omit<TimeInput, "note">;
  ticker: TickerInput;
  bannerNonce: number | null;
  inspector: InspectorInput;
}

export interface TabletopSource {
  terrain(): TerrainView | null;
  frame(): Frame | null;
  originFrame(): OriginFrameView | null;
  cosmos(): CosmosView | null;
  cosmosDetail(): TabletopCosmos | null;
  view(): TabletopViewState;
  panels(): PanelInputs;
  onFrame(cb: () => void): () => void;
  onPanels(cb: () => void): () => void;
}

export interface TabletopActions {
  select(id: number | null): void;
  follow(id: number): void;
  setSpeed(speed: number): void;
  pause(): void;
  play(): void;
  inspectOrganism(x: number, y: number): void;
  clearOrganism(): void;
  setEonsSpeed(speed: number): void;
  enterEons(): void;
  stepScale(delta: 1 | -1): void;
  cycleScale(): void;
}

export function dialModeOf(view: Pick<TabletopViewState, "origin" | "eons" | "eonsReady">): DialMode {
  return dialModeFor({ origin: view.origin, eons: view.eons, eonsReady: view.eonsReady });
}

export function detentsOf(view: Pick<TabletopViewState, "origin" | "eons" | "eonsReady">): readonly Detent[] {
  return dialDetents(dialModeOf(view));
}

export function dialSpeedOf(view: Pick<TabletopViewState, "eons" | "speed" | "eonsSpeed">): number {
  return view.eons ? view.eonsSpeed : view.speed;
}

export function runDetent(actions: TabletopActions, detent: Detent): void {
  switch (detent.kind) {
    case "pause":
      actions.pause();
      return;
    case "speed":
      actions.setSpeed(detent.speed);
      return;
    case "eons":
      actions.setEonsSpeed(detent.speed);
      return;
    case "enterEons":
      actions.enterEons();
      return;
  }
}

export function speedLabelOf(view: Pick<TabletopViewState, "origin" | "eons" | "speed" | "eonsSpeed">): string {
  if (view.eons) return eonsDetentLabel(view.eonsSpeed);
  if (view.origin) return ORIGIN_SPEEDS.find((entry) => entry.speed === view.speed)?.name ?? `${view.speed} ticks/s`;
  return speedName(view.speed);
}

function modeOf(origin: boolean, eons: boolean): PanelMode {
  if (origin) return "origin";
  return eons ? "eons" : "earth";
}

function dnaFor(selectedId: number): DnaEntry[] | null {
  const detail = useCivStore.getState().detail;
  if (detail && detail.id === selectedId) {
    const fromDetail = normalizeDnaEntries(detail.dna);
    if (fromDetail) return fromDetail;
  }
  const story = useStoryStore.getState();
  const family = story.family && story.family.citizen === selectedId ? story.family.view : null;
  const root = family?.people.find((person) => person.id === selectedId);
  const table = family?.loci.length ? family.loci : story.loci;
  return root && table ? dnaEntriesFromPairs(table, root.dna) : null;
}

function inspectorInput(eons: boolean): InspectorInput {
  const state = useCivStore.getState();
  const origin = state.origin.active;
  const selectedId = state.selectedId;
  const cosmos = useCosmosStore.getState().view;
  const hero = eons && cosmos && cosmos.heroes.length > 0 ? (cosmos.heroes[cosmos.heroes.length - 1] ?? null) : null;
  if (origin || selectedId === null) {
    return { origin, citizen: null, dna: null, why: null, organism: state.origin.detail, organismPending: state.origin.selection !== null, hero };
  }
  const detail = state.detail && state.detail.id === selectedId ? state.detail : null;
  const summary = state.frame?.citizens.find((citizen) => citizen.id === selectedId) ?? null;
  const base = detail ?? summary;
  const name = detail?.name ?? summary?.name ?? state.citizenNames[selectedId] ?? `Citizen ${selectedId}`;
  const settlementId = detail?.settlement ?? summary?.settlement ?? null;
  const settlement = settlementId === null ? undefined : state.frame?.settlements.find((entry) => entry.id === settlementId);
  const sentence = base
    ? citizenSentence({
        name,
        age: base.age,
        occupation: base.occupation,
        goal: base.goal,
        settlementName: settlement?.name ?? null,
        isLeader: settlement?.leader === selectedId,
        alive: detail?.alive ?? true,
      })
    : null;
  const why = useStoryStore.getState().why;
  return {
    origin: false,
    citizen: { id: selectedId, name, sentence },
    dna: dnaFor(selectedId),
    why: why && why.citizen === selectedId ? whyLine(why.record) : null,
    organism: null,
    organismPending: false,
    hero,
  };
}

function viewState(): TabletopViewState {
  const state = useCivStore.getState();
  const cosmos = useCosmosStore.getState();
  const origin = state.origin.active;
  const eons = !origin && cosmos.view?.phase === "Eons";
  const kardashev = origin ? null : currentKardashev(cosmos, state.frame?.kardashev);
  return {
    origin,
    speed: origin ? state.origin.speed : state.speed,
    playing: state.playing,
    live: state.mode === "live",
    selectedId: state.selectedId,
    following: state.following,
    organism: state.origin.selection ? { x: state.origin.selection.x, y: state.origin.selection.y } : null,
    names: state.citizenNames,
    eons,
    eonsSpeed: cosmos.eonsSpeed,
    eonsReady: !origin && !eons && state.mode === "local" && canEnterEons(kardashev, cosmos.preview),
    scaleView: origin ? "earth" : cosmos.scale.view,
  };
}

function panelInputs(): PanelInputs {
  const state = useCivStore.getState();
  const cosmos = useCosmosStore.getState();
  const view = viewState();
  const mode = modeOf(view.origin, view.eons);
  const frame = state.frame;
  const originFrame = state.origin.frame;
  const kardashev = view.origin ? null : currentKardashev(cosmos, frame?.kardashev);
  const banner: CivEvent | null = view.origin ? null : (state.banners[state.banners.length - 1]?.event ?? null);
  return {
    time: {
      mode,
      scaleView: view.scaleView,
      playing: view.playing,
      speedLabel: speedLabelOf(view),
      season: frame?.season ?? null,
      year: frame ? frame.year : null,
      earth: frame
        ? { population: frame.stats.population, food: frame.stats.food_total, houses: frame.stats.houses, settlements: frame.settlements.length }
        : null,
      kardashev,
      cosmos: view.origin ? null : cosmos.view,
      universes: cosmos.universes.length,
      origin: originFrame
        ? {
            tick: originFrame.tick,
            generation: originFrame.tail.stats.max_generation,
            organisms: originFrame.tail.stats.organisms,
            species: originFrame.tail.stats.species_alive,
            colonies: originFrame.tail.stats.colonies,
          }
        : null,
    },
    ticker: {
      mode,
      banner,
      events: state.events,
      originEvents: state.origin.events,
      kardashevTier: kardashev?.tier ?? null,
    },
    bannerNonce: view.origin ? null : (state.banners[state.banners.length - 1]?.nonce ?? null),
    inspector: inspectorInput(view.eons),
  };
}

export function storeSource(): TabletopSource {
  return {
    terrain: () => useCivStore.getState().terrain,
    frame: () => {
      const state = useCivStore.getState();
      return state.origin.active ? null : state.frame;
    },
    originFrame: () => {
      const state = useCivStore.getState();
      return state.origin.active ? state.origin.frame : null;
    },
    cosmos: () => (useCivStore.getState().origin.active ? null : useCosmosStore.getState().view),
    cosmosDetail: () => {
      const civ = useCivStore.getState();
      if (civ.origin.active) return null;
      const cosmos = useCosmosStore.getState();
      if (!cosmos.view) return null;
      return {
        view: cosmos.view,
        frame: cosmos.frame,
        bodies: cosmos.bodies,
        stars: cosmos.stars,
        preview: cosmos.preview,
        tier: tabletopTierFor(cosmos.scale.view),
        playing: civ.playing,
        eonsSpeed: cosmos.eonsSpeed,
      };
    },
    view: viewState,
    panels: panelInputs,
    onFrame: (cb) => {
      const stopCiv = useCivStore.subscribe((state, previous) => {
        if (state.terrain !== previous.terrain || state.frame !== previous.frame || state.origin.frame !== previous.origin.frame) cb();
      });
      const stopCosmos = useCosmosStore.subscribe((state, previous) => {
        if (state.view !== previous.view || state.frame !== previous.frame || state.scale.view !== previous.scale.view || state.bodies !== previous.bodies || state.stars !== previous.stars) cb();
      });
      return () => {
        stopCiv();
        stopCosmos();
      };
    },
    onPanels: (cb) => {
      const stopCiv = useCivStore.subscribe((state, previous) => {
        if (
          state.frame !== previous.frame ||
          state.events !== previous.events ||
          state.banners !== previous.banners ||
          state.detail !== previous.detail ||
          state.selectedId !== previous.selectedId ||
          state.playing !== previous.playing ||
          state.speed !== previous.speed ||
          state.origin !== previous.origin
        )
          cb();
      });
      const stopCosmos = useCosmosStore.subscribe((state, previous) => {
        if (state.view !== previous.view || state.scale !== previous.scale || state.eonsSpeed !== previous.eonsSpeed || state.universes !== previous.universes) cb();
      });
      const stopStory = useStoryStore.subscribe((state, previous) => {
        if (state.why !== previous.why || state.family !== previous.family || state.loci !== previous.loci) cb();
      });
      return () => {
        stopCiv();
        stopCosmos();
        stopStory();
      };
    },
  };
}

function asSpeed(speed: number): Speed {
  return (SPEEDS as readonly number[]).includes(speed) ? (speed as Speed) : 16;
}

function asEonsSpeed(speed: number): EonsSpeed {
  return (EONS_SPEEDS as readonly number[]).includes(speed) ? (speed as EonsSpeed) : EONS_SPEEDS[2];
}

export function storeActions(): TabletopActions {
  return {
    select: (id) => sim.select(id),
    follow: (id) => {
      sim.select(id);
      useCivStore.getState().setFollowing(true);
    },
    setSpeed: (speed) => {
      if (speed <= 0) {
        sim.pause();
        return;
      }
      if (useCivStore.getState().origin.active) sim.setOriginSpeed(speed);
      else sim.setSpeed(asSpeed(speed));
    },
    pause: () => sim.pause(),
    play: () => sim.play(),
    inspectOrganism: (x, y) => sim.inspectOrganism(x, y),
    clearOrganism: () => sim.clearOrganism(),
    setEonsSpeed: (speed) => {
      cosmosController.setEonsSpeed(asEonsSpeed(speed));
      if (!useCivStore.getState().playing) sim.play();
    },
    enterEons: () => cosmosController.enterEons(),
    stepScale: (delta) => {
      if (useCivStore.getState().origin.active) return;
      cosmosController.stepView(delta);
      cosmosController.refresh();
    },
    cycleScale: () => {
      if (useCivStore.getState().origin.active) return;
      const before = useCosmosStore.getState().scale.view;
      cosmosController.stepView(1);
      if (useCosmosStore.getState().scale.view === before) cosmosController.pickView("earth");
      else cosmosController.refresh();
    },
  };
}

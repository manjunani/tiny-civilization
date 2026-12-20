import type { DirectorPhase } from "./directorStore";
import { dramaTag, type Hotspot, type Located } from "./drama";

export const GLIDE_MS = 1800;
export const HOLD_MS = 6000;
export const RETURN_MS = 1800;
export const IDLE_GAP_MS = 2500;
export const REVISIT_COOLDOWN_MS = 40_000;
export const MIN_TARGET_SCORE = 4;
export const MANUAL_QUIET_MS = 12_000;
export const INTERRUPT_RATIO = 2;
export const AGENT_PREFERENCE = 1.15;
export const SPOTLIGHT_PREFERENCE = 1.1;

const SPOTLIGHT_KINDS = /Death|Exiled|LeaderChosen|SettlementFounded|Schism|Raid|Reincarnated|HeroMoment|Prophe|Feud|Nemesis|Duel|Taboo|FamineDilemma|Wonder|Ruins|Omen|War|Battle|FirstContact|Exodus|Flood|Wildfire|Earthquake|Outbreak|FaithBorn|CraftLost|League|Blame|NetCeremony|NetFolly|Ending|CapsuleFound|KnowingStranger|InstitutionFounded|SkyDecided|Charlatan|Pressure/;
const SPOTLIGHT_TAGS = /^(leader-death|child-death|raid|taboo|wonder|feud|duel|prophecy|ruins|house|omen|war|battle|contact|exodus|flood|fire|quake|sickness|schism|faith|loss|league|blame|ceremony|folly|ending|capsule|passport|institution|poll|pressure)$/;

export interface DirectorMachine {
  phase: DirectorPhase;
  since: number;
  target: Hotspot | null;
  visited: Readonly<Record<string, number>>;
}

export interface DirectorInput {
  now: number;
  hotspots: readonly Hotspot[];
  lastManualMoveAt: number;
  following: boolean;
  home: Located | null;
}

export type DirectorAction =
  | { type: "focus"; x: number; y: number; hotspot: Hotspot }
  | { type: "caption"; hotspot: Hotspot }
  | { type: "clearCaption" }
  | { type: "return"; x: number; y: number };

export interface DirectorStep {
  machine: DirectorMachine;
  actions: DirectorAction[];
}

export function initialMachine(now: number): DirectorMachine {
  return { phase: "idle", since: now - IDLE_GAP_MS, target: null, visited: {} };
}

export function manualActive(input: Pick<DirectorInput, "now" | "lastManualMoveAt" | "following">): boolean {
  return input.following || input.now - input.lastManualMoveAt < MANUAL_QUIET_MS;
}

export function kindPreference(kind: string, agent: boolean, tag: string | null = null): number {
  let factor = 1;
  if (agent) factor *= AGENT_PREFERENCE;
  if (SPOTLIGHT_KINDS.test(kind) || (tag !== null && SPOTLIGHT_TAGS.test(tag))) factor *= SPOTLIGHT_PREFERENCE;
  return factor;
}

function preference(hotspot: Hotspot): number {
  return hotspot.score * kindPreference(hotspot.event.kind, hotspot.agent, dramaTag(hotspot.event));
}

export function freshVisits(visited: Readonly<Record<string, number>>, now: number): Record<string, number> {
  const next: Record<string, number> = {};
  for (const [key, at] of Object.entries(visited)) if (now - at < REVISIT_COOLDOWN_MS) next[key] = at;
  return next;
}

export function selectTarget(hotspots: readonly Hotspot[], visited: Readonly<Record<string, number>>, now: number, exclude: string | null = null): Hotspot | null {
  let best: Hotspot | null = null;
  let bestValue = Number.NEGATIVE_INFINITY;
  for (const hotspot of hotspots) {
    if (hotspot.score < MIN_TARGET_SCORE || hotspot.key === exclude) continue;
    const at = visited[hotspot.key];
    if (at !== undefined && now - at < REVISIT_COOLDOWN_MS) continue;
    const value = preference(hotspot);
    if (value > bestValue) {
      best = hotspot;
      bestValue = value;
    }
  }
  return best;
}

function glideTo(machine: DirectorMachine, hotspot: Hotspot, now: number, actions: DirectorAction[]): DirectorStep {
  actions.push({ type: "focus", x: hotspot.x, y: hotspot.y, hotspot });
  return {
    machine: { phase: "glide", since: now, target: hotspot, visited: { ...freshVisits(machine.visited, now), [hotspot.key]: now } },
    actions,
  };
}

export function stepDirector(machine: DirectorMachine, input: DirectorInput): DirectorStep {
  const { now } = input;
  if (manualActive(input)) {
    if (machine.phase === "manual") return { machine, actions: [] };
    return { machine: { ...machine, phase: "manual", since: now, target: null }, actions: [{ type: "clearCaption" }] };
  }
  const elapsed = now - machine.since;
  switch (machine.phase) {
    case "manual":
      return { machine: { ...machine, phase: "idle", since: now }, actions: [] };
    case "idle": {
      if (elapsed < IDLE_GAP_MS) return { machine, actions: [] };
      const target = selectTarget(input.hotspots, machine.visited, now);
      return target ? glideTo(machine, target, now, []) : { machine, actions: [] };
    }
    case "glide":
      if (elapsed < GLIDE_MS || !machine.target) return { machine, actions: [] };
      return { machine: { ...machine, phase: "hold", since: now }, actions: [{ type: "caption", hotspot: machine.target }] };
    case "hold": {
      const current = machine.target;
      const challenger = selectTarget(input.hotspots, machine.visited, now, current?.key ?? null);
      if (current && challenger && preference(challenger) >= preference(current) * INTERRUPT_RATIO) {
        return glideTo(machine, challenger, now, [{ type: "clearCaption" }]);
      }
      if (elapsed < HOLD_MS) return { machine, actions: [] };
      if (challenger) return glideTo(machine, challenger, now, [{ type: "clearCaption" }]);
      const actions: DirectorAction[] = [{ type: "clearCaption" }];
      if (input.home) actions.push({ type: "return", x: input.home.x, y: input.home.y });
      return { machine: { ...machine, phase: input.home ? "return" : "idle", since: now, target: null }, actions };
    }
    case "return":
      if (elapsed < RETURN_MS) return { machine, actions: [] };
      return { machine: { ...machine, phase: "idle", since: now }, actions: [] };
  }
}

export const SKIP_SPIKE = 7;
export const SKIP_MAX_YEARS = 5;

export interface SkipInput {
  startTick: number;
  tick: number;
  ticksPerYear: number;
  burst: number;
}

export type SkipVerdict = "continue" | "spike" | "cap";

export function skipVerdict(input: SkipInput): SkipVerdict {
  if (input.burst >= SKIP_SPIKE) return "spike";
  if (input.tick - input.startTick >= SKIP_MAX_YEARS * Math.max(1, input.ticksPerYear)) return "cap";
  return "continue";
}

import type { CitizenSummary, CivEvent, Settlement } from "../sim/types";

export type Arc = "orphan" | "prodigy" | "exile" | "last" | "agent" | "leader" | "fading";

export const ARC_LABELS: Record<Arc, string> = {
  orphan: "Orphan",
  prodigy: "Prodigy",
  exile: "Exile",
  last: "Last of a house",
  agent: "Stranger from outside",
  leader: "New leader",
  fading: "Failing health",
};

export const ARC_WEIGHTS: Record<Arc, number> = {
  orphan: 60,
  prodigy: 55,
  exile: 55,
  last: 50,
  agent: 35,
  leader: 30,
  fading: 25,
};

export const YOUNG_AGE = 16;
export const FADING_HEALTH = 30;
export const KEEP_MARGIN = 20;
export const SPOTLIGHT_SIZE = 3;
const RECENT_TICKS = 720 * 3;
const MIX_PENALTY = 15;

export interface Candidate {
  id: number;
  name: string;
  arc: Arc;
  score: number;
  why: string;
}

export interface WorldView {
  citizens: readonly CitizenSummary[];
  events: readonly CivEvent[];
  settlements: readonly Settlement[];
  names: Readonly<Record<number, string>>;
  tick: number;
}

interface Family {
  parents: Map<number, number[]>;
  children: Map<number, number[]>;
}

function familyOf(events: readonly CivEvent[]): Family {
  const parents = new Map<number, number[]>();
  const children = new Map<number, number[]>();
  for (const event of events) {
    if (event.kind !== "Birth") continue;
    const [child, ...rest] = event.citizens;
    if (child === undefined) continue;
    parents.set(child, rest);
    for (const parent of rest) {
      const list = children.get(parent);
      if (list) list.push(child);
      else children.set(parent, [child]);
    }
  }
  return { parents, children };
}

function nameOf(id: number, view: WorldView): string {
  return view.citizens.find((citizen) => citizen.id === id)?.name ?? view.names[id] ?? `Citizen #${id}`;
}

function lastEventNaming(events: readonly CivEvent[], id: number, kinds: ReadonlySet<string>): CivEvent | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index] as CivEvent;
    if (kinds.has(event.kind) && event.citizens.includes(id)) return event;
  }
  return null;
}

const DISCOVERY_KINDS: ReadonlySet<string> = new Set(["Discovery", "Learned"]);
const EXILE_KINDS: ReadonlySet<string> = new Set(["Exiled"]);
const LEADER_KINDS: ReadonlySet<string> = new Set(["LeaderChosen"]);

function trimText(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim().replace(/\.$/, "");
  return flat.length > 110 ? `${flat.slice(0, 109)}…` : flat;
}

function involvement(events: readonly CivEvent[], id: number): number {
  let count = 0;
  for (const event of events) if (event.citizens.includes(id)) count += 1;
  return Math.min(10, count);
}

export function scoreCitizens(view: WorldView): Candidate[] {
  const family = familyOf(view.events);
  const dead = new Set<number>();
  for (const event of view.events) {
    if (event.kind === "Death" && event.citizens[0] !== undefined) dead.add(event.citizens[0]);
  }
  const alive = new Set(view.citizens.map((citizen) => citizen.id));
  const leaders = new Set(view.settlements.map((settlement) => settlement.leader).filter((leader): leader is number => leader !== null));
  const result: Candidate[] = [];
  for (const citizen of view.citizens) {
    const id = citizen.id;
    const name = citizen.name ?? view.names[id] ?? `Citizen #${id}`;
    const young = citizen.age < YOUNG_AGE;
    const parents = family.parents.get(id) ?? [];
    const parentsGone = parents.length > 0 && parents.every((parent) => dead.has(parent) || !alive.has(parent));
    const options: Candidate[] = [];
    const bonus = involvement(view.events, id);

    if (young && parentsGone) {
      const who = parents.map((parent) => nameOf(parent, view)).join(" and ");
      options.push({ id, name, arc: "orphan", score: ARC_WEIGHTS.orphan + (YOUNG_AGE - citizen.age) + bonus, why: `${name}, ${Math.floor(citizen.age)}, has lost ${who}.` });
    }

    const discovery = lastEventNaming(view.events, id, DISCOVERY_KINDS);
    if (young && discovery) {
      options.push({ id, name, arc: "prodigy", score: ARC_WEIGHTS.prodigy + 10 + bonus, why: `At ${Math.floor(citizen.age)}: ${trimText(discovery.text)}.` });
    } else if (young && citizen.occupation === "Scholar") {
      options.push({ id, name, arc: "prodigy", score: ARC_WEIGHTS.prodigy + bonus, why: `${name} is a scholar at only ${Math.floor(citizen.age)}.` });
    }

    const exile = lastEventNaming(view.events, id, EXILE_KINDS);
    if (exile) {
      const recent = view.tick - exile.tick < RECENT_TICKS ? 10 : 0;
      const wandering = citizen.settlement === null ? 5 : 0;
      options.push({ id, name, arc: "exile", score: ARC_WEIGHTS.exile + recent + wandering + bonus, why: `${trimText(exile.text)}.` });
    }

    if (parentsGone && !young) {
      const siblings = new Set<number>();
      for (const parent of parents) for (const child of family.children.get(parent) ?? []) if (child !== id) siblings.add(child);
      const livingSiblings = [...siblings].filter((sibling) => alive.has(sibling));
      const livingChildren = (family.children.get(id) ?? []).filter((child) => alive.has(child));
      if (livingSiblings.length === 0 && livingChildren.length === 0) {
        const lost = siblings.size;
        options.push({
          id,
          name,
          arc: "last",
          score: ARC_WEIGHTS.last + lost * 4 + bonus,
          why: lost > 0 ? `${name} has outlived both parents and ${lost === 1 ? "a sibling" : `${lost} siblings`}, with no children yet.` : `${name} is the last of their parents' line, with no children yet.`,
        });
      }
    }

    if (citizen.agent) {
      options.push({ id, name, arc: "agent", score: ARC_WEIGHTS.agent + bonus, why: `${name} came from outside the world and lives among them.` });
    }

    const leaderEvent = lastEventNaming(view.events, id, LEADER_KINDS);
    if (leaders.has(id) && leaderEvent && view.tick - leaderEvent.tick < RECENT_TICKS) {
      options.push({ id, name, arc: "leader", score: ARC_WEIGHTS.leader + bonus, why: `${trimText(leaderEvent.text)}.` });
    }

    if (citizen.health < FADING_HEALTH) {
      options.push({ id, name, arc: "fading", score: ARC_WEIGHTS.fading + (FADING_HEALTH - citizen.health) / 2 + bonus, why: `${name}'s health is failing, at ${Math.round(citizen.health)}.` });
    }

    let best: Candidate | null = null;
    for (const option of options) if (!best || option.score > best.score) best = option;
    if (best) result.push(best);
  }
  return result.sort((a, b) => b.score - a.score || a.id - b.id);
}

function withMix(pool: readonly Candidate[], taken: readonly Candidate[], count: number): Candidate[] {
  const chosen = taken.slice();
  const remaining = pool.filter((candidate) => !chosen.some((entry) => entry.id === candidate.id));
  while (chosen.length < count && remaining.length > 0) {
    let bestIndex = 0;
    let bestValue = Number.NEGATIVE_INFINITY;
    remaining.forEach((candidate, index) => {
      const repeats = chosen.filter((entry) => entry.arc === candidate.arc).length;
      const value = candidate.score - repeats * MIX_PENALTY;
      if (value > bestValue) {
        bestValue = value;
        bestIndex = index;
      }
    });
    const [picked] = remaining.splice(bestIndex, 1);
    if (picked) chosen.push(picked);
  }
  return chosen;
}

export function pickSpotlight(candidates: readonly Candidate[], previous: readonly number[], count: number = SPOTLIGHT_SIZE): Candidate[] {
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const kept = previous.map((id) => byId.get(id)).filter((candidate): candidate is Candidate => candidate !== undefined).slice(0, count);
  const fresh = candidates.filter((candidate) => !kept.some((entry) => entry.id === candidate.id));
  const ranked = withMix(fresh, [], count);
  const result = kept.slice();
  for (const newcomer of ranked) {
    if (result.length < count) {
      result.push(newcomer);
      continue;
    }
    let weakestIndex = -1;
    let weakestScore = Number.POSITIVE_INFINITY;
    result.forEach((entry, index) => {
      if (entry.score < weakestScore) {
        weakestScore = entry.score;
        weakestIndex = index;
      }
    });
    if (weakestIndex >= 0 && newcomer.score >= weakestScore + KEEP_MARGIN) result[weakestIndex] = newcomer;
  }
  return result;
}

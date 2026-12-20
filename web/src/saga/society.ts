import type { CitizenDetail, CitizenSummary, CivEvent, Council, Institution, Memory, Settlement, Writing } from "../sim/types";
import { parsePassportMemory, parseStrangerText, type StrangerClaim } from "./passport";

export interface Person {
  id: number;
  name: string;
}

export interface CouncilSeat {
  settlement: number;
  place: string;
  members: Person[];
}

export interface AgentSociety {
  partner: Person | null;
  council: CouncilSeat | null;
  teacher: Person | null;
  students: Person[];
  heir: Person | null;
  inheritedFrom: Person[];
  strangers: (Person & { affinity: number })[];
  talks: number;
}

export type NameOf = (id: number) => string;

export function nameLookup(names: Readonly<Record<number, string>>, citizens: readonly CitizenSummary[]): NameOf {
  return (id) => names[id] ?? citizens.find((citizen) => citizen.id === id)?.name ?? `#${id}`;
}

function involves(event: CivEvent, id: number): boolean {
  return event.citizens.includes(id);
}

function latest(events: readonly CivEvent[], match: (event: CivEvent) => boolean): CivEvent | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index] as CivEvent;
    if (match(event)) return event;
  }
  return null;
}

function partnerId(detail: CitizenDetail, events: readonly CivEvent[]): number | null {
  const own = (detail as { partner?: unknown }).partner;
  if (typeof own === "number" && Number.isFinite(own)) return own;
  const pairing = latest(events, (event) => event.kind === "Pairing" && involves(event, detail.id));
  if (!pairing) return null;
  return pairing.citizens.find((entry) => entry !== detail.id) ?? null;
}

export function councilSeat(id: number, councils: readonly Council[], settlements: readonly Settlement[], nameOf: NameOf): CouncilSeat | null {
  const council = councils.find((entry) => entry.members.includes(id));
  if (!council) return null;
  const place = settlements.find((entry) => entry.id === council.settlement)?.name ?? `Settlement #${council.settlement}`;
  return { settlement: council.settlement, place, members: council.members.map((member) => ({ id: member, name: nameOf(member) })) };
}

export function agentSociety(
  detail: CitizenDetail,
  context: { events: readonly CivEvent[]; councils: readonly Council[]; settlements: readonly Settlement[]; agents: ReadonlySet<number>; nameOf: NameOf },
): AgentSociety {
  const { events, nameOf } = context;
  const person = (id: number): Person => ({ id, name: nameOf(id) });
  const partner = partnerId(detail, events);
  const master = typeof detail.master === "number" ? detail.master : null;
  const bequests = events.filter((event) => event.kind === "Bequest");
  const given = latest(bequests, (event) => event.citizens[0] === detail.id);
  const heirId = given?.citizens[1];
  return {
    partner: partner === null ? null : person(partner),
    council: councilSeat(detail.id, context.councils, context.settlements, nameOf),
    teacher: master === null ? null : person(master),
    students: (detail.apprentices ?? []).slice(0, 8).map(person),
    heir: heirId === undefined ? null : person(heirId),
    inheritedFrom: bequests.filter((event) => event.citizens[1] === detail.id && event.citizens[0] !== undefined).map((event) => person(event.citizens[0] as number)),
    strangers: detail.relationships
      .filter((relation) => relation.id !== detail.id && context.agents.has(relation.id))
      .sort((a, b) => b.affinity - a.affinity)
      .slice(0, 6)
      .map((relation) => ({ id: relation.id, name: relation.name, affinity: relation.affinity })),
    talks: events.filter((event) => event.kind === "AgentsTalked" && involves(event, detail.id)).length,
  };
}

export function strangerClaim(id: number, events: readonly CivEvent[]): StrangerClaim | null {
  const event = latest(events, (entry) => entry.kind === "KnowingStranger" && entry.citizens[0] === id);
  return event ? parseStrangerText(event.text) : null;
}

export function passportMemoryLives(memories: readonly Memory[]): number | null {
  for (const memory of memories) {
    if (memory.kind !== "Passport") continue;
    const lives = parsePassportMemory(memory.text);
    if (lives !== null) return lives;
  }
  return null;
}

export function agentTitles(
  id: number,
  context: { events: readonly CivEvent[]; institutions: readonly Institution[]; councils: readonly Council[]; settlements: readonly Settlement[] },
): string[] {
  const titles: string[] = [];
  const verdict = latest(context.events, (event) => (event.kind === "OracleTrusted" || event.kind === "Charlatan") && event.citizens[0] === id);
  if (verdict) titles.push(verdict.kind === "OracleTrusted" ? "trusted oracle" : "charlatan");
  for (const institution of context.institutions) if (institution.founder === id) titles.push(`founder of the ${institution.name.replace(/^the /i, "")}`);
  const council = context.councils.find((entry) => entry.members.includes(id));
  if (council) {
    const place = context.settlements.find((entry) => entry.id === council.settlement)?.name;
    titles.push(place ? `council of ${place}` : "council member");
  }
  return titles;
}

export function writingsBy(id: number, writings: readonly Writing[]): Writing[] {
  return writings.filter((writing) => writing.author === id).sort((a, b) => b.year - a.year || b.id - a.id);
}

export function writingMemories(memories: readonly Memory[]): Memory[] {
  return memories.filter((memory) => memory.kind === "Letter" || memory.kind === "Diary").sort((a, b) => b.tick - a.tick);
}

export function dreamMemories(memories: readonly Memory[]): Memory[] {
  return memories.filter((memory) => memory.kind === "Dream").sort((a, b) => b.tick - a.tick);
}

export interface DoctrineDrift {
  then: string | null;
  now: string | null;
  lines: string[];
}

function quotedLine(text: string): string | null {
  const quoted = /"([^"]+)"|“([^”]+)”/.exec(text);
  const line = quoted ? (quoted[1] ?? quoted[2] ?? "") : "";
  return line.length > 0 ? line : null;
}

export function doctrineDrift(institution: Institution, events: readonly CivEvent[]): DoctrineDrift {
  let then: string | null = null;
  let retold: string | null = null;
  for (const event of events) {
    if (event.citizens[0] !== institution.founder) continue;
    if (event.kind === "InstitutionFounded" && then === null && event.text.includes(institution.name)) then = quotedLine(event.text);
    if (event.kind === "DoctrineRetold" && event.text.includes(institution.name)) retold = quotedLine(event.text) ?? retold;
  }
  const current = institution.doctrine[0] ?? null;
  const now = retold ?? current;
  return {
    then: then !== null && now !== null && then !== now ? then : null,
    now: then !== null && now !== null && then !== now ? now : null,
    lines: institution.doctrine,
  };
}

import { dramaTag, tagWords } from "../director/drama";
import { cultureLines } from "../hud/settlementWords";
import { citizenBonds } from "../lore/normalize";
import { foodTabooLine, houseById, WONDER_LABELS, wondersOf } from "../lore/queries";
import { otherSide, rivalsOf } from "../lore/rivalryLines";
import type { ChronicleEntry, CitizenDetail, CitizenSummary, CivEvent, Ending, EventKind, Frame, Memory, Personality, Relationship, Settlement } from "../sim/types";
import { humanizeTitle, yearOfTick } from "../story/chronicleText";
import { splitWords } from "../ui/format";
import { CRAFT_WORDS, CURRENCY_WORDS, leagueById, religionById } from "../realm/queries";

export type CardRequest =
  | { kind: "citizen"; id: number }
  | { kind: "event"; event: CivEvent }
  | { kind: "settlement"; id: number }
  | { kind: "era"; era: string }
  | { kind: "epitaph"; ending: Ending; place?: string | null };

export type CardKind = CardRequest["kind"];

export interface CardFact {
  label: string;
  value: string;
}

export interface CardContent {
  kind: CardKind;
  overline: string;
  title: string;
  subtitle: string | null;
  quote: string | null;
  facts: CardFact[];
  lines: string[];
  year: number;
}

export interface CardWorld {
  frame: (Pick<Frame, "tick" | "year" | "citizens" | "settlements" | "houses" | "rivalries" | "wonders"> & Partial<Pick<Frame, "religions" | "leagues">>) | null;
  names: Readonly<Record<number, string>>;
  events: readonly CivEvent[];
  populationSamples?: readonly { tick: number; population: number }[];
}

const TRAIT_WORDS: Record<keyof Personality, { high: string; low: string }> = {
  sociability: { high: "sociable", low: "solitary" },
  ambition: { high: "ambitious", low: "content" },
  curiosity: { high: "curious", low: "set in their ways" },
  aggression: { high: "quick to anger", low: "gentle" },
  generosity: { high: "generous", low: "tight-fisted" },
};

const TRAIT_HIGH = 0.55;
const TRAIT_LOW = 0.45;

const MEMORY_WEIGHTS: Record<string, number> = {
  Bereaved: 9,
  Discovered: 9,
  Rivalry: 8,
  Paired: 8,
  ChildBorn: 7,
  Led: 7,
  Exiled: 7,
  Migrated: 6,
  Blessed: 6,
  Gift: 5,
  Taught: 5,
  Learned: 5,
  Starving: 5,
  Settled: 5,
  Arrived: 5,
  Sick: 4,
  Cold: 3,
  Traded: 3,
  Heard: 3,
  Talked: 2,
  Built: 2,
  Born: 2,
  Moved: 1,
  Ate: 0,
  Gathered: 0,
  Worked: 0,
};
const UNKNOWN_MEMORY_WEIGHT = 4;

function unit(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return value > 1 ? value / 100 : value;
}

export function traitWords(personality: Personality | null | undefined): string[] {
  if (!personality) return [];
  const entries = (Object.keys(TRAIT_WORDS) as (keyof Personality)[]).map((name) => ({ name, value: unit(personality[name]) }));
  const high = entries
    .filter((entry) => entry.value >= TRAIT_HIGH)
    .sort((a, b) => b.value - a.value)
    .slice(0, 2)
    .map((entry) => TRAIT_WORDS[entry.name].high);
  const lowest = entries.filter((entry) => entry.value <= TRAIT_LOW).sort((a, b) => a.value - b.value)[0];
  return lowest ? [...high, TRAIT_WORDS[lowest.name].low] : high;
}

export function bestFriend(relationships: readonly Relationship[]): Relationship | null {
  let best: Relationship | null = null;
  for (const entry of relationships) if (entry.affinity > 0 && (!best || entry.affinity > best.affinity)) best = entry;
  return best;
}

export function enemy(relationships: readonly Relationship[]): Relationship | null {
  let worst: Relationship | null = null;
  for (const entry of relationships) if (entry.affinity < 0 && (!worst || entry.affinity < worst.affinity)) worst = entry;
  return worst;
}

export function tellingMemory(memories: readonly Memory[]): Memory | null {
  let best: Memory | null = null;
  let bestWeight = Number.NEGATIVE_INFINITY;
  for (const memory of memories) {
    if (memory.text.trim().length === 0) continue;
    const weight = MEMORY_WEIGHTS[memory.kind] ?? UNKNOWN_MEMORY_WEIGHT;
    if (weight > bestWeight || (weight === bestWeight && best !== null && memory.tick > best.tick)) {
      best = memory;
      bestWeight = weight;
    }
  }
  return best;
}

function quoted(text: string): string {
  const trimmed = text.trim().replace(/^["“]|["”]$/g, "");
  return `“${trimmed}”`;
}

function currentYear(world: CardWorld): number {
  if (!world.frame) return 1;
  return Number.isFinite(world.frame.year) && world.frame.year > 0 ? Math.floor(world.frame.year) : yearOfTick(world.frame.tick);
}

function settlementById(world: CardWorld, id: number | null | undefined): Settlement | null {
  if (id === null || id === undefined) return null;
  return world.frame?.settlements.find((entry) => entry.id === id) ?? null;
}

export function nearestSettlement(settlements: readonly Settlement[], x: number, y: number): Settlement | null {
  let best: Settlement | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const settlement of settlements) {
    const distance = (settlement.x - x) ** 2 + (settlement.y - y) ** 2;
    if (distance < bestDistance) {
      best = settlement;
      bestDistance = distance;
    }
  }
  return best;
}

function nameOf(world: CardWorld, id: number | null | undefined): string | null {
  if (id === null || id === undefined) return null;
  const summary = world.frame?.citizens.find((entry) => entry.id === id);
  return summary?.name ?? world.names[id] ?? null;
}

function latestEventAbout(world: CardWorld, id: number): CivEvent | null {
  for (let index = world.events.length - 1; index >= 0; index -= 1) {
    const event = world.events[index] as CivEvent;
    if (event.citizens.includes(id) && event.kind !== "Season" && event.kind !== "WeatherChange") return event;
  }
  return null;
}

function roleLine(occupation: string, settlement: Settlement | null, leader: boolean): string {
  const role = splitWords(occupation).toLowerCase();
  if (leader && settlement) return `leader of ${settlement.name}`;
  return settlement ? `${role} of ${settlement.name}` : `a wandering ${role}`;
}

export function citizenCard(id: number, detail: CitizenDetail | null, world: CardWorld): CardContent {
  const summary: CitizenSummary | undefined = world.frame?.citizens.find((entry) => entry.id === id);
  const usable = detail && detail.id === id ? detail : null;
  const name = usable?.name ?? summary?.name ?? world.names[id] ?? `Citizen #${id}`;
  const age = Math.max(0, Math.floor(usable?.age ?? summary?.age ?? 0));
  const occupation = usable?.occupation ?? summary?.occupation ?? "Gatherer";
  const settlement = settlementById(world, usable?.settlement ?? summary?.settlement ?? null);
  const leader = settlement?.leader === id;
  const facts: CardFact[] = [];
  const lines: string[] = [];
  let quote: string | null = null;
  const bonds = citizenBonds(usable);
  const house = houseById(world.frame?.houses ?? [], bonds.house ?? summary?.house ?? null);
  const houseName = house?.name ?? bonds.houseName;
  if (houseName) facts.push({ label: house?.head === id ? "Head of" : "House", value: houseName });
  const rival = rivalsOf(world.frame?.rivalries ?? [], id)[0];
  const rivalId = rival ? otherSide(rival, id) : (bonds.rivals[0] ?? null);
  const rivalName = nameOf(world, rivalId);
  if (rivalName) facts.push({ label: "Sworn rival", value: rivalName });
  const masterName = nameOf(world, bonds.master);
  if (masterName) facts.push({ label: "Master", value: masterName });
  if (usable) {
    const traits = traitWords(usable.personality);
    if (traits.length > 0) facts.push({ label: "Nature", value: traits.join(", ") });
    const friend = bestFriend(usable.relationships);
    if (friend) facts.push({ label: "Best friend", value: friend.name });
    const foe = enemy(usable.relationships);
    if (foe && foe.name !== rivalName) facts.push({ label: "Enemy", value: foe.name });
    const memory = tellingMemory(usable.memories);
    if (memory) {
      quote = quoted(memory.text);
      lines.push(`Remembered in year ${yearOfTick(memory.tick)}`);
    }
    if (!usable.alive) lines.push("Now gone from the world");
  } else {
    const event = latestEventAbout(world, id);
    if (event) {
      quote = quoted(event.text);
      lines.push(`Year ${yearOfTick(event.tick)}`);
    }
  }
  return {
    kind: "citizen",
    overline: summary?.agent ? "Outside agent" : "Citizen",
    title: name,
    subtitle: `${age}, ${roleLine(occupation, settlement, leader)}`,
    quote,
    facts,
    lines,
    year: currentYear(world),
  };
}

function hasPlace(event: CivEvent): boolean {
  return Number.isFinite(event.x) && Number.isFinite(event.y) && (event.x !== 0 || event.y !== 0);
}

export const SAGA_OVERLINES: Partial<Record<EventKind, string>> = {
  NetCeremony: "The Net ceremony",
  NetFolly: "A false answer",
  DiaryFound: "A diary found",
  Reading: "Words read aloud",
  InstitutionFounded: "An institution",
  DoctrineRetold: "Doctrine retold",
  SkyDecided: "The sky has decided",
  Ending: "An ending",
  CapsuleFound: "A time capsule",
  CapsuleBuried: "A time capsule",
  KnowingStranger: "A stranger who knows things",
  AgentsTalked: "Strangers talked",
  LetterDelivered: "A letter",
  OracleTrusted: "A trusted oracle",
  Charlatan: "A charlatan",
  CouncilFormed: "A council",
  Bequest: "A bequest",
  Pressure: "Pressure",
};

const CARD_QUOTE_CHARS = 180;
const QUOTE_PATTERN = /"([^"]+)"|“([^”]+)”/;

export function splitQuote(text: string): { body: string; quote: string | null } {
  const match = QUOTE_PATTERN.exec(text);
  if (!match) return { body: text.trim(), quote: null };
  const inner = (match[1] ?? match[2] ?? "").trim();
  if (inner.length === 0) return { body: text.trim(), quote: null };
  const short = inner.length > CARD_QUOTE_CHARS ? `${inner.slice(0, CARD_QUOTE_CHARS - 1).trimEnd()}…` : inner;
  const before = text.slice(0, match.index).replace(/[\s:,]+$/, "").trim();
  const after = text.slice(match.index + match[0].length).replace(/^[\s.,;]+/, "").trim();
  const body = [before, after].filter((part) => part.length > 0).join(". ");
  return { body: body.length > 0 ? body : text.trim(), quote: `“${short}”` };
}

export function eventCard(event: CivEvent, world: CardWorld): CardContent {
  const settlements = world.frame?.settlements ?? [];
  const firstCitizen = event.citizens[0];
  const citizenSettlement = firstCitizen === undefined ? null : settlementById(world, world.frame?.citizens.find((entry) => entry.id === firstCitizen)?.settlement);
  const place = hasPlace(event) ? nearestSettlement(settlements, event.x, event.y) : citizenSettlement;
  const year = yearOfTick(event.tick);
  const facts: CardFact[] = [{ label: "When", value: `Year ${year}` }];
  if (place) facts.push({ label: "Near", value: place.name });
  const people = event.citizens
    .map((id) => nameOf(world, id))
    .filter((name): name is string => name !== null)
    .slice(0, 3);
  if (people.length > 0) facts.push({ label: "Who", value: people.join(", ") });
  const why = tagWords(dramaTag(event));
  const saga = SAGA_OVERLINES[event.kind];
  const title = saga ?? (typeof event.title === "string" && event.title.trim().length > 0 ? event.title.trim() : humanizeTitle(event.kind));
  const split = saga ? splitQuote(event.text) : { body: event.text.trim(), quote: null };
  return {
    kind: "event",
    overline: why && why.toLowerCase() !== title.toLowerCase() ? `${title} · ${why}` : title,
    title: split.body.length > 0 ? split.body : humanizeTitle(event.kind),
    subtitle: null,
    quote: split.quote,
    facts,
    lines: [],
    year,
  };
}

export function epitaphCard(ending: Ending, place: string | null, world: CardWorld): CardContent {
  const facts: CardFact[] = [{ label: "When", value: `Year ${Math.max(1, ending.year)}` }];
  if (place) facts.push({ label: "Where", value: place });
  const people = world.frame?.settlements.reduce((sum, entry) => sum + entry.population, 0) ?? 0;
  if (people > 0) facts.push({ label: "People at the end", value: String(people) });
  const ceremony = ending.ceremony.trim();
  return {
    kind: "epitaph",
    overline: `Epitaph · ${ending.kind}`,
    title: ending.title.trim().length > 0 ? ending.title.trim() : `The ${ending.kind} ending`,
    subtitle: place ? `The world of ${place}` : null,
    quote: ending.epitaph.trim().length > 0 ? `“${ending.epitaph.trim().replace(/^["“]|["”]$/g, "")}”` : null,
    facts,
    lines: ceremony.length > 0 ? [ceremony.length > 360 ? `${ceremony.slice(0, 359).trimEnd()}…` : ceremony] : [],
    year: Math.max(1, ending.year),
  };
}

export function settlementCard(id: number, world: CardWorld): CardContent {
  const settlement = settlementById(world, id);
  if (!settlement) {
    return { kind: "settlement", overline: "Settlement", title: "A settlement now gone", subtitle: null, quote: null, facts: [], lines: [], year: currentYear(world) };
  }
  const leader = nameOf(world, settlement.leader);
  const parent = settlementById(world, settlement.parent);
  const facts: CardFact[] = [{ label: "People", value: String(settlement.population) }];
  if (leader) facts.push({ label: "Led by", value: leader });
  if (parent) facts.push({ label: "Founded from", value: parent.name });
  const way = cultureLines(settlement);
  const mottoLine = way.find((line) => line.startsWith("Lives by") || line.startsWith("Motto:"));
  const taboo = foodTabooLine(settlement.culture);
  if (taboo) facts.push({ label: "Taboo", value: taboo });
  const standing = wondersOf(world.frame?.wonders ?? [], settlement.id).filter((wonder) => wonder.phase === "Complete");
  if (standing.length > 0) facts.push({ label: standing.length === 1 ? "Wonder" : "Wonders", value: standing.map((wonder) => wonder.name || WONDER_LABELS[wonder.kind]).join(", ") });
  const religion = religionById(world.frame?.religions, settlement.religion);
  if (religion) facts.push({ label: "Faith", value: settlement.temple ? `${religion.name}, with a temple` : religion.name });
  if (settlement.currency) facts.push({ label: "Money", value: CURRENCY_WORDS[settlement.currency] });
  const crafts = (settlement.crafts ?? []).filter((craft) => craft.holders.length > 0).map((craft) => CRAFT_WORDS[craft.craft]);
  if (crafts.length > 0) facts.push({ label: "Crafts", value: crafts.join(", ") });
  const league = leagueById(world.frame?.leagues, settlement.league);
  if (league) facts.push({ label: "League", value: league.name });
  if (settlement.quarantine) facts.push({ label: "Health", value: "Under quarantine" });
  return {
    kind: "settlement",
    overline: "Settlement",
    title: settlement.name,
    subtitle: `${settlement.population} ${settlement.population === 1 ? "person" : "people"}`,
    quote: settlement.culture?.motto ? quoted(settlement.culture.motto) : null,
    facts,
    lines: way.filter((line) => line !== mottoLine),
    year: currentYear(world),
  };
}

function sameEra(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function eraCard(era: string, chronicle: readonly ChronicleEntry[], world: CardWorld): CardContent {
  const sorted = chronicle.slice().sort((a, b) => a.tick - b.tick);
  const inEra = sorted.filter((entry) => sameEra(String(entry.era), era));
  const first = inEra[0];
  const last = inEra[inEra.length - 1];
  const after = last ? sorted.find((entry) => entry.tick > last.tick && !sameEra(String(entry.era), era)) : undefined;
  const startTick = first?.tick ?? 0;
  const endTick = after?.tick ?? world.frame?.tick ?? last?.tick ?? 0;
  const startYear = yearOfTick(startTick);
  const endYear = Math.max(startYear, yearOfTick(endTick));
  const facts: CardFact[] = [{ label: "Years", value: startYear === endYear ? `Year ${startYear}` : `Years ${startYear} to ${endYear}` }];
  const samples = (world.populationSamples ?? []).filter((sample) => sample.tick >= startTick && sample.tick <= endTick);
  if (samples.length > 0) facts.push({ label: "Population peak", value: String(Math.max(...samples.map((sample) => sample.population))) });
  const lines = inEra.slice(-6).map((entry) => {
    const body = entry.text.trim().length > 0 ? entry.text.trim() : humanizeTitle(entry.title);
    return `Year ${yearOfTick(entry.tick)}: ${body}`;
  });
  return {
    kind: "era",
    overline: "Era",
    title: `The ${splitWords(era)} era`,
    subtitle: inEra.length === 0 ? "The chronicle has nothing for this era yet" : null,
    quote: null,
    facts,
    lines,
    year: endYear,
  };
}

export function cardContent(request: CardRequest, detail: CitizenDetail | null, chronicle: readonly ChronicleEntry[], world: CardWorld): CardContent {
  switch (request.kind) {
    case "citizen":
      return citizenCard(request.id, detail, world);
    case "event":
      return eventCard(request.event, world);
    case "settlement":
      return settlementCard(request.id, world);
    case "era":
      return eraCard(request.era, chronicle, world);
    case "epitaph":
      return epitaphCard(request.ending, request.place ?? null, world);
  }
}

export function cardFileName(content: CardContent, format: string): string {
  const slug = content.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `tiny-civ-${content.kind}-${slug || "card"}-${format.replace(":", "x")}.png`;
}

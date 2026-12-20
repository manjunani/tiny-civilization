import { FEUD_KINDS, HUNGER_TEXT, isWonderDone, TABOO_FAMINE_KINDS } from "../lab/weirdness";
import { coldListsOf } from "../lore/normalize";
import { ERAS, type CivEvent, type Frame } from "../sim/types";
import { cleanInteger, cleanText, FileRefused, isRecord, requireFormat } from "./files";

export const ACHIEVEMENTS_FORMAT = "tiny-civilization-achievements";
export const ACHIEVEMENTS_VERSION = 1;
export const MAX_ACHIEVEMENT_BYTES = 64 * 1024;
const YEAR = 720;

export interface AchievementDef {
  id: string;
  title: string;
  text: string;
}

export interface Unlock {
  id: string;
  year: number;
  seed: number | null;
  on: string;
}

export interface Tracker {
  startTick: number | null;
  lastTick: number;
  lastDeathTick: number | null;
  deaths: number;
  famineTick: number | null;
  raided: boolean;
  atWar: boolean;
  peopleSeen: boolean;
}

export interface Observation {
  frame: Frame;
  fresh: readonly CivEvent[];
  watched: number | null;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: "first-literacy", title: "First Literacy", text: "A settlement learned to write things down." },
  { id: "ten-years-alive", title: "Nobody Died", text: "You watched ten years pass without a single death." },
  { id: "prophecy", title: "It Was Foretold", text: "A prophecy came true." },
  { id: "agent-exiled", title: "Sent Away", text: "An agent, or the citizen you were watching, was exiled." },
  { id: "daughter-town", title: "Daughter Town", text: "A second settlement was founded." },
  { id: "first-leader", title: "Someone in Charge", text: "A settlement chose a leader." },
  { id: "bronze", title: "Bronze Age", text: "The world reached the Bronze era." },
  { id: "industrial", title: "Smoke and Steam", text: "The world reached the Industrial era." },
  { id: "power", title: "Lights On", text: "The Escape Ladder reached rung 3, Power." },
  { id: "uplink", title: "Uplink", text: "The tiny people reached the Net." },
  { id: "full-house", title: "Full House", text: "Fifty people alive at once." },
  { id: "lean-years", title: "Lean Years", text: "A famine struck and the people were still there two years later." },
  { id: "wonder", title: "A Wonder of the World", text: "A wonder was finished." },
  { id: "festival", title: "Feast Day", text: "A settlement held a festival." },
  { id: "feud", title: "Bad Blood", text: "A feud, a rivalry or a nemesis was born." },
  { id: "peace", title: "Peace in Our Time", text: "A truce followed a raid." },
  { id: "schism", title: "Schism", text: "A settlement split over what it believed." },
  { id: "contact", title: "We Are Not Alone", text: "First contact, or a first signal." },
  { id: "faith", title: "First Faith", text: "A belief, a temple or an omen appeared." },
  { id: "dialect", title: "Lost in Translation", text: "Language drifted apart, or a translator appeared." },
  { id: "taboo", title: "Forbidden Food", text: "A taboo cost someone dearly." },
  { id: "half-century", title: "Fifty Years Watched", text: "You watched one world for fifty years." },
  { id: "silence", title: "Silence", text: "Everyone was gone." },
  { id: "memorial", title: "Lest We Forget", text: "A memorial or monument was raised." },
  { id: "house", title: "A Name That Lasts", text: "A house, a lineage or a guild took its name." },
  { id: "coin", title: "Coin of the Realm", text: "A settlement began to count its trade in money." },
  { id: "war-peace", title: "Swords to Ploughshares", text: "A war ended in a peace festival." },
  { id: "league", title: "One Council", text: "Settlements joined in a confederation." },
  { id: "lost-craft", title: "Lost Arts", text: "The last keeper of a craft died untaught." },
  { id: "disaster", title: "Act of God", text: "A flood, a wildfire or an earthquake struck." },
  { id: "plague", title: "Closed Paths", text: "A settlement closed its paths against a sickness." },
  { id: "herd", title: "Follow the Herd", text: "Herders tamed a herd, or a settlement went nomadic." },
  { id: "far-people", title: "Strangers Beyond", text: "Two peoples from different cradles met." },
  { id: "stranger", title: "Seen It Before", text: "A stranger arrived who remembered other worlds." },
  { id: "letter", title: "Dear Friend", text: "A letter was delivered, or a diary was found or read aloud." },
  { id: "net-ceremony", title: "The People Chose", text: "You watched a Net ceremony choose an answer." },
  { id: "oracle", title: "Oracle or Charlatan", text: "An agent became a trusted oracle, or was called a charlatan." },
  { id: "institution", title: "School of Thought", text: "A school, guildhall, temple or council was founded by strangers." },
  { id: "sky", title: "The Sky Has Decided", text: "The watchers' vote reached the world." },
  { id: "ending", title: "The End", text: "A world reached one of its endings." },
  { id: "capsule", title: "Message in a Jar", text: "A time capsule from another world was dug up." },
];

const KNOWN = new Set(ACHIEVEMENTS.map((entry) => entry.id));

export function achievementById(id: string): AchievementDef | null {
  return ACHIEVEMENTS.find((entry) => entry.id === id) ?? null;
}

export function createTracker(): Tracker {
  return { startTick: null, lastTick: 0, lastDeathTick: null, deaths: 0, famineTick: null, raided: false, atWar: false, peopleSeen: false };
}

function eraAtLeast(era: unknown, wanted: (typeof ERAS)[number]): boolean {
  const index = (ERAS as readonly string[]).indexOf(String(era));
  return index >= 0 && index >= ERAS.indexOf(wanted);
}

function eventUnlocks(event: CivEvent, frame: Frame, watched: number | null, tracker: Tracker, add: (id: string) => void): void {
  const kind = String(event.kind);
  const text = typeof event.text === "string" ? event.text : "";
  if (kind === "Death") tracker.lastDeathTick = Math.max(tracker.lastDeathTick ?? 0, event.tick);
  if (kind === "RungReached" && /literacy/i.test(text)) add("first-literacy");
  if (kind === "ProphecyKept" || (/Prophec/.test(kind) && (/Fulfil|True|Came|Kept/.test(kind) || /came true|fulfil/i.test(text)))) add("prophecy");
  if (kind === "Exiled") {
    const agents = new Set(frame.citizens.filter((citizen) => citizen.agent).map((citizen) => citizen.id));
    if (event.citizens.some((id) => agents.has(id) || id === watched) || /\bagent\b/i.test(text)) add("agent-exiled");
  }
  if (kind === "SettlementFounded" && /founded from/i.test(text)) add("daughter-town");
  if (kind === "LeaderChosen") add("first-leader");
  if (kind === "Escape") add("uplink");
  if (kind === "Famine") tracker.famineTick ??= event.tick;
  if (isWonderDone(kind, text)) add("wonder");
  if (kind === "Festival") add("festival");
  if (FEUD_KINDS.test(kind)) add("feud");
  if (kind === "Raid") tracker.raided = true;
  if (kind === "Truce" && tracker.raided) add("peace");
  if (kind === "Schism") add("schism");
  if (kind === "Contact" || kind === "FirstSignal" || kind === "FirstContact") add("contact");
  if (kind === "CurrencyAdopted" || kind === "MarketOpened") add("coin");
  if (kind === "War") tracker.atWar = true;
  if (kind === "Peace" && tracker.atWar) add("war-peace");
  if (kind === "League") add("league");
  if (kind === "CraftLost") add("lost-craft");
  if (kind === "Flood" || kind === "Wildfire" || kind === "Earthquake") add("disaster");
  if (kind === "Quarantine") add("plague");
  if (kind === "HerdTamed" || kind === "Nomads") add("herd");
  if (kind === "FirstContact") add("far-people");
  if (kind === "KnowingStranger") add("stranger");
  if (kind === "LetterDelivered" || kind === "DiaryFound" || kind === "Reading") add("letter");
  if (kind === "NetCeremony") add("net-ceremony");
  if (kind === "OracleTrusted" || kind === "Charlatan") add("oracle");
  if (kind === "InstitutionFounded" || kind === "CouncilFormed") add("institution");
  if (kind === "SkyDecided") add("sky");
  if (kind === "Ending") add("ending");
  if (kind === "CapsuleFound") add("capsule");
  if (/Faith|Temple|Belief|God|Religion|Omen|Priest|Pilgrim/.test(kind)) add("faith");
  if (/Dialect|Translat|Language|Garble|PlaceRenamed/.test(kind)) add("dialect");
  if (/Taboo/.test(kind) || TABOO_FAMINE_KINDS.test(kind) || (kind === "Death" && /taboo/i.test(text)) || (/Taboo/i.test(text) && HUNGER_TEXT.test(text) && kind === "Famine")) add("taboo");
  if (/Memorial|Monument|Grave|Tomb/.test(kind)) add("memorial");
  if (/House(Founded|Named|Rose)|Lineage|Dynasty|Guild/.test(kind)) add("house");
}

function loreUnlocks(frame: Frame, add: (id: string) => void): void {
  const lore = coldListsOf(frame);
  if (lore.wonders.some((wonder) => wonder.phase === "Complete" || wonder.completed_year !== null)) add("wonder");
  if (lore.prophecies.some((prophecy) => prophecy.status === "Kept")) add("prophecy");
  if (lore.rivalries.length > 0) add("feud");
  if (lore.stones.length > 0) add("memorial");
  if (lore.houses.length > 0 || frame.settlements.some((settlement) => (settlement.guilds?.length ?? 0) > 0)) add("house");
  if (frame.settlements.some((settlement) => (settlement.translators ?? 0) > 0)) add("dialect");
  if ((frame.religions?.length ?? 0) > 0) add("faith");
  if (frame.settlements.some((settlement) => settlement.currency)) add("coin");
  if ((frame.leagues?.length ?? 0) > 0) add("league");
  if (frame.settlements.some((settlement) => settlement.quarantine)) add("plague");
  if (frame.settlements.some((settlement) => settlement.nomadic) || (frame.herds ?? []).some((herd) => herd.tamed_by !== null)) add("herd");
  if (frame.cradle?.contact_year !== null && frame.cradle?.contact_year !== undefined) add("far-people");
  if ((frame.institutions?.length ?? 0) > 0 || (frame.councils?.length ?? 0) > 0) add("institution");
  if ((frame.endings?.length ?? 0) > 0) add("ending");
  if (frame.capsule?.found === true) add("capsule");
  if ((frame.writings ?? []).some((writing) => writing.delivered || writing.read_at.length > 0)) add("letter");
}

export function observe(tracker: Tracker, observation: Observation): string[] {
  const { frame, fresh, watched } = observation;
  const unlocked = new Set<string>();
  const add = (id: string) => unlocked.add(id);
  if (tracker.startTick === null || frame.tick < tracker.lastTick) {
    Object.assign(tracker, createTracker());
    tracker.startTick = frame.tick;
    tracker.deaths = frame.stats.deaths;
  }
  tracker.lastTick = frame.tick;
  for (const event of fresh) eventUnlocks(event, frame, watched, tracker, add);
  loreUnlocks(frame, add);
  if (frame.stats.deaths > tracker.deaths) {
    tracker.deaths = frame.stats.deaths;
    tracker.lastDeathTick = Math.max(tracker.lastDeathTick ?? 0, frame.tick);
  }
  const stats = frame.stats;
  const start = tracker.startTick ?? frame.tick;
  if (stats.technologies.some((tech) => String(tech) === "Writing") || stats.max_rung >= 1) add("first-literacy");
  if (frame.tick - Math.max(start, tracker.lastDeathTick ?? start) >= 10 * YEAR && stats.population > 0) add("ten-years-alive");
  if (frame.settlements.length >= 2) add("daughter-town");
  if (eraAtLeast(stats.era, "Bronze")) add("bronze");
  if (eraAtLeast(stats.era, "Industrial")) add("industrial");
  if (stats.max_rung >= 3) add("power");
  if (stats.escape_tick !== null && stats.escape_tick !== undefined) add("uplink");
  if (stats.population >= 50) add("full-house");
  if (tracker.famineTick !== null && frame.tick - tracker.famineTick >= 2 * YEAR && stats.population > 0) add("lean-years");
  if (frame.tick - start >= 50 * YEAR) add("half-century");
  if (stats.population > 0) tracker.peopleSeen = true;
  else if (tracker.peopleSeen && frame.citizens.length === 0) add("silence");
  return ACHIEVEMENTS.map((entry) => entry.id).filter((id) => unlocked.has(id));
}

export function achievementsFile(unlocks: readonly Unlock[]): Record<string, unknown> {
  return { format: ACHIEVEMENTS_FORMAT, version: ACHIEVEMENTS_VERSION, unlocked: unlocks.filter((entry) => KNOWN.has(entry.id)) };
}

export function parseAchievements(value: unknown): Unlock[] {
  const file = requireFormat(value, ACHIEVEMENTS_FORMAT, ACHIEVEMENTS_VERSION, "badge file");
  if (!Array.isArray(file.unlocked)) throw new FileRefused("That badge file has no badges in it.");
  if (file.unlocked.length > ACHIEVEMENTS.length * 4) throw new FileRefused("That badge file is longer than any real one.");
  const result: Unlock[] = [];
  const seen = new Set<string>();
  for (const raw of file.unlocked) {
    if (!isRecord(raw) || typeof raw.id !== "string" || !KNOWN.has(raw.id) || seen.has(raw.id)) continue;
    seen.add(raw.id);
    result.push({
      id: raw.id,
      year: cleanInteger(raw.year, 1, 1_000_000) ?? 1,
      seed: raw.seed === null || raw.seed === undefined ? null : cleanInteger(raw.seed, 0, 2 ** 32 - 1),
      on: cleanText(raw.on, 32, ""),
    });
  }
  return result;
}

export function mergeUnlocks(existing: readonly Unlock[], incoming: readonly Unlock[]): Unlock[] {
  const byId = new Map(existing.map((entry) => [entry.id, entry]));
  for (const entry of incoming) if (!byId.has(entry.id)) byId.set(entry.id, entry);
  return ACHIEVEMENTS.map((entry) => byId.get(entry.id)).filter((entry): entry is Unlock => entry !== undefined);
}

import type {
  Caravan,
  Climate,
  Craft,
  CraftRecord,
  Currency,
  Defence,
  FaithKind,
  Hazard,
  HazardKind,
  HerdKind,
  League,
  Outbreak,
  Religion,
  Settlement,
  Standing,
  Tie,
} from "../sim/types";

export const CURRENCY_WORDS: Readonly<Record<Currency, string>> = {
  Shells: "cowrie shells",
  Beads: "beads",
  SaltBars: "salt bars",
  CopperRings: "copper rings",
  BronzeRings: "bronze rings",
};

export const CRAFT_WORDS: Readonly<Record<Craft, string>> = {
  Irrigation: "irrigation",
  Terraces: "terrace farming",
  Scribes: "scribes",
  OralEpic: "the oral epic",
  BronzeCasting: "bronze casting",
  Ironworking: "ironworking",
};

export const FAITH_WORDS: Readonly<Record<FaithKind, string>> = {
  River: "a river faith",
  Ancestors: "an ancestor faith",
  Sky: "a sky faith",
  Earth: "an earth faith",
};

export const DEFENCE_WORDS: Readonly<Record<Defence, string>> = {
  Levee: "a levee against the water",
  Firebreak: "a firebreak against the woods",
};

export const HERD_WORDS: Readonly<Record<HerdKind, string>> = {
  Aurochs: "aurochs",
  Goats: "goats",
  Reindeer: "reindeer",
  Horses: "horses",
  Bison: "bison",
  Llamas: "llamas",
};

export const HAZARD_WORDS: Readonly<Record<HazardKind, string>> = {
  Flood: "Flood",
  Wildfire: "Wildfire",
  Earthquake: "Earthquake",
  Drought: "Drought",
  Exodus: "Exodus",
  Climate: "Climate shift",
};

export function capitalize(text: string): string {
  return text.length === 0 ? text : `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

export function religionById(religions: readonly Religion[] | undefined, id: number | null | undefined): Religion | null {
  if (id === null || id === undefined || !religions) return null;
  return religions.find((religion) => religion.id === id) ?? null;
}

export function faithLine(settlement: Settlement, religion: Religion | null): string | null {
  if (religion === null) return null;
  const temple = settlement.temple ? ", at a temple of their own" : "";
  const priests = settlement.priests ?? 0;
  const priestWords = priests > 0 ? `; ${priests === 1 ? "one priest" : `${priests} priests`} keep the rites` : "";
  return `They follow ${religion.name}, ${FAITH_WORDS[religion.kind]} of ${religion.deity}${temple}${priestWords}.`;
}

export function religionOrigin(religion: Religion, religions: readonly Religion[]): string {
  const parent = religion.parent === null ? null : religionById(religions, religion.parent);
  const founder = religion.founder_name ? `${religion.founder_name} of ${religion.origin_name || "an old town"}` : religion.origin_name || "an old town";
  const split = parent ? `, split from ${parent.name}` : "";
  return `Born in Year ${religion.founded_year} with ${founder}${split}.`;
}

export function priceLine(settlement: Settlement): string | null {
  const currency = settlement.currency;
  const prices = settlement.prices;
  if (!currency || !prices) return null;
  return `Ten food costs ${prices.food}, ten wood ${prices.wood}, ten stone ${prices.stone} ${CURRENCY_WORDS[currency]}.`;
}

export function moneyLine(settlement: Settlement): string | null {
  const currency = settlement.currency;
  if (!currency) return null;
  const market = settlement.market ? "; a market stands near the store" : "";
  return `They count their trade in ${CURRENCY_WORDS[currency]}${market}.`;
}

export function wealthLine(spread: number | undefined, richestName: string | null): string | null {
  if (spread === undefined || spread <= 0) return null;
  const share = Math.round(Math.max(0, Math.min(100, spread)));
  const who = richestName ? ` ${richestName} is the richest.` : "";
  const mood = share >= 40 ? " The poor grumble." : share >= 25 ? "" : " Wealth is shared fairly evenly.";
  return `The richest tenth hold ${share}% of the money.${mood}${who}`;
}

export interface CraftLine {
  craft: CraftRecord;
  title: string;
  text: string;
  lost: boolean;
}

export function craftLines(crafts: readonly CraftRecord[] | undefined): CraftLine[] {
  return (crafts ?? []).map((craft) => {
    const lost = craft.holders.length === 0;
    const inventor = craft.inventor_name ? `worked out by ${craft.inventor_name} in Year ${craft.since_year}` : `known since Year ${craft.since_year}`;
    const keepers = lost ? "no one keeps it now" : craft.holders.length === 1 ? "one keeper left" : `${craft.holders.length} keepers`;
    const barred = craft.barred ? `; they turned their back on ${CRAFT_WORDS[craft.barred]}` : "";
    const epics = craft.epics.length > 0 ? `; epics of ${craft.epics.join(", ")} are sung` : "";
    return { craft, title: capitalize(CRAFT_WORDS[craft.craft]), text: `${capitalize(inventor)}, ${keepers}${barred}${epics}.`, lost };
  });
}

export function barredCrafts(crafts: readonly CraftRecord[] | undefined): Craft[] {
  const held = new Set((crafts ?? []).map((craft) => craft.craft));
  const barred: Craft[] = [];
  for (const craft of crafts ?? []) if (craft.barred && !held.has(craft.barred) && !barred.includes(craft.barred)) barred.push(craft.barred);
  return barred;
}

export interface CitizenCraft {
  settlement: Settlement;
  craft: CraftRecord;
  inventor: boolean;
  lastKeeper: boolean;
}

export function craftsOfCitizen(settlements: readonly Settlement[], citizen: number): CitizenCraft[] {
  const result: CitizenCraft[] = [];
  for (const settlement of settlements) {
    for (const craft of settlement.crafts ?? []) {
      const inventor = craft.inventor === citizen;
      const keeper = craft.holders.includes(citizen);
      if (!inventor && !keeper) continue;
      result.push({ settlement, craft, inventor, lastKeeper: keeper && craft.holders.length === 1 });
    }
  }
  return result;
}

export function epicsOf(settlements: readonly Settlement[], settlementId: number | null): string[] {
  const settlement = settlementId === null ? null : settlements.find((entry) => entry.id === settlementId);
  if (!settlement) return [];
  const epics: string[] = [];
  for (const craft of settlement.crafts ?? []) for (const epic of craft.epics) if (!epics.includes(epic)) epics.push(epic);
  return epics;
}

export const STANDING_ORDER: Readonly<Record<Standing, number>> = { War: 0, Tribute: 1, Allied: 2, Neutral: 3 };

export interface TieView {
  tie: Tie;
  other: number;
}

export function tiesOf(ties: readonly Tie[] | undefined, settlement: number): TieView[] {
  return (ties ?? [])
    .filter((tie) => tie.a === settlement || tie.b === settlement)
    .map((tie) => ({ tie, other: tie.a === settlement ? tie.b : tie.a }))
    .sort((a, b) => STANDING_ORDER[a.tie.standing] - STANDING_ORDER[b.tie.standing] || Math.abs(b.tie.relation) - Math.abs(a.tie.relation));
}

export function standingWords(tie: Tie, self: number, otherName: string): string {
  const since = tie.since_year !== null ? ` since Year ${tie.since_year}` : "";
  switch (tie.standing) {
    case "War":
      return `At war with ${otherName}${since}`;
    case "Allied":
      return `Bound to ${otherName} by marriage${since}`;
    case "Tribute":
      if (tie.payer === self) return `Pays tribute to ${otherName}${since}`;
      if (tie.payer !== null) return `Takes tribute from ${otherName}${since}`;
      return `Tribute with ${otherName}${since}`;
    case "Neutral":
      if (tie.relation <= -30) return `Wary of ${otherName}`;
      if (tie.relation >= 30) return `On good terms with ${otherName}`;
      return `At peace with ${otherName}`;
  }
}

export function standingTone(standing: Standing): "bad" | "good" | "watch" | "neutral" {
  if (standing === "War") return "bad";
  if (standing === "Allied") return "good";
  if (standing === "Tribute") return "watch";
  return "neutral";
}

export function leagueById(leagues: readonly League[] | undefined, id: number | null | undefined): League | null {
  if (id === null || id === undefined || !leagues) return null;
  return leagues.find((league) => league.id === id) ?? null;
}

export function worldTies(ties: readonly Tie[] | undefined, limit = 12): Tie[] {
  return (ties ?? [])
    .slice()
    .sort((a, b) => STANDING_ORDER[a.standing] - STANDING_ORDER[b.standing] || Math.abs(b.relation) - Math.abs(a.relation))
    .slice(0, limit);
}

export function activeOutbreak(outbreaks: readonly Outbreak[] | undefined, settlement: number): Outbreak | null {
  return (outbreaks ?? []).find((outbreak) => outbreak.settlement === settlement && outbreak.ended_year === null) ?? null;
}

export function sicknessLine(settlement: Settlement, outbreak: Outbreak | null): string | null {
  const sick = settlement.sick ?? 0;
  if (outbreak === null && sick === 0 && !settlement.quarantine) return null;
  const parts: string[] = [];
  if (outbreak) parts.push(`${capitalize(outbreak.name)} since Year ${outbreak.since_year}: ${outbreak.cases} ${outbreak.cases === 1 ? "case" : "cases"}, ${outbreak.deaths} dead`);
  else if (sick > 0) parts.push(`${sick} ${sick === 1 ? "person is" : "people are"} sick`);
  if (settlement.quarantine) parts.push("the paths are closed: no caravans in or out");
  if (outbreak?.blamed) parts.push(`they blame ${outbreak.blamed}`);
  return `${capitalize(parts.join("; "))}.`;
}

export function activeHazards(hazards: readonly Hazard[] | undefined): Hazard[] {
  return (hazards ?? []).filter((hazard) => hazard.active);
}

export function hazardsNear(hazards: readonly Hazard[] | undefined, settlement: number): Hazard[] {
  return (hazards ?? []).filter((hazard) => hazard.settlement === settlement);
}

export function hazardLine(hazard: Hazard, placeName: string | null): string {
  const where = placeName ? ` at ${placeName}` : "";
  if (hazard.kind === "Drought") {
    const until = hazard.active && hazard.until_year !== null ? `, expected to last until Year ${hazard.until_year}` : "";
    return `${hazard.active ? "Long drought" : "Drought"}${where} since Year ${hazard.year}${until}`;
  }
  return `${HAZARD_WORDS[hazard.kind]}${where} in Year ${hazard.year}`;
}

export interface ClimateNote {
  short: string;
  long: string;
  tone: "bad" | "watch";
}

export function climateNote(climate: Climate | null | undefined, hazards: readonly Hazard[] | undefined, year: number | undefined): ClimateNote | null {
  const droughts = activeHazards(hazards).filter((hazard) => hazard.kind === "Drought");
  const drifts: string[] = [];
  if (climate && climate.desert_crept > 0) drifts.push(`desert crept over ${climate.desert_crept} ${climate.desert_crept === 1 ? "field" : "fields"}`);
  if (climate && climate.sea_rose > 0) drifts.push(`the sea took ${climate.sea_rose} ${climate.sea_rose === 1 ? "stretch" : "stretches"} of shore`);
  if (droughts.length > 0) {
    const longest = droughts.reduce((best, hazard) => Math.max(best, hazard.until_year ?? 0), 0);
    const left = year !== undefined && longest > year ? longest - year : null;
    const short = left !== null ? `Drought · ${left}y` : "Drought";
    const long = `${droughts.length === 1 ? "A long drought" : `${droughts.length} long droughts`} on the land${left !== null ? `, perhaps ${left} more ${left === 1 ? "year" : "years"}` : ""}${drifts.length > 0 ? `; ${drifts.join(", ")}` : ""}.`;
    return { short, long, tone: "bad" };
  }
  if (drifts.length === 0) return null;
  const parts: string[] = [];
  if (climate && climate.sea_rose > 0) parts.push(`Sea +${climate.sea_rose}`);
  if (climate && climate.desert_crept > 0) parts.push(`Desert +${climate.desert_crept}`);
  return { short: parts.join(" · "), long: `The climate is drifting: ${drifts.join(", ")}.`, tone: "watch" };
}

export function journeyWords(caravan: Caravan, fromName: string | null, toName: string | null): string {
  const people = `${caravan.people} ${caravan.people === 1 ? "person" : "people"}`;
  const route = fromName && toName ? ` from ${fromName} to ${toName}` : toName ? ` to ${toName}` : "";
  const sick = caravan.sick ? ", carrying sickness" : "";
  return caravan.kind === "Pilgrims" ? `Pilgrims, ${people}${route}${sick}` : `Caravan, ${people}${route}${sick}`;
}

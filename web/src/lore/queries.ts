import type { CitizenSummary, Culture, House, Prophecy, ProphecyStatus, Rivalry, Settlement, Wonder, WonderKind, WonderPhase } from "../sim/types";

export const HEIRS_SHOWN = 3;

export const WONDER_LABELS: Readonly<Record<WonderKind, string>> = {
  GreatGranary: "Great Granary",
  StoneCircle: "Stone Circle",
  Lighthouse: "Lighthouse",
  Library: "Library",
};

export const WONDER_PURPOSES: Readonly<Record<WonderKind, string>> = {
  GreatGranary: "Its stores keep half again as much food and spoil slower.",
  StoneCircle: "Festivals beneath its stones bind people closer.",
  Lighthouse: "Its light carries trade half again as far.",
  Library: "Children learn more from its records.",
};

export const PHASE_WORDS: Readonly<Record<WonderPhase, string>> = {
  Foundations: "Laying foundations",
  Rising: "Walls rising",
  Crowning: "Being crowned",
  Complete: "Complete",
  Ruin: "In ruins",
};

export function wondersOf(wonders: readonly Wonder[], settlement: number): Wonder[] {
  return wonders
    .filter((wonder) => wonder.settlement === settlement || (wonder.settlement === null && wonder.builder === settlement))
    .sort((a, b) => a.started_year - b.started_year || a.id - b.id);
}

export function wonderStatus(wonder: Wonder): string {
  if (wonder.phase === "Complete") return wonder.completed_year !== null ? `Complete since Year ${wonder.completed_year}` : "Complete";
  if (wonder.phase === "Ruin") return wonder.ruined_year !== null ? `In ruins since Year ${wonder.ruined_year}` : "In ruins";
  return `${PHASE_WORDS[wonder.phase]}, ${Math.round(wonder.progress)}% built`;
}

export interface ProphecyBoard {
  open: Prophecy[];
  kept: Prophecy[];
  broken: Prophecy[];
}

const BY_STATUS: Readonly<Record<ProphecyStatus, keyof ProphecyBoard>> = { Open: "open", Kept: "kept", Broken: "broken" };

export function prophecyBoard(prophecies: readonly Prophecy[], settlement: number | null = null): ProphecyBoard {
  const board: ProphecyBoard = { open: [], kept: [], broken: [] };
  for (const prophecy of prophecies) {
    if (settlement !== null && prophecy.settlement !== settlement) continue;
    board[BY_STATUS[prophecy.status]].push(prophecy);
  }
  board.open.sort((a, b) => a.deadline_year - b.deadline_year || a.id - b.id);
  board.kept.sort((a, b) => b.made_year - a.made_year || b.id - a.id);
  board.broken.sort((a, b) => b.made_year - a.made_year || b.id - a.id);
  return board;
}

export function boardSize(board: ProphecyBoard): number {
  return board.open.length + board.kept.length + board.broken.length;
}

export function houseById(houses: readonly House[], id: number | null | undefined): House | null {
  if (id === null || id === undefined) return null;
  return houses.find((house) => house.id === id) ?? null;
}

export interface HouseView {
  house: House;
  head: CitizenSummary | null;
  members: CitizenSummary[];
  heirs: CitizenSummary[];
  feuds: House[];
}

export function houseView(house: House, citizens: readonly CitizenSummary[], houses: readonly House[]): HouseView {
  const members = citizens.filter((citizen) => citizen.house === house.id).sort((a, b) => b.age - a.age || a.id - b.id);
  const head = members.find((citizen) => citizen.id === house.head) ?? null;
  const heirs = members.filter((citizen) => citizen.id !== house.head && citizen.occupation !== "Child").slice(0, HEIRS_SHOWN);
  const feuds = house.grudges.map((id) => houseById(houses, id)).filter((entry): entry is House => entry !== null && entry.id !== house.id);
  return { house, head, members, heirs, feuds };
}

export function houseRivalries(house: House, citizens: readonly CitizenSummary[], rivalries: readonly Rivalry[]): Rivalry[] {
  const members = new Set(citizens.filter((citizen) => citizen.house === house.id).map((citizen) => citizen.id));
  return rivalries.filter((rivalry) => members.has(rivalry.a) !== members.has(rivalry.b));
}

const TABOO_FOODS: Readonly<Record<string, string>> = { Fish: "fish", Fruit: "fruit", Game: "game" };

export function foodTabooLine(culture: Culture | null | undefined): string | null {
  const taboo = culture?.food_taboo;
  if (!taboo) return null;
  const food = TABOO_FOODS[taboo] ?? taboo.toLowerCase();
  const since = culture?.food_taboo_since_year;
  return since !== null && since !== undefined ? `${food.charAt(0).toUpperCase()}${food.slice(1)} has been taboo here since Year ${since}` : `${food.charAt(0).toUpperCase()}${food.slice(1)} is taboo here`;
}

export function settlementOf(settlements: readonly Settlement[], id: number | null | undefined): Settlement | null {
  if (id === null || id === undefined) return null;
  return settlements.find((settlement) => settlement.id === id) ?? null;
}

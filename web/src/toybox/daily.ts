import type { CardContent } from "../cards/cardData";
import { eventDrama } from "../director/drama";
import { MAX_ESCAPE_RUNG, PICKABLE_CRADLES, ERAS, SCENARIO_KINDS, type CivEvent, type Era, type Frame, type ScenarioKind } from "../sim/types";
import { SCENARIOS } from "../sim/scenarios";
import type { WorldSettings } from "../store";
import { CRADLE_NAMES } from "./cradles";

export type DailyGoal =
  | { type: "era"; era: Era; byYear: number }
  | { type: "population"; count: number; byYear: number }
  | { type: "settlements"; count: number; byYear: number }
  | { type: "rung"; rung: number; byYear: number }
  | { type: "scenario"; scenario: ScenarioKind };

export interface DailyChallenge {
  date: string;
  seed: number;
  settings: WorldSettings;
  title: string;
  goal: DailyGoal;
  goalText: string;
}

export type GoalState = "open" | "met" | "missed";

export interface DailyProgress {
  state: GoalState;
  year: number | null;
}

export function utcDateKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function hashText(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

function pick<T>(items: readonly T[], value: number): T {
  return items[value % items.length] as T;
}

export function goalText(goal: DailyGoal): string {
  switch (goal.type) {
    case "era":
      return `Reach the ${goal.era} era by year ${goal.byYear}.`;
    case "population":
      return `Have ${goal.count} people alive at once by year ${goal.byYear}.`;
    case "settlements":
      return `Found ${goal.count} settlements by year ${goal.byYear}.`;
    case "rung":
      return `Climb to rung ${goal.rung} of the Escape Ladder by year ${goal.byYear}.`;
    case "scenario":
      return SCENARIOS[goal.scenario].win;
  }
}

export function dailyChallenge(date: Date): DailyChallenge {
  const key = utcDateKey(date);
  const seed = hashText(`tiny-civilization:daily:${key}`);
  const roll = hashText(`tiny-civilization:daily-shape:${key}`);
  const cradle = pick(PICKABLE_CRADLES, roll >>> 8);
  const cradleName = CRADLE_NAMES[cradle];
  const earth = (start: WorldSettings["start"]): WorldSettings => ({ mode: "Freedom", scenario: null, citizens: 40, firewall: 0, map: "Earth", start });
  const island: WorldSettings = { mode: "Freedom", scenario: null, citizens: 40, firewall: 0, map: "Island", start: null };
  let settings: WorldSettings;
  let goal: DailyGoal;
  let title: string;
  switch (roll % 5) {
    case 0:
      settings = earth(cradle);
      goal = { type: "era", era: "Bronze", byYear: 25 };
      title = `Bronze on ${cradleName}`;
      break;
    case 1:
      settings = earth(cradle);
      goal = { type: "population", count: 46, byYear: 15 };
      title = `A crowd on ${cradleName}`;
      break;
    case 2:
      settings = island;
      goal = { type: "settlements", count: 3, byYear: 20 };
      title = "Three towns on one island";
      break;
    case 3: {
      const scenario = pick(SCENARIO_KINDS, roll >>> 12);
      settings = { ...island, mode: "Directive", scenario };
      goal = { type: "scenario", scenario };
      title = SCENARIOS[scenario].title;
      break;
    }
    default:
      settings = earth(cradle);
      goal = { type: "rung", rung: 1, byYear: 30 };
      title = `Letters on ${cradleName}`;
  }
  return { date: key, seed, settings, title, goal, goalText: goalText(goal) };
}

function eraIndex(era: unknown): number {
  return (ERAS as readonly string[]).indexOf(String(era));
}

export function goalNow(goal: DailyGoal, frame: Frame): GoalState {
  const year = Math.max(1, Math.floor(frame.year));
  let reached: boolean;
  switch (goal.type) {
    case "era":
      reached = eraIndex(frame.stats.era) >= eraIndex(goal.era);
      break;
    case "population":
      reached = frame.stats.population >= goal.count;
      break;
    case "settlements":
      reached = frame.settlements.length >= goal.count;
      break;
    case "rung":
      reached = frame.stats.max_rung >= goal.rung;
      break;
    case "scenario":
      if (frame.stats.scenario_status === "Won") return "met";
      if (frame.stats.scenario_status === "Lost") return "missed";
      return "open";
  }
  if (reached && year <= goal.byYear) return "met";
  return year > goal.byYear ? "missed" : "open";
}

export function nextProgress(previous: DailyProgress, goal: DailyGoal, frame: Frame): DailyProgress {
  if (previous.state !== "open") return previous;
  const state = goalNow(goal, frame);
  return state === "open" ? previous : { state, year: Math.max(1, Math.floor(frame.year)) };
}

export function mostDramatic(events: readonly CivEvent[]): CivEvent | null {
  let best: CivEvent | null = null;
  let bestDrama = 0;
  for (const event of events) {
    const drama = eventDrama(event);
    if (drama > bestDrama || (drama === bestDrama && best !== null && drama > 0 && event.tick > best.tick)) {
      best = event;
      bestDrama = drama;
    }
  }
  return best;
}

export function progressText(progress: DailyProgress, frame: Frame | null): string {
  if (progress.state === "met") return `Done in year ${progress.year ?? "?"}`;
  if (progress.state === "missed") return `Missed in year ${progress.year ?? "?"}`;
  return frame ? `Still going, year ${Math.max(1, Math.floor(frame.year))}` : "Not started";
}

export function dailyCard(challenge: DailyChallenge, progress: DailyProgress, frame: Frame, events: readonly CivEvent[]): CardContent {
  const moment = mostDramatic(events);
  return {
    kind: "era",
    overline: `Daily challenge · ${challenge.date}`,
    title: challenge.title,
    subtitle: challenge.goalText,
    quote: moment ? moment.text : null,
    facts: [
      { label: "Result", value: progressText(progress, frame) },
      { label: "Population", value: String(frame.stats.population) },
      { label: "Escape Ladder", value: `${frame.stats.max_rung} of ${MAX_ESCAPE_RUNG} rungs` },
      { label: "Era", value: `${String(frame.stats.era)} era` },
    ],
    lines: [`Seed ${challenge.seed}. Same date, same world, for everyone.`],
    year: Math.max(1, Math.floor(frame.year)),
  };
}

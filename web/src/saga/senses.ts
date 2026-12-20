import type { CitizenSummary, Settlement, TerrainView } from "../sim/types";

export const MAX_SENSES = 7;
const WATER_KINDS: ReadonlySet<number> = new Set([0, 9]);
const STORE_RADIUS = 6;
const WATER_RADIUS = 4;
const SICK_RADIUS = 4;
const CROWD_RADIUS = 6;
const SILENCE_RADIUS = 8;
const CROWD_SIZE = 8;
const FULL_STORE = 50;

export interface SenseInput {
  me: { id: number; x: number; y: number; settlement: number | null };
  citizens: readonly CitizenSummary[];
  settlements: readonly Settlement[];
  terrain: Pick<TerrainView, "width" | "height" | "tiles" | "map"> | null;
  weather: string;
  weatherCells?: readonly string[] | null;
  cold?: boolean;
}

function distance(ax: number, ay: number, bx: number, by: number, wrapWidth: number | null): number {
  let dx = Math.abs(ax - bx);
  if (wrapWidth !== null && wrapWidth > 0) dx = Math.min(dx, wrapWidth - dx);
  return Math.max(dx, Math.abs(ay - by));
}

function wrapWidthOf(terrain: SenseInput["terrain"]): number | null {
  return terrain && terrain.map === "Earth" ? terrain.width : null;
}

export function nearWater(terrain: SenseInput["terrain"], x: number, y: number, radius: number = WATER_RADIUS): boolean {
  if (!terrain || terrain.width <= 0 || terrain.height <= 0) return false;
  const wraps = terrain.map === "Earth";
  for (let dy = -radius; dy <= radius; dy += 1) {
    const ty = y + dy;
    if (ty < 0 || ty >= terrain.height) continue;
    for (let dx = -radius; dx <= radius; dx += 1) {
      let tx = x + dx;
      if (tx < 0 || tx >= terrain.width) {
        if (!wraps) continue;
        tx = ((tx % terrain.width) + terrain.width) % terrain.width;
      }
      const kind = terrain.tiles[ty * terrain.width + tx];
      if (kind !== undefined && WATER_KINDS.has(kind)) return true;
    }
  }
  return false;
}

export function localWeather(input: Pick<SenseInput, "weather" | "weatherCells" | "terrain" | "me">): string {
  const cells = input.weatherCells;
  const terrain = input.terrain;
  if (cells && cells.length === 24 && terrain && terrain.width > 0 && terrain.height > 0) {
    const column = Math.min(7, Math.max(0, Math.floor((input.me.x / terrain.width) * 8)));
    const row = Math.min(2, Math.max(0, Math.floor((input.me.y / terrain.height) * 3)));
    return cells[row * 8 + column] ?? input.weather;
  }
  return input.weather;
}

const WEATHER_WORDS: Readonly<Record<string, string>> = {
  Clear: "clear skies",
  Rain: "rain",
  Storm: "a storm",
  Drought: "drought, dust in the air",
  Snow: "snow",
};

function goalName(goal: CitizenSummary["goal"]): string {
  return typeof goal === "string" ? goal : goal.type;
}

export function sensesFor(input: SenseInput): string[] {
  const { me } = input;
  const wrap = wrapWidthOf(input.terrain);
  const near = (radius: number) => input.citizens.filter((other) => other.id !== me.id && distance(other.x, other.y, me.x, me.y, wrap) <= radius);
  const lines: string[] = [];
  const home = me.settlement === null ? undefined : input.settlements.find((entry) => entry.id === me.settlement);
  if (home && distance(home.x, home.y, me.x, me.y, wrap) <= STORE_RADIUS) {
    lines.push(home.food >= FULL_STORE ? "Smell: bread and smoke from the storehouse." : "Smell: an empty storehouse, dust and old straw.");
  }
  if (nearWater(input.terrain, me.x, me.y)) lines.push("Smell: wet earth and water close by.");
  if (near(SICK_RADIUS).some((other) => other.sick === true)) lines.push("Smell: sickness, sweat and bitter herbs.");
  const crowd = near(CROWD_RADIUS);
  if (crowd.length >= CROWD_SIZE) lines.push(`Sound: a crowd, ${crowd.length} voices within a stone's throw.`);
  else if (near(SILENCE_RADIUS).length === 0) lines.push("Sound: silence; nobody within eight paces.");
  if (crowd.some((other) => goalName(other.goal) === "Build")) lines.push("Sound: hammering and the thud of stone.");
  if (crowd.some((other) => other.occupation === "Child")) lines.push("Sound: children laughing.");
  const weather = localWeather(input);
  lines.push(`Weather: ${WEATHER_WORDS[weather] ?? weather.toLowerCase()}${input.cold ? ", and the air bites" : ""}.`);
  return lines.slice(0, MAX_SENSES);
}

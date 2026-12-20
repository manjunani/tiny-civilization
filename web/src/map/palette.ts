import type { BuildingKind, Era, HerdKind, Occupation } from "../sim/types";

export const TILE_PX = 8;

export interface TileStyle {
  base: number;
  shade: number;
  light: number;
}

export const TILE_STYLES: readonly TileStyle[] = [
  { base: 0x1d4f73, shade: 0x173f5e, light: 0x3a7199 },
  { base: 0xe2cb93, shade: 0xcfb57a, light: 0xf0e1b6 },
  { base: 0x8fb45a, shade: 0x7a9f4a, light: 0xa7c674 },
  { base: 0x4f8040, shade: 0x335a29, light: 0x6c9a52 },
  { base: 0xae9266, shade: 0x927851, light: 0xc7ad84 },
  { base: 0x8a8079, shade: 0x6c635c, light: 0xe5dfd8 },
  { base: 0xc9a253, shade: 0xa5803a, light: 0xdcbb72 },
  { base: 0xb7bfa6, shade: 0x9aa38a, light: 0xdfe4d4 },
  { base: 0x2f6b34, shade: 0x1f4f25, light: 0x4a8a44 },
  { base: 0x3a86a8, shade: 0x2f7394, light: 0x6aaecb },
];

export const UNKNOWN_TILE_STYLE: TileStyle = { base: 0x8e8e96, shade: 0x6f6f77, light: 0xb4b4bb };

export const DEEP_OCEAN = 0x0c2236;
export const DEEP_OCEAN_CSS = "#0c2236";
export const RIVER_COLOR = 0x5fa8d3;
export const SNOW_COLOR = 0xf1f4f6;

export const OCCUPATION_COLORS: Record<Occupation, number> = {
  Gatherer: 0xf08a24,
  Farmer: 0xf5d63d,
  Woodcutter: 0xb06a3a,
  Miner: 0x8a94a3,
  Builder: 0xe0533f,
  Scholar: 0xa78bfa,
  Leader: 0xffffff,
  Child: 0xf9a8d4,
  Elder: 0xd4d4d8,
  Translator: 0x2dd4bf,
  Priest: 0xfef3c7,
  Merchant: 0x34d399,
  Bard: 0xf472b6,
  Herder: 0x84cc16,
};

export const FALLBACK_CITIZEN_COLOR = 0xe5e5e5;
export const CITIZEN_OUTLINE = 0x111318;
export const AGENT_RING = 0x2563eb;
export const AGENT_HALO = 0x60a5fa;
export const SELECTION_RING = 0xffffff;
export const PATH_COLOR = 0x93c5fd;
export const TARGET_COLOR = 0x2563eb;
export const BLIGHT_COLOR = 0xef4444;
export const GOLD = 0xf5b83d;
export const MAP_BACKGROUND = DEEP_OCEAN_CSS;

export interface BuildingStyle {
  fill: number;
  roof: number;
  size: number;
}

export const BUILDING_STYLES: Record<BuildingKind, BuildingStyle> = {
  House: { fill: 0xd9b48a, roof: 0xa4482f, size: 5 },
  Storehouse: { fill: 0xb8925e, roof: 0x6b4a2b, size: 7 },
  Generator: { fill: 0x9ca3af, roof: 0xf59e0b, size: 7 },
  Tower: { fill: 0xd6d3d1, roof: 0x2563eb, size: 5 },
  Machine: { fill: 0x334155, roof: 0x60a5fa, size: 7 },
  Wonder: { fill: 0xe7dcc4, roof: 0xc08a2c, size: 9 },
  Temple: { fill: 0xf3ead7, roof: 0x7c5cbf, size: 7 },
  Market: { fill: 0xd6b37a, roof: 0x15803d, size: 7 },
  Institution: { fill: 0xece4d2, roof: 0x2563eb, size: 8 },
};

export interface EraSkin {
  wall: number;
  roof: number;
  round: boolean;
}

export const ERA_SKINS: Record<Era, EraSkin> = {
  Stone: { wall: 0xb08a5a, roof: 0x7a5a36, round: true },
  Agrarian: { wall: 0xd9b48a, roof: 0x9c6b3a, round: false },
  Bronze: { wall: 0xe0c39a, roof: 0xb4532a, round: false },
  Classical: { wall: 0xf1ece2, roof: 0xb4532a, round: false },
  Industrial: { wall: 0xa0523d, roof: 0x4b5563, round: false },
  Information: { wall: 0xdbe7f3, roof: 0x3b82f6, round: false },
};

export const ROAD_COLOR = 0x6b5434;
export const CARAVAN_COLOR = 0xc08a2c;
export const PILGRIM_COLOR = 0xf8fafc;
export const SICK_COLOR = 0x84cc16;
export const FLOOD_COLOR = 0x38bdf8;
export const FIRE_COLOR = 0xf97316;
export const QUAKE_COLOR = 0x78350f;
export const DROUGHT_COLOR = 0xd97706;
export const CRADLE_COLOR = 0xfbbf24;
export const WAR_COLOR = 0xdc2626;
export const ALLY_COLOR = 0x3b82f6;

export const RELATION_HOSTILE = 0xef4444;
export const RELATION_FRIENDLY = 0x22c55e;
export const RELATION_NEUTRAL = 0xa1a1aa;
export const TRADE_COLOR = GOLD;
export const RELAY_COLOR = 0x60a5fa;
export const ERA_FOCUS_MS = 1100;

export const BUILDING_OUTLINE = 0x2b1d14;

export function hexColor(value: number): string {
  return `#${value.toString(16).padStart(6, "0")}`;
}

export function mixColor(a: number, b: number, t: number): number {
  const clamp = Math.min(1, Math.max(0, t));
  const r = Math.round(((a >> 16) & 0xff) * (1 - clamp) + ((b >> 16) & 0xff) * clamp);
  const g = Math.round(((a >> 8) & 0xff) * (1 - clamp) + ((b >> 8) & 0xff) * clamp);
  const bl = Math.round((a & 0xff) * (1 - clamp) + (b & 0xff) * clamp);
  return (r << 16) | (g << 8) | bl;
}

export const HERD_MUTED: Readonly<Record<HerdKind, number>> = {
  Aurochs: 0x6b4f3a,
  Goats: 0x9c9080,
  Reindeer: 0x8a7258,
  Horses: 0x8c6a4a,
  Bison: 0x5a4636,
  Llamas: 0xa89272,
};

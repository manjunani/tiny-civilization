import { TILE_KINDS, type TileKindName } from "../sim/types";

export type SoundCue = "chime" | "drum" | "deepChime";

const EXACT_CUES: Readonly<Record<string, SoundCue>> = {
  Birth: "chime",
  Discovery: "chime",
  Learned: "chime",
  Enlightenment: "chime",
  Festival: "chime",
  Death: "drum",
  RungReached: "drum",
  RungLost: "drum",
  Escape: "drum",
  EraReached: "deepChime",
  TypeReached: "deepChime",
  Singularity: "deepChime",
};

const PATTERN_CUES: readonly { pattern: RegExp; cue: SoundCue }[] = [
  { pattern: /Rung|Escape/, cue: "drum" },
  { pattern: /Era|Type|Singularity/, cue: "deepChime" },
  { pattern: /Death|Died|Lost|Fail|Raid|Famine|Crisis|Shock|War|Plague|Flood|Fire|Quake|Ruin/, cue: "drum" },
  { pattern: /Discover|Learn|Invent|Wonder|Festival|Birth|Born|Founded/, cue: "chime" },
];

export function cueForEvent(kind: string): SoundCue | null {
  const exact = EXACT_CUES[kind];
  if (exact) return exact;
  for (const entry of PATTERN_CUES) if (entry.pattern.test(kind)) return entry.cue;
  return null;
}

export interface AmbienceInput {
  biome: TileKindName | null;
  season: string | null;
  weather: string | null;
  night: boolean;
}

export interface AmbienceParams {
  windGain: number;
  windCutoff: number;
  birdsPerMinute: number;
  wavesGain: number;
  rainGain: number;
}

interface BiomeProfile {
  wind: number;
  cutoff: number;
  birds: number;
  waves: number;
}

const BIOME_PROFILES: Readonly<Record<TileKindName, BiomeProfile>> = {
  Water: { wind: 0.05, cutoff: 500, birds: 1, waves: 0.12 },
  Shallows: { wind: 0.05, cutoff: 600, birds: 4, waves: 0.1 },
  Sand: { wind: 0.09, cutoff: 1400, birds: 2, waves: 0 },
  Grass: { wind: 0.06, cutoff: 900, birds: 14, waves: 0 },
  Farm: { wind: 0.05, cutoff: 800, birds: 12, waves: 0 },
  Forest: { wind: 0.04, cutoff: 600, birds: 22, waves: 0 },
  Jungle: { wind: 0.03, cutoff: 500, birds: 30, waves: 0 },
  Hills: { wind: 0.08, cutoff: 1000, birds: 6, waves: 0 },
  Mountain: { wind: 0.12, cutoff: 1600, birds: 2, waves: 0 },
  Tundra: { wind: 0.11, cutoff: 1800, birds: 1, waves: 0 },
};

const QUIET_PROFILE: BiomeProfile = { wind: 0.05, cutoff: 800, birds: 4, waves: 0.04 };

const SEASON_BIRDS: Readonly<Record<string, number>> = {
  Spring: 1.3,
  Summer: 1,
  Autumn: 0.6,
  Winter: 0.15,
  Wet: 1.2,
  Dry: 0.7,
};

const SEASON_WIND: Readonly<Record<string, number>> = {
  Spring: 1,
  Summer: 0.8,
  Autumn: 1.2,
  Winter: 1.4,
  Wet: 1.1,
  Dry: 1,
};

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function ambienceFor(input: AmbienceInput): AmbienceParams {
  const profile = input.biome ? BIOME_PROFILES[input.biome] : QUIET_PROFILE;
  const season = input.season ?? "Summer";
  const weather = input.weather ?? "Clear";
  let windGain = profile.wind * (SEASON_WIND[season] ?? 1);
  let windCutoff = profile.cutoff;
  let birds = profile.birds * (SEASON_BIRDS[season] ?? 1);
  let rainGain = 0;
  if (weather === "Rain") {
    rainGain = 0.08;
    birds *= 0.4;
  } else if (weather === "Storm") {
    rainGain = 0.14;
    windGain *= 2.2;
    windCutoff *= 1.6;
    birds = 0;
  } else if (weather === "Snow") {
    windGain *= 1.2;
    windCutoff *= 0.6;
    birds *= 0.3;
  } else if (weather === "Drought") {
    windCutoff *= 1.3;
    birds *= 0.6;
  }
  if (input.night) birds *= 0.1;
  return {
    windGain: round(Math.min(0.3, windGain)),
    windCutoff: Math.round(windCutoff),
    birdsPerMinute: round(Math.max(0, birds)),
    wavesGain: round(profile.waves),
    rainGain: round(rainGain),
  };
}

export interface TerrainLike {
  width: number;
  height: number;
  tiles: readonly number[];
  map: string;
}

export interface CameraLike {
  x: number;
  y: number;
  zoom: number;
}

export interface ViewLike {
  width: number;
  height: number;
}

export function biomeAt(terrain: TerrainLike | null, camera: CameraLike, view: ViewLike, tilePx: number): TileKindName | null {
  if (!terrain || !(camera.zoom > 0) || !(tilePx > 0) || terrain.width <= 0 || terrain.height <= 0) return null;
  const worldX = (view.width / 2 - camera.x) / camera.zoom;
  const worldY = (view.height / 2 - camera.y) / camera.zoom;
  if (!Number.isFinite(worldX) || !Number.isFinite(worldY)) return null;
  let tileX = Math.floor(worldX / tilePx);
  const tileY = Math.floor(worldY / tilePx);
  if (tileY < 0 || tileY >= terrain.height) return null;
  if (terrain.map === "Earth") tileX = ((tileX % terrain.width) + terrain.width) % terrain.width;
  else if (tileX < 0 || tileX >= terrain.width) return null;
  const kind = terrain.tiles[tileY * terrain.width + tileX];
  if (kind === undefined) return null;
  return TILE_KINDS[kind] ?? null;
}

export interface CueLimiter {
  allow(now: number): boolean;
}

export function createCueLimiter(perSecond = 3): CueLimiter {
  const stamps: number[] = [];
  return {
    allow(now: number): boolean {
      while (stamps.length > 0 && now - (stamps[0] as number) >= 1000) stamps.shift();
      if (stamps.length >= perSecond) return false;
      stamps.push(now);
      return true;
    },
  };
}

export const FAST_CUE_SPEED = 64;

export function cueAllowedAtSpeed(kind: string, cue: SoundCue, speed: number): boolean {
  if (speed < FAST_CUE_SPEED) return true;
  if (kind === "Birth") return false;
  return cue !== "chime" || /Discover|Era|Wonder/.test(kind);
}

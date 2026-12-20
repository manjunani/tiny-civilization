import type { CommandLogEntry, Config, MapKind } from "../sim/types";
import type { ReelClip } from "./snapshots";

export const REEL_LEAD_TICKS = 48;
export const REEL_TAIL_TICKS = 24;
export const REEL_STEP_TICKS = 6;
export const REEL_MAX_TICKS = 200_000;
export const REEL_CHUNK_TICKS = 2048;

export interface ReelRequest {
  type: "reel";
  runId: number;
  config: Config;
  log: CommandLogEntry[];
  moments: number[];
}

export interface ReelTerrain {
  width: number;
  height: number;
  map: MapKind;
}

export type ReelReply =
  | { type: "progress"; runId: number; fraction: number }
  | { type: "clips"; runId: number; terrain: ReelTerrain; clips: (ReelClip | null)[] }
  | { type: "error"; runId: number; message: string };

export function captureTicks(moments: readonly number[], lead = REEL_LEAD_TICKS, tail = REEL_TAIL_TICKS, step = REEL_STEP_TICKS): number[] {
  const ticks = new Set<number>();
  for (const moment of moments) {
    if (!Number.isFinite(moment) || moment < 0 || moment > REEL_MAX_TICKS) continue;
    const centre = Math.floor(moment);
    ticks.add(centre);
    for (let tick = Math.max(0, centre - lead); tick <= centre + tail; tick += step) if (tick <= REEL_MAX_TICKS) ticks.add(tick);
  }
  return Array.from(ticks).sort((a, b) => a - b);
}

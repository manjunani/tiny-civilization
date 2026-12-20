import { stripColdCarry } from "./coldLists";

type Loose = Record<string, unknown>;

const DELTA_ONLY_KEYS = ["events", "tile_changes", "contact"] as const;
const DELTA_MESSAGE_TYPES: ReadonlySet<string> = new Set(["frame", "delta", "frame_delta"]);

export function isFrameMessageType(type: unknown): boolean {
  return typeof type === "string" && DELTA_MESSAGE_TYPES.has(type);
}

export function fillFrameDelta(previous: Loose | null, incoming: Loose): Loose {
  if (previous === null || typeof incoming.tick !== "number" || typeof previous.tick !== "number" || incoming.tick < previous.tick) return incoming;
  const filled: Loose = { ...stripColdCarry(previous), ...incoming };
  for (const key of DELTA_ONLY_KEYS) {
    if (!(key in incoming)) delete filled[key];
  }
  return filled;
}

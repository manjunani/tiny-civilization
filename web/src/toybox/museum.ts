import { fileStem } from "../broadcast/facts";
import { fetchChronicle, sim } from "../sim/controller";
import { parseReplayFragment } from "../sim/replay";
import type { ChronicleEntry, CommandLogEntry } from "../sim/types";
import { useCivStore } from "../store";
import { utcDateKey } from "./daily";
import { buildExhibit, MAX_EXHIBIT_BYTES, parseExhibit, type Exhibit } from "./exhibit";
import { downloadJson, readJsonFile } from "./files";
import { toyboxRing } from "./runtime";
import { useToyboxStore } from "./toyboxStore";

async function localCommands(): Promise<CommandLogEntry[]> {
  try {
    return parseReplayFragment(new URL(await sim.shareLink()).hash)?.log ?? [];
  } catch {
    return [];
  }
}

export async function exportExhibit(): Promise<void> {
  const civ = useCivStore.getState();
  if (civ.origin.active) throw new Error("Origin worlds cannot be exhibited yet: there is no civilization to remember.");
  if (!civ.frame || !civ.terrain) throw new Error("No world is running yet.");
  const chronicle: ChronicleEntry[] = await fetchChronicle().catch(() => []);
  const local = civ.mode === "local";
  const commands = local ? await localCommands() : [];
  const latest = useCivStore.getState();
  const frame = latest.frame ?? civ.frame;
  const terrain = latest.terrain ?? civ.terrain;
  const tiles = toyboxRing().currentTiles() ?? terrain.tiles;
  const data = buildExhibit({
    source: latest.mode,
    seed: local ? latest.seed : null,
    settings: local ? latest.worldSettings : null,
    map: { width: terrain.width, height: terrain.height, kind: terrain.map, tiles: tiles.length === terrain.width * terrain.height ? tiles : terrain.tiles },
    frame,
    events: latest.events,
    chronicle,
    names: latest.citizenNames,
    commands,
    today: utcDateKey(new Date()),
  });
  downloadJson(`${fileStem(latest.mode, latest.seed, frame)}-exhibit.json`, data);
}

export async function openExhibitFile(file: File): Promise<Exhibit> {
  const exhibit = parseExhibit(await readJsonFile(file, MAX_EXHIBIT_BYTES, "museum exhibit"));
  useToyboxStore.getState().openExhibit(exhibit);
  return exhibit;
}

export function replayExhibit(exhibit: Exhibit): void {
  if (exhibit.seed === null || !exhibit.settings) return;
  useToyboxStore.getState().openExhibit(null);
  useCivStore.getState().setHudPanel(null);
  sim.startReplay({ seed: exhibit.seed, log: exhibit.commands, tick: exhibit.tick, settings: exhibit.settings, simVersion: exhibit.simVersion, savedAs: "This exhibit" });
}

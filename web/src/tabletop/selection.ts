import type { OrganismColumns } from "../origin/types";
import type { CitizenSummary } from "../sim/types";

export const CITIZEN_PICK_TILES = 1.6;
export const ORGANISM_PICK_CELLS = 3;

export function nearestCitizen(
  citizens: readonly Pick<CitizenSummary, "id" | "x" | "y">[],
  tileX: number,
  tileY: number,
  maxTiles: number = CITIZEN_PICK_TILES,
): number | null {
  let best: number | null = null;
  let bestDistance = maxTiles * maxTiles;
  for (const citizen of citizens) {
    const dx = citizen.x + 0.5 - tileX;
    const dy = citizen.y + 0.5 - tileY;
    const distance = dx * dx + dy * dy;
    if (distance <= bestDistance) {
      bestDistance = distance;
      best = citizen.id;
    }
  }
  return best;
}

export function nearestOrganism(
  columns: Pick<OrganismColumns, "x" | "y">,
  count: number,
  latticeX: number,
  latticeY: number,
  maxCells: number = ORGANISM_PICK_CELLS,
): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestDistance = maxCells * maxCells;
  for (let index = 0; index < count; index += 1) {
    const x = columns.x[index] ?? 0;
    const y = columns.y[index] ?? 0;
    const dx = x + 0.5 - latticeX;
    const dy = y + 0.5 - latticeY;
    const distance = dx * dx + dy * dy;
    if (distance <= bestDistance) {
      bestDistance = distance;
      best = { x, y };
    }
  }
  return best;
}

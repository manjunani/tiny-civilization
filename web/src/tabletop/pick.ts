import type { Vec3Like } from "./layout";
import type { PickResult, TabletopDiorama } from "./scene/diorama";
import { nearestCitizen, nearestOrganism } from "./selection";
import type { TabletopActions, TabletopSource } from "./source";

export type PickOutcome = "citizen" | "organism" | "cleared" | "missed";

export function applyPick(diorama: TabletopDiorama, source: TabletopSource, actions: TabletopActions, point: PickResult | null): PickOutcome {
  const view = source.view();
  if (!point) return "missed";
  if (view.origin) {
    const frame = source.originFrame();
    const cell = diorama.pickOrganismCell(point);
    const hit = frame ? nearestOrganism(frame, frame.count, cell.x, cell.y) : null;
    if (hit) {
      actions.inspectOrganism(hit.x, hit.y);
      return "organism";
    }
    if (view.organism) actions.clearOrganism();
    return "cleared";
  }
  const frame = source.frame();
  const citizenId = frame ? nearestCitizen(frame.citizens, point.x, point.y) : null;
  if (citizenId !== null) {
    actions.select(citizenId);
    return "citizen";
  }
  if (view.selectedId !== null) actions.select(null);
  return "cleared";
}

export function pickAlongRay(
  diorama: TabletopDiorama,
  source: TabletopSource,
  actions: TabletopActions,
  origin: Vec3Like,
  direction: Vec3Like,
): PickOutcome {
  return applyPick(diorama, source, actions, diorama.pickPoint(origin, direction));
}

export function pickBelowPoint(diorama: TabletopDiorama, source: TabletopSource, actions: TabletopActions, point: Vec3Like): PickOutcome {
  return applyPick(diorama, source, actions, diorama.pickBelow(point));
}

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export const COACH_GAP_PX = 22;
export const COACH_EDGE_PX = 12;

export function coachPlacement(point: Point | null, coach: Size, view: Size, reservedTop: number, reservedBottom: number): Point {
  const maxLeft = Math.max(COACH_EDGE_PX, view.width - coach.width - COACH_EDGE_PX);
  const minTop = reservedTop;
  const maxTop = Math.max(minTop, view.height - reservedBottom - coach.height);
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    return { x: Math.min(maxLeft, Math.max(COACH_EDGE_PX, view.width / 2 - coach.width / 2)), y: minTop };
  }
  const left = Math.min(maxLeft, Math.max(COACH_EDGE_PX, point.x - coach.width / 2));
  const below = point.y + COACH_GAP_PX;
  const above = point.y - COACH_GAP_PX - coach.height;
  const top = below <= maxTop ? Math.max(minTop, below) : above >= minTop ? above : maxTop;
  return { x: left, y: top };
}

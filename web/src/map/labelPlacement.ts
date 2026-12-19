import type { ScreenRect } from "./geo";

export interface LabelCandidate<K> {
  key: K;
  x: number;
  y: number;
  width: number;
  height: number;
  anchorY: number;
  priority: number;
  slide: boolean;
}

export interface PlacedLabel<K> {
  key: K;
  x: number;
  y: number;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function overlaps(a: Box, b: Box, gap: number): boolean {
  return a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;
}

function boxOf(x: number, y: number, width: number, height: number, anchorY: number): Box {
  const top = y - height * anchorY;
  return { left: x - width / 2, top, right: x + width / 2, bottom: top + height };
}

export function placeLabels<K>(candidates: readonly LabelCandidate<K>[], view: ScreenRect, gap = 3, reserved: readonly ScreenRect[] = []): PlacedLabel<K>[] {
  const ordered = candidates.slice().sort((a, b) => b.priority - a.priority);
  const taken: Box[] = reserved.map((rect) => ({ ...rect }));
  const placed: PlacedLabel<K>[] = [];
  for (const candidate of ordered) {
    if (candidate.x < view.left || candidate.x > view.right || candidate.y < view.top || candidate.y > view.bottom) continue;
    let x = candidate.x;
    let y = candidate.y;
    const halfWidth = candidate.width / 2;
    const above = candidate.height * candidate.anchorY;
    const below = candidate.height - above;
    if (candidate.slide) {
      x = Math.min(view.right - halfWidth - 2, Math.max(view.left + halfWidth + 2, x));
      y = Math.min(view.bottom - below - 2, Math.max(view.top + above + 2, y));
    } else if (x - halfWidth < view.left || x + halfWidth > view.right || y - above < view.top || y + below > view.bottom) {
      continue;
    }
    const box = boxOf(x, y, candidate.width, candidate.height, candidate.anchorY);
    if (taken.some((other) => overlaps(box, other, gap))) continue;
    taken.push(box);
    placed.push({ key: candidate.key, x, y });
  }
  return placed;
}

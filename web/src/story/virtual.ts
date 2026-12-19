export interface RowLayout {
  total: number;
  rowHeight: number;
  expandedIndex: number | null;
  expandedExtra: number;
}

export function rowTop(layout: RowLayout, index: number): number {
  const extra = layout.expandedIndex !== null && index > layout.expandedIndex ? layout.expandedExtra : 0;
  return index * layout.rowHeight + extra;
}

export function rowHeightAt(layout: RowLayout, index: number): number {
  return index === layout.expandedIndex ? layout.rowHeight + layout.expandedExtra : layout.rowHeight;
}

export function contentHeight(layout: RowLayout): number {
  if (layout.total <= 0) return 0;
  const expanded = layout.expandedIndex !== null && layout.expandedIndex < layout.total ? layout.expandedExtra : 0;
  return layout.total * layout.rowHeight + expanded;
}

export function indexAt(layout: RowLayout, y: number): number {
  if (layout.total <= 0) return 0;
  const clamped = Math.max(0, y);
  const expanded = layout.expandedIndex;
  if (expanded !== null) {
    const expandedTop = expanded * layout.rowHeight;
    const expandedBottom = expandedTop + layout.rowHeight + layout.expandedExtra;
    if (clamped >= expandedTop && clamped < expandedBottom) return Math.min(expanded, layout.total - 1);
    if (clamped >= expandedBottom) return Math.min(layout.total - 1, Math.floor((clamped - layout.expandedExtra) / layout.rowHeight));
  }
  return Math.min(layout.total - 1, Math.floor(clamped / layout.rowHeight));
}

export interface VisibleRange {
  start: number;
  end: number;
}

export function visibleRange(layout: RowLayout, scrollTop: number, viewport: number, overscan: number): VisibleRange {
  if (layout.total <= 0) return { start: 0, end: 0 };
  const first = indexAt(layout, scrollTop);
  const last = indexAt(layout, scrollTop + Math.max(0, viewport) - 1);
  return { start: Math.max(0, first - overscan), end: Math.min(layout.total, last + overscan + 1) };
}

export function pageFor(range: VisibleRange, pageSize: number, maxLimit: number): { offset: number; limit: number } {
  const span = Math.max(1, range.end - range.start);
  const limit = Math.min(maxLimit, Math.max(pageSize, span));
  const offset = Math.max(0, range.start - Math.floor((limit - span) / 2));
  return { offset, limit };
}

export function pageCovers(page: { offset: number; records: readonly unknown[]; total: number } | null, range: VisibleRange): boolean {
  if (!page) return false;
  if (range.end <= range.start) return true;
  const pageEnd = page.offset + page.records.length;
  return range.start >= page.offset && (range.end <= pageEnd || pageEnd >= page.total);
}

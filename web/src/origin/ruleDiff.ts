export type DiffOp = "same" | "added" | "removed";

export interface DiffLine {
  op: DiffOp;
  text: string;
}

export function diffRules(ancestor: readonly string[], current: readonly string[]): DiffLine[] {
  const rows = ancestor.length;
  const cols = current.length;
  const table: Uint16Array[] = Array.from({ length: rows + 1 }, () => new Uint16Array(cols + 1));
  for (let i = rows - 1; i >= 0; i -= 1) {
    const row = table[i] as Uint16Array;
    const below = table[i + 1] as Uint16Array;
    for (let j = cols - 1; j >= 0; j -= 1) {
      row[j] = ancestor[i] === current[j] ? (below[j + 1] ?? 0) + 1 : Math.max(below[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (ancestor[i] === current[j]) {
      lines.push({ op: "same", text: current[j] as string });
      i += 1;
      j += 1;
    } else if (((table[i + 1] as Uint16Array)[j] ?? 0) >= ((table[i] as Uint16Array)[j + 1] ?? 0)) {
      lines.push({ op: "removed", text: ancestor[i] as string });
      i += 1;
    } else {
      lines.push({ op: "added", text: current[j] as string });
      j += 1;
    }
  }
  while (i < rows) lines.push({ op: "removed", text: ancestor[i++] as string });
  while (j < cols) lines.push({ op: "added", text: current[j++] as string });
  return lines;
}

export function diffSummary(lines: readonly DiffLine[]): { added: number; removed: number; same: number } {
  let added = 0;
  let removed = 0;
  let same = 0;
  for (const line of lines) {
    if (line.op === "added") added += 1;
    else if (line.op === "removed") removed += 1;
    else same += 1;
  }
  return { added, removed, same };
}

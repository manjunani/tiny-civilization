export interface WasmProgressView {
  percent: number;
  text: string;
}

function megabytes(bytes: number): string {
  return (bytes / 1_000_000).toFixed(1);
}

export function wasmProgressText(loaded: number, total: number, ready: boolean): WasmProgressView {
  const safeTotal = Math.max(1, total, loaded);
  const percent = Math.max(0, Math.min(100, Math.round((loaded / safeTotal) * 100)));
  if (loaded >= safeTotal) return { percent: 100, text: ready ? "World engine ready" : "Starting the world engine…" };
  return { percent, text: `Loading the world engine… ${megabytes(loaded)} of ${megabytes(safeTotal)} MB` };
}

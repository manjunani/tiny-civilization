const CONTROL_CHARS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;

export class FileRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FileRefused";
  }
}

export function cleanText(value: unknown, max: number, fallback = ""): string {
  if (typeof value !== "string") return fallback;
  const flat = value.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim();
  if (flat.length === 0) return fallback;
  return flat.length > max ? `${flat.slice(0, Math.max(0, max - 1)).trimEnd()}…` : flat;
}

export function cleanInteger(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) return null;
  return value;
}

export function cleanNumber(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(min, value));
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseJsonText(text: string, maxBytes: number, what: string): unknown {
  if (text.length > maxBytes) throw new FileRefused(`That ${what} is too large (over ${Math.round(maxBytes / 1024)} KB).`);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new FileRefused(`That file is not a ${what}: it is not valid JSON.`);
  }
}

export async function readJsonFile(file: Blob, maxBytes: number, what: string): Promise<unknown> {
  if (file.size > maxBytes) throw new FileRefused(`That ${what} is too large (${Math.round(file.size / 1024)} KB, the limit is ${Math.round(maxBytes / 1024)} KB).`);
  return parseJsonText(await file.text(), maxBytes, what);
}

export function requireFormat(value: unknown, format: string, maxVersion: number, what: string): Record<string, unknown> {
  if (!isRecord(value) || value.format !== format) throw new FileRefused(`That file is not a ${what}.`);
  const version = value.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) throw new FileRefused(`That ${what} has no version number.`);
  if (version > maxVersion) throw new FileRefused(`That ${what} was made by a newer Tiny Civilization (version ${version}).`);
  return value;
}

export function downloadJson(fileName: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function safeFileStem(text: string): string {
  const stem = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return stem.length > 0 ? stem : "tiny-civilization";
}

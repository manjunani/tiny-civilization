import type { BodyTrait } from "./types";

export const BODY_FIELDS: readonly { key: string; label: string; aliases: readonly string[] }[] = [
  { key: "size", label: "Size", aliases: [] },
  { key: "pigment", label: "Pigment", aliases: [] },
  { key: "chemistry", label: "Chemistry uptake", aliases: ["chemistry_uptake", "chem", "chemo"] },
  { key: "mouth", label: "Mouth", aliases: [] },
  { key: "flagellum", label: "Flagellum", aliases: ["flagella"] },
  { key: "adhesion", label: "Adhesion", aliases: [] },
  { key: "armour", label: "Armour", aliases: ["armor"] },
  { key: "spike", label: "Spike", aliases: ["spikes"] },
  { key: "eye_range", label: "Eye range", aliases: ["eye", "eyes", "eyeRange"] },
  { key: "membrane", label: "Membrane", aliases: [] },
  { key: "signal_colour", label: "Signal colour", aliases: ["signal_color", "signal", "signalColour"] },
];

export const BODY_INDEX = {
  size: 0,
  pigment: 1,
  chemistry: 2,
  mouth: 3,
  flagellum: 4,
  adhesion: 5,
  armour: 6,
  spike: 7,
  eyeRange: 8,
  membrane: 9,
  signalColour: 10,
} as const;

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function labelOf(key: string): string {
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function bodyTraits(raw: unknown): BodyTrait[] {
  if (Array.isArray(raw)) {
    return BODY_FIELDS.flatMap((field, index) => {
      const value = raw[index];
      return typeof value === "number" && Number.isFinite(value) ? [{ key: field.key, label: field.label, value: clampByte(value) }] : [];
    });
  }
  if (typeof raw !== "object" || raw === null) return [];
  const record = raw as Record<string, unknown>;
  const used = new Set<string>();
  const traits: BodyTrait[] = [];
  for (const field of BODY_FIELDS) {
    const key = [field.key, ...field.aliases].find((candidate) => typeof record[candidate] === "number");
    if (key === undefined) continue;
    used.add(key);
    traits.push({ key: field.key, label: field.label, value: clampByte(record[key] as number) });
  }
  for (const [key, value] of Object.entries(record)) {
    if (used.has(key) || typeof value !== "number" || !Number.isFinite(value) || key === "reserved") continue;
    traits.push({ key, label: labelOf(key), value: clampByte(value) });
  }
  return traits;
}

export function hueDegrees(byte: number): number {
  return ((byte & 0xff) / 256) * 360;
}

export function hslToRgb(hue: number, saturation: number, lightness: number): number {
  const h = (((hue % 360) + 360) % 360) / 60;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const second = chroma * (1 - Math.abs((h % 2) - 1));
  const sector = Math.floor(h) % 6;
  const [r1, g1, b1] =
    sector === 0
      ? [chroma, second, 0]
      : sector === 1
        ? [second, chroma, 0]
        : sector === 2
          ? [0, chroma, second]
          : sector === 3
            ? [0, second, chroma]
            : sector === 4
              ? [second, 0, chroma]
              : [chroma, 0, second];
  const offset = lightness - chroma / 2;
  const channel = (value: number) => Math.max(0, Math.min(255, Math.round((value + offset) * 255)));
  return (channel(r1) << 16) | (channel(g1) << 8) | channel(b1);
}

export function hueColor(byte: number, saturation = 0.72, lightness = 0.58): number {
  return hslToRgb(hueDegrees(byte), saturation, lightness);
}

export function cssColor(rgb: number): string {
  return `#${(rgb & 0xffffff).toString(16).padStart(6, "0")}`;
}

export interface SpriteShape {
  radius: number;
  lobes: number;
  wobble: number;
  hue: number;
  rimWidth: number;
  armour: number;
  spikes: number;
  spikeLength: number;
  flagella: number;
  eyes: number;
  mouth: boolean;
  signal: boolean;
}

export function spriteShape(body: Uint8Array): SpriteShape {
  const byte = (index: number) => body[index] ?? 0;
  const size = byte(BODY_INDEX.size);
  return {
    radius: 0.36 + (size / 255) * 0.18,
    lobes: 3 + ((byte(BODY_INDEX.size) ^ byte(BODY_INDEX.mouth) ^ byte(BODY_INDEX.adhesion)) % 4),
    wobble: 0.05 + (byte(BODY_INDEX.adhesion) / 255) * 0.14,
    hue: byte(BODY_INDEX.pigment),
    rimWidth: 0.03 + (byte(BODY_INDEX.membrane) / 255) * 0.07,
    armour: byte(BODY_INDEX.armour) / 255,
    spikes: byte(BODY_INDEX.spike) < 48 ? 0 : 2 + Math.floor(((byte(BODY_INDEX.spike) - 48) / 208) * 6) * 2,
    spikeLength: 0.08 + (byte(BODY_INDEX.spike) / 255) * 0.12,
    flagella: Math.min(3, byte(BODY_INDEX.flagellum) >> 6),
    eyes: byte(BODY_INDEX.eyeRange) < 64 ? 0 : byte(BODY_INDEX.eyeRange) < 176 ? 1 : 2,
    mouth: byte(BODY_INDEX.mouth) >= 96,
    signal: byte(BODY_INDEX.signalColour) >= 128,
  };
}

export function bodySignature(body: Uint8Array): string {
  let text = "";
  for (let index = 0; index < body.length; index += 1) text += (body[index] ?? 0).toString(16).padStart(2, "0");
  return text;
}

export const CREST_GLYPHS = ["▲", "◆", "●", "■", "✦", "⬟", "✚", "◐", "⬢", "♦", "✶", "◼"] as const;

export const CREST_COLORS = [
  0xf59e0b, 0x22c55e, 0x38bdf8, 0xf472b6, 0xa78bfa, 0xef4444, 0x2dd4bf, 0xfacc15, 0xfb923c, 0x84cc16, 0x60a5fa, 0xe879f9,
] as const;

export interface Crest {
  glyph: string;
  color: number;
  css: string;
}

function mix(id: number): number {
  let value = (Math.floor(Math.abs(id)) + 0x9e3779b9) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b) >>> 0;
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35) >>> 0;
  return (value ^ (value >>> 16)) >>> 0;
}

export function houseCrest(id: number): Crest {
  const hash = mix(id);
  const glyph = CREST_GLYPHS[hash % CREST_GLYPHS.length] as string;
  const color = CREST_COLORS[Math.floor(hash / CREST_GLYPHS.length) % CREST_COLORS.length] as number;
  return { glyph, color, css: `#${color.toString(16).padStart(6, "0")}` };
}

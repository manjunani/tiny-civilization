import type { CardContent, CardKind } from "./cardData";

export type CardFormat = "4:5" | "9:16";
export type Measure = (text: string, font: string) => number;

export const CARD_FORMATS: readonly CardFormat[] = ["4:5", "9:16"];
export const CARD_SIZES: Record<CardFormat, { width: number; height: number }> = {
  "4:5": { width: 1080, height: 1350 },
  "9:16": { width: 1080, height: 1920 },
};

export const CARD_COLORS = {
  page: "#f4f4f5",
  surface: "#ffffff",
  border: "#e4e4e7",
  text: "#18181b",
  muted: "#52525b",
  faint: "#67676f",
};

export const CARD_ACCENTS: Record<CardKind, string> = {
  citizen: "#2563eb",
  event: "#c2410c",
  settlement: "#0d9488",
  era: "#7c3aed",
  epitaph: "#b45309",
};

const SANS = '"Geist Variable", "Geist", system-ui, -apple-system, "Segoe UI", sans-serif';
const MONO = '"Geist Mono Variable", "Geist Mono", ui-monospace, "SF Mono", Menlo, monospace';
const ELLIPSIS = "…";

export interface TextRun {
  text: string;
  font: string;
  color: string;
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

export interface CardLayout {
  format: CardFormat;
  width: number;
  height: number;
  background: string;
  panel: Rect & { border: string; radius: number };
  accent: string;
  rects: Rect[];
  texts: TextRun[];
}

export interface CardFooter {
  seed: number | null;
  year: number;
}

interface Metrics {
  inset: number;
  pad: number;
  top: number;
  bottom: number;
  title: number;
  subtitle: number;
  quote: number;
  label: number;
  value: number;
  body: number;
  footer: number;
  titleLines: number;
  quoteLines: number;
}

const METRICS: Record<CardFormat, Metrics> = {
  "4:5": { inset: 40, pad: 72, top: 72, bottom: 72, title: 84, subtitle: 38, quote: 46, label: 24, value: 38, body: 34, footer: 26, titleLines: 3, quoteLines: 5 },
  "9:16": { inset: 40, pad: 80, top: 230, bottom: 300, title: 96, subtitle: 42, quote: 52, label: 26, value: 42, body: 38, footer: 28, titleLines: 4, quoteLines: 7 },
};

export function font(weight: number, size: number, family: "sans" | "mono" = "sans", style = ""): string {
  return `${style ? `${style} ` : ""}${weight} ${size}px ${family === "sans" ? SANS : MONO}`;
}

function clampLine(text: string, typeface: string, maxWidth: number, measure: Measure): string {
  if (measure(text, typeface) <= maxWidth) return text;
  let end = text.length;
  while (end > 0 && measure(`${text.slice(0, end).trimEnd()}${ELLIPSIS}`, typeface) > maxWidth) end -= 1;
  return `${text.slice(0, end).trimEnd()}${ELLIPSIS}`;
}

export function wrapText(text: string, typeface: string, maxWidth: number, measure: Measure, maxLines: number): string[] {
  if (maxLines <= 0) return [];
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter((word) => word.length > 0);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current.length === 0 ? word : `${current} ${word}`;
    if (current.length === 0 || measure(candidate, typeface) <= maxWidth) {
      current = candidate;
      continue;
    }
    lines.push(current);
    current = word;
  }
  if (current.length > 0) lines.push(current);
  const kept = lines.slice(0, maxLines).map((line) => clampLine(line, typeface, maxWidth, measure));
  if (lines.length > maxLines) kept[maxLines - 1] = clampLine(`${lines[maxLines - 1] as string}${ELLIPSIS}`, typeface, maxWidth, measure);
  return kept;
}

export function footerText(footer: CardFooter): string {
  const parts = ["Tiny Civilization"];
  if (footer.seed !== null && Number.isFinite(footer.seed)) parts.push(`seed ${footer.seed}`);
  parts.push(`Year ${Math.max(1, Math.floor(footer.year))}`);
  return parts.join(" · ");
}

export function layoutCard(content: CardContent, format: CardFormat, measure: Measure, footer: CardFooter): CardLayout {
  const size = CARD_SIZES[format];
  const m = METRICS[format];
  const accent = CARD_ACCENTS[content.kind];
  const left = m.inset + m.pad;
  const maxWidth = size.width - 2 * left;
  const texts: TextRun[] = [];
  const rects: Rect[] = [];
  const footerBaseline = size.height - m.bottom;
  const footerRuleY = footerBaseline - m.footer - 28;
  let cursor = m.top + m.inset;

  rects.push({ x: left, y: cursor, width: 96, height: 10, color: accent });
  cursor += 10 + 44;

  const overlineFont = font(600, m.label, "mono");
  texts.push({ text: clampLine(content.overline.toUpperCase(), overlineFont, maxWidth, measure), font: overlineFont, color: accent, x: left, y: cursor + m.label });
  cursor += m.label + 28;

  const titleFont = font(700, m.title);
  const titleHeight = Math.round(m.title * 1.12);
  for (const line of wrapText(content.title, titleFont, maxWidth, measure, m.titleLines)) {
    texts.push({ text: line, font: titleFont, color: CARD_COLORS.text, x: left, y: cursor + m.title });
    cursor += titleHeight;
  }

  if (content.subtitle) {
    cursor += 12;
    const subtitleFont = font(500, m.subtitle);
    for (const line of wrapText(content.subtitle, subtitleFont, maxWidth, measure, 2)) {
      texts.push({ text: line, font: subtitleFont, color: CARD_COLORS.muted, x: left, y: cursor + m.subtitle });
      cursor += Math.round(m.subtitle * 1.3);
    }
  }

  if (content.quote) {
    cursor += 40;
    const quoteFont = font(500, m.quote, "sans", "italic");
    const quoteHeight = Math.round(m.quote * 1.32);
    const quoteLines = wrapText(content.quote, quoteFont, maxWidth - 36, measure, m.quoteLines);
    rects.push({ x: left, y: cursor, width: 6, height: quoteLines.length * quoteHeight, color: accent });
    for (const line of quoteLines) {
      texts.push({ text: line, font: quoteFont, color: CARD_COLORS.text, x: left + 36, y: cursor + m.quote });
      cursor += quoteHeight;
    }
  }

  const labelFont = font(600, m.label, "mono");
  const valueFont = font(600, m.value);
  const valueHeight = Math.round(m.value * 1.25);
  for (const fact of content.facts) {
    const needed = m.label + 12 + valueHeight + 28;
    if (cursor + 36 + needed > footerRuleY) break;
    cursor += 36;
    texts.push({ text: clampLine(fact.label.toUpperCase(), labelFont, maxWidth, measure), font: labelFont, color: CARD_COLORS.faint, x: left, y: cursor + m.label });
    cursor += m.label + 12;
    const room = Math.max(1, Math.min(2, Math.floor((footerRuleY - cursor) / valueHeight)));
    for (const line of wrapText(fact.value, valueFont, maxWidth, measure, room)) {
      texts.push({ text: line, font: valueFont, color: CARD_COLORS.text, x: left, y: cursor + m.value });
      cursor += valueHeight;
    }
  }

  if (content.lines.length > 0) {
    cursor += 40;
    const bodyFont = font(400, m.body);
    const bodyHeight = Math.round(m.body * 1.36);
    const limit = footerRuleY - 24;
    for (const entry of content.lines) {
      const room = Math.floor((limit - cursor) / bodyHeight);
      if (room <= 0) break;
      for (const line of wrapText(entry, bodyFont, maxWidth, measure, room)) {
        texts.push({ text: line, font: bodyFont, color: CARD_COLORS.muted, x: left, y: cursor + m.body });
        cursor += bodyHeight;
      }
      cursor += 10;
    }
  }

  rects.push({ x: left, y: footerRuleY, width: maxWidth, height: 2, color: CARD_COLORS.border });
  const footerFont = font(500, m.footer, "mono");
  texts.push({ text: clampLine(footerText(footer), footerFont, maxWidth, measure), font: footerFont, color: CARD_COLORS.faint, x: left, y: footerBaseline });

  return {
    format,
    width: size.width,
    height: size.height,
    background: CARD_COLORS.page,
    panel: { x: m.inset, y: m.inset, width: size.width - 2 * m.inset, height: size.height - 2 * m.inset, color: CARD_COLORS.surface, border: CARD_COLORS.border, radius: 28 },
    accent,
    rects,
    texts,
  };
}

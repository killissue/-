import { estimatedAdvance, splitGraphemes } from "./text-metrics.ts";

export type WrapResult = {
  lines: string[];
  overflow: boolean;
  leftover: string;
  charCount: number;
};

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function measureTextWidth(text: string, fontSize: number): number {
  const glyphs = splitGraphemes(text);
  return glyphs.reduce((sum, glyph) => sum + estimatedAdvance(glyph) * fontSize, 0);
}

function isBreakOpportunity(glyph: string): boolean {
  return /^\s+$/u.test(glyph) || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(glyph);
}

/** Wrap by estimated advance. CJK may break between glyphs; Latin prefers spaces. */
export function wrapText(text: string, maxWidth: number, fontSize: number, maxLines: number, maxChars: number): WrapResult {
  const source = text.trim();
  const glyphs = splitGraphemes(source);
  const charCount = glyphs.length;
  const lines: string[] = [];
  let current: string[] = [];
  let currentWidth = 0;
  let lastBreak = -1;
  let consumed = 0;

  const flush = (count: number) => {
    const line = current.slice(0, count).join("").trim();
    if (line) lines.push(line);
    current = current.slice(count);
    while (current[0] && /^\s+$/u.test(current[0])) current.shift();
    currentWidth = measureTextWidth(current.join(""), fontSize);
    lastBreak = -1;
  };

  for (const glyph of glyphs) {
    const advance = estimatedAdvance(glyph) * fontSize;
    if (current.length && currentWidth + advance > maxWidth + 1e-6) {
      if (lines.length >= maxLines) break;
      if (lastBreak > 0) flush(lastBreak);
      else flush(current.length);
      if (lines.length >= maxLines) break;
    }
    current.push(glyph);
    currentWidth += advance;
    consumed += 1;
    if (isBreakOpportunity(glyph)) lastBreak = current.length;
  }

  if (current.length && lines.length < maxLines) {
    lines.push(current.join("").trim());
    current = [];
  }

  const leftoverGlyphs = current.length ? current : glyphs.slice(consumed);
  const leftover = leftoverGlyphs.join("").trim();
  const overflowWidth = lines.some(line => measureTextWidth(line, fontSize) > maxWidth + 1);
  const overflow = leftover.length > 0 || charCount > maxChars || overflowWidth || lines.length > maxLines;
  return { lines: lines.slice(0, maxLines), overflow, leftover, charCount };
}

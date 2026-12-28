/** Heuristic advances for layout budgets. Not a font shaper. */
export function splitGraphemes(text: string): string[] {
  const segmenter = typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : undefined;
  return segmenter ? Array.from(segmenter.segment(text), item => item.segment) : Array.from(text);
}

export function estimatedAdvance(glyph: string): number {
  if (/^\s+$/u.test(glyph)) return 0.34;
  if (/^[ilI1.,'\x60:;!|]+$/u.test(glyph)) return 0.30;
  if (/^[mwMW@%&]+$/u.test(glyph)) return 0.87;
  if (/^[A-Z]+$/u.test(glyph)) return 0.66;
  if (/^[\u0020-\u007e]+$/u.test(glyph)) return 0.55;
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}\u3000-\u303f\uff00-\uffef]/u.test(glyph)) return 1;
  return 0.65;
}

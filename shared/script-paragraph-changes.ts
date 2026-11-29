import type { ScriptParagraph, ScriptSpan } from "./script-paragraphs";

export type ParagraphDiffResult = ScriptSpan & {
  change: "+" | "~" | null;
  source: ScriptSpan | null;
};

const normalizeForMatch = (text: string) => text.trim().replace(/\s+/gu, " ");
const minimumSimilarity = 0.42;
const minimumLead = 0.08;

function bigrams(text: string): Set<string> {
  const chars = Array.from(text.replace(/\s+/gu, ""));
  const pairs = new Set<string>();
  for (let index = 1; index < chars.length; index++) pairs.add(chars[index - 1]! + chars[index]!);
  return pairs;
}

function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const pair of a) if (b.has(pair)) shared++;
  return shared / (a.size + b.size - shared);
}

type BestMatch = { index: number; score: number; nextScore: number };

function rememberMatch(matches: Map<number, BestMatch>, index: number, candidate: number, score: number) {
  const best = matches.get(index);
  if (!best || score > best.score) matches.set(index, { index: candidate, score, nextScore: best?.score ?? 0 });
  else best.nextScore = Math.max(best.nextScore, score);
}

function reliable(match: BestMatch | undefined): match is BestMatch {
  return !!match && match.score >= minimumSimilarity && match.score - match.nextScore >= minimumLead;
}

export function diffScriptParagraphs(
  previous: readonly ScriptParagraph[],
  current: readonly ScriptParagraph[],
): ParagraphDiffResult[] {
  const oldText = previous.map(paragraph => normalizeForMatch(paragraph.text));
  const newText = current.map(paragraph => normalizeForMatch(paragraph.text));
  const exact = new Map<string, { total: number; remaining: number }>();
  for (const text of oldText) {
    const bucket = exact.get(text) ?? { total: 0, remaining: 0 };
    bucket.total++;
    bucket.remaining++;
    exact.set(text, bucket);
  }
  const changes = current.map<ParagraphDiffResult>(({ start, end }, index) => {
    const bucket = exact.get(newText[index]!);
    if (!bucket?.remaining) return { start, end, change: "+", source: null };
    bucket.remaining--;
    return { start, end, change: null, source: null };
  });

  // Account for reordered text first, then require both sides to be each other's unique best match.
  const unmatchedOld = oldText.flatMap((text, index) => {
    const bucket = exact.get(text)!;
    return bucket.total === 1 && bucket.remaining ? [{ index, pairs: bigrams(text) }] : [];
  });
  const fromCurrent = new Map<number, BestMatch>();
  const fromPrevious = new Map<number, BestMatch>();
  for (const [index, change] of changes.entries()) {
    if (change.change === null) continue;
    const pairs = bigrams(newText[index]!);
    for (const candidate of unmatchedOld) {
      const score = similarity(pairs, candidate.pairs);
      rememberMatch(fromCurrent, index, candidate.index, score);
      rememberMatch(fromPrevious, candidate.index, index, score);
    }
  }
  for (const [index, match] of fromCurrent) {
    const reverse = fromPrevious.get(match.index);
    if (!reliable(match) || !reliable(reverse) || reverse.index !== index) continue;
    const { start, end } = previous[match.index]!;
    changes[index] = { ...changes[index]!, change: "~", source: { start, end } };
  }
  return changes;
}

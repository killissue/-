const REVIEW_LESSON = /验收|审片|审查|批次验收|batch[_\s-]?review|require_batch_review/i;
const PAPER_MEDIUM = /纸片|剪纸|纸艺|纸雕|窗花|折纸|paper[-\s]?cut|paper[-\s]?craft/i;
const SHADOW_MEDIUM = /皮影|shadow[-\s]?puppet/i;

export function isReviewLesson(rule: string, tags: string[] = []) {
  return REVIEW_LESSON.test([rule, ...tags].join(" "));
}

export function suppressReviewLessons(pack: { require_batch_review?: unknown }) {
  return pack.require_batch_review !== true;
}

export function mediumExclusions(corpus: string): Set<string> {
  const excluded = new Set<string>();
  const shadow = SHADOW_MEDIUM.test(corpus);
  const paper = PAPER_MEDIUM.test(corpus);
  if (shadow && !paper) {
    for (const term of ["纸片", "剪纸", "纸艺", "纸雕", "窗花", "折纸", "paper"]) excluded.add(term);
  }
  if (paper && !shadow) {
    for (const term of ["皮影", "shadow"]) excluded.add(term);
  }
  return excluded;
}

export function hitsExcluded(text: string, excluded: Set<string>) {
  if (!excluded.size) return false;
  const lower = text.toLowerCase();
  for (const term of excluded) if (lower.includes(term.toLowerCase())) return true;
  return false;
}

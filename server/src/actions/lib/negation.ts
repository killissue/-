// Pure negation-context filter with zero external dependencies.
// Protects non-negation compounds (e.g. 无缝/无论/无限/不断) and preserves
// positive clauses after adversative markers (e.g. 不要文字，但保留字幕).

const PROTECTED_WORDS = [
  "无缝", "无论", "无限", "无敌", "无损", "无瑕", "无比", "无与伦比", "无微不至",
  "无疑", "无穷", "无尽", "无边", "无双", "无价", "无所谓", "无妨",
  "不二", "不凡", "不俗", "不朽", "不懈", "不断", "不停", "不仅", "不止", "不只",
  "不失", "不妨", "不愧", "不乏", "不可多得", "不约而同", "不言而喻", "不拘一格",
];

const PROTECTED_RE = new RegExp(PROTECTED_WORDS.join("|"), "g");
const CLAUSE_SPLIT_RE = /([，,。！？!?;；\n]+)/;
const ADVERSATIVE_SPLIT_RE = /(?:但是|不过|然而|而是|反而|但|(?<=\s|^)(?:but|however|except)(?=\s|$))/i;

const ZH_NEGATION_RE =
  /(?:不出现|不需要|不使用|不要|不用|不含|不带|不得|不能|不可|避免|禁止|拒绝|去掉|去除|移除|没有|无须|无需|零|(?<![\u4e00-\u9fff])无)(?:任何的?|一点|一丝)?\s*([^，,。！？!?;；\n]+?)(?=(?:保留|保持|使用|采用|需要|突出|聚焦|展示|呈现|追求|改为|换成|只用|只保留|只要)|$)/g;

const EN_NEGATION_RE =
  /\b(?:no|without|avoid|avoiding|never|zero|non-?)\s+([a-z0-9_-]+(?:\s*(?:,|\/|\bor\b|\band\b|&)\s*[a-z0-9_-]+)*)/gi;

function protect(input: string): { text: string; restore: (s: string) => string } {
  const tokens: string[] = [];
  const text = input.replace(PROTECTED_RE, (match) => {
    const idx = tokens.length;
    tokens.push(match);
    return `__PROTECTED_${idx}__`;
  });
  return {
    text,
    restore: (s: string) => s.replace(/__PROTECTED_(\d+)__/g, (_, idx) => tokens[Number(idx)] ?? ""),
  };
}

function splitSubClauses(clause: string): string[] {
  const parts: string[] = [];
  let rest = clause;
  while (rest.length > 0) {
    const match = ADVERSATIVE_SPLIT_RE.exec(rest);
    if (!match || match.index === undefined) {
      parts.push(rest);
      break;
    }
    if (match.index > 0) parts.push(rest.slice(0, match.index));
    rest = rest.slice(match.index + match[0].length);
  }
  return parts;
}

/**
 * Removes negated Chinese and English phrases while keeping positive requirements,
 * adversative positive tails, and protected non-negation words intact.
 */
export function stripNegated(text: string): string {
  if (!text) return "";
  const { text: safe, restore } = protect(text);
  const rawClauses = safe.split(CLAUSE_SPLIT_RE);
  const kept: string[] = [];
  for (let i = 0; i < rawClauses.length; i += 2) {
    const clause = rawClauses[i] ?? "";
    const sep = rawClauses[i + 1] ?? "";
    if (!clause.trim()) continue;
    const subClauses = splitSubClauses(clause);
    const cleanedSubs: string[] = [];
    for (const sub of subClauses) {
      const cleaned = sub
        .replace(ZH_NEGATION_RE, " ")
        .replace(EN_NEGATION_RE, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (cleaned) cleanedSubs.push(cleaned);
    }
    if (cleanedSubs.length > 0) {
      kept.push(cleanedSubs.join(" ") + (sep ? " " : ""));
    }
  }
  return restore(kept.join(" "))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts the negated phrase bodies removed by stripNegated, useful for
 * demoting explicitly excluded keywords in candidate matching.
 */
export function extractNegatedTerms(text: string): string[] {
  if (!text) return [];
  const { text: safe, restore } = protect(text);
  const rawClauses = safe.split(CLAUSE_SPLIT_RE);
  const negated: string[] = [];
  for (let i = 0; i < rawClauses.length; i += 2) {
    const clause = rawClauses[i] ?? "";
    if (!clause.trim()) continue;
    for (const sub of splitSubClauses(clause)) {
      for (const m of sub.matchAll(ZH_NEGATION_RE)) {
        const body = restore((m[1] ?? "").trim());
        if (body) negated.push(body);
      }
      for (const m of sub.matchAll(EN_NEGATION_RE)) {
        const body = restore((m[1] ?? "").trim());
        if (body) negated.push(body);
      }
    }
  }
  return negated;
}

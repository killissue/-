const stopWords = new Set([
  "的", "了", "是", "和", "与", "或", "在", "把", "对", "将", "及", "等", "也", "都", "要", "用", "个", "一", "一个", "一下", "我", "我们", "你", "请", "帮", "帮我",
  "如何", "怎么", "什么", "经验", "检索", "搜索", "查找", "找", "关于", "有关", "需要", "进行", "使用", "看看",
  "the", "a", "an", "to", "of", "and", "or", "in", "on", "for", "is", "are", "be", "with", "how", "what", "please", "use", "using", "find", "search", "lesson", "lessons",
]);
const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
const singleHan = /^\p{Script=Han}$/u;
const asciiWord = /^[a-z0-9_]+$/;

/** @param {string} value */
export const normalizeKeywordText = value => value.normalize("NFKC").toLowerCase();

/** @param {string} query @returns {string[]} */
export function retrievalTerms(query) {
  const normalized = normalizeKeywordText(query);
  const singleCharacterQuery = singleHan.test(normalized.trim());
  const terms = new Set(/** @type {string[]} */ ([]));
  const add = (/** @type {string} */ term) => {
    if (!stopWords.has(term) && (!singleHan.test(term) || singleCharacterQuery)) terms.add(term);
  };
  // Preserve mixed letter-and-digit identifiers, such as h264, before ICU segmentation.
  for (const chunk of normalized.match(/[a-z0-9_]+|[^a-z0-9_]+/g) ?? []) {
    if (asciiWord.test(chunk)) { add(chunk); continue; }
    let pendingHan = "";
    let pendingEnd = -1;
    const flush = () => {
      if (pendingHan) {
        add(pendingHan);
        // ICU often tags unknown 2-character compounds as single Han characters.
        // Adjacent singles are joined above; split even runs so 竖屏站位 also yields 竖屏 and 站位.
        const chars = Array.from(pendingHan);
        if (chars.length >= 4) {
          for (let i = 0; i + 2 <= chars.length; i += 2) add(chars.slice(i, i + 2).join(""));
        }
      }
      pendingHan = "";
      pendingEnd = -1;
    };
    for (const part of segmenter.segment(chunk)) {
      if (!part.isWordLike || stopWords.has(part.segment)) { flush(); continue; }
      if (singleHan.test(part.segment)) {
        if (part.index !== pendingEnd) flush();
        pendingHan += part.segment;
        pendingEnd = part.index + part.segment.length;
      } else { flush(); add(part.segment); }
    }
    flush();
  }
  return [...terms];
}

/** @param {string} normalized @param {string} term */
export function keywordPosition(normalized, term) {
  if (!term) return -1;
  if (!asciiWord.test(term)) return normalized.indexOf(term);
  for (const match of normalized.matchAll(/[a-z0-9_]+/g)) if (match[0] === term) return match.index ?? -1;
  return -1;
}

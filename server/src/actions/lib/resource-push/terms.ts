import { retrievalTerms } from "../../../../../shared/retrieval-keywords.mjs";

export const stages = [
  /音频|音效|配音|旁白|音乐|audio|sound|tts/,
  /剪辑|渲染|导出|编码|ffmpeg|render/,
  /文案|稿件|改写|script|draft/,
  /视觉|分镜|动画|动效|画面|设计|美术|visual|motion|art|canvas/,
  /审查|审片|验收|质检|review|qc/,
];

// Domain-generic words carry no ranking signal for resource push. retrievalTerms does not know them.
const domainStopWords = new Set(["动画", "动效", "设计", "视觉", "画面", "渲染", "展示", "视频", "制作", "效果", "成片", "工具", "本地", "镜头", "风格", "code", "animation"]);
// Function characters that separate phrases; never bridge across them (的/与/一 ...).
const particleStops = new Set(["的", "了", "是", "和", "与", "或", "在", "把", "对", "将", "及", "等", "也", "都", "要", "用", "个", "一", "我", "你", "请"]);
const hanWord = /^\p{Script=Han}+$/u;
const singleHan = /^\p{Script=Han}$/u;
// Same dictionary segmentation as shared/retrieval-keywords.mjs, kept once per process.
// retrievalTerms drops single Han characters, which loses compounds such as 字符画 / 冰咖啡.
const segmenter = new Intl.Segmenter("zh", { granularity: "word" });

export function terms(text: string) {
  const result = new Set<string>();
  const add = (term: string) => { if (!domainStopWords.has(term)) result.add(term); };
  for (const word of retrievalTerms(text)) {
    // Keep the previous ASCII rule: identifiers need at least two characters.
    if (/^[a-z0-9_]/.test(word) && word.replace(/_/g, "").length < 2) continue;
    add(word);
    // Sub-word bigrams stay inside one segmented word (皮影戏 -> 皮影/影戏).
    if (hanWord.test(word) && word.length >= 3) {
      for (let i = 1; i < word.length; i++) add(word.slice(i - 1, i + 1));
    }
  }
  // Bridge a lone Han character to its neighbour only: 字符+画 -> 符画, 冰+咖啡 -> 冰咖.
  // Adjacent single characters are first joined the way retrievalTerms joins them (钟+琴 -> 钟琴, 时+分 -> 时分).
  // Two multi-character words are never bridged, so 公共小人黄昏正面挥手 does not produce 共小/人黄/昏正/面挥.
  const normalized = text.normalize("NFKC").toLowerCase();
  for (const chunk of normalized.match(/\p{Script=Han}+/gu) ?? []) {
    const groups: string[] = [];
    let pending = "";
    const flush = () => { if (pending) groups.push(pending); pending = ""; };
    for (const part of segmenter.segment(chunk)) {
      if (!part.isWordLike || particleStops.has(part.segment)) { flush(); groups.push(""); continue; }
      if (singleHan.test(part.segment)) { pending += part.segment; continue; }
      flush();
      groups.push(part.segment);
    }
    flush();
    for (let i = 1; i < groups.length; i++) {
      const left = groups[i - 1]!, right = groups[i]!;
      if (!left || !right) continue;
      // Also bridge into a domain stop word (科普+动画 -> 普动): the stop word itself is
      // dropped, and without this boundary piece a title like 科普动画 falls to one hit.
      const touchesDomainStop = domainStopWords.has(left) !== domainStopWords.has(right);
      if (!singleHan.test(left) && !singleHan.test(right) && !touchesDomainStop) continue;
      add(left.slice(-1) + right.slice(0, 1));
    }
  }
  // Keep a short Han phrase intact so titles held together by a particle or a domain word
  // (字的隧道, 视觉调查, 科普动画) still match themselves. Exact phrase only; no cross-word fragments.
  for (const chunk of normalized.match(/\p{Script=Han}+/gu) ?? []) {
    if (chunk.length >= 3 && chunk.length <= 8) add(chunk);
  }
  // Single-character high-signal exception kept from the sliding-window tokenizer.
  if (text.includes("雪")) result.add("雪");
  return result;
}

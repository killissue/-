import { keywordPosition, normalizeKeywordText as normalize, retrievalTerms } from "./retrieval-keywords.mjs";

export type LessonStatus = "candidate" | "verified" | "failed";
export type LessonResource = {
  id: number; status: LessonStatus; rule: string; why: string; check_text: string;
  triggers: string[]; fail_reason: string; source_project: string; updated_at: string;
};
export const LESSON_SEARCH_FIELDS = ["rule", "triggers", "check_text", "why", "fail_reason", "source_project"] as const;
type SearchField = typeof LESSON_SEARCH_FIELDS[number];
const weights: Record<SearchField, number> = { rule: 8, triggers: 6, check_text: 4, why: 3, fail_reason: 3, source_project: 1 };
const labels: Record<SearchField, string> = { rule: "规则", triggers: "触发词", check_text: "检查", why: "原因", fail_reason: "失败原因", source_project: "来源" };
export const lessonQueryTerms = retrievalTerms;

function compact(value: string, maximum: number) {
  const points = Array.from(value);
  return points.length <= maximum ? { text: value, truncated: false } : { text: `${points.slice(0, maximum - 1).join("")}…`, truncated: true };
}

function excerpt(value: string, field: SearchField, terms: string[]) {
  const points = Array.from(value);
  const normalized = normalize(value);
  const first = terms.map(term => keywordPosition(normalized, term)).filter(index => index >= 0).sort((a, b) => a - b)[0];
  const location = first === undefined ? 0 : Math.min(points.length - 1, Array.from(normalized.slice(0, first)).length);
  const start = Math.max(0, location - 55);
  const prefix = `${labels[field]}：${start ? "…" : ""}`;
  const available = 240 - Array.from(prefix).length;
  const end = Math.min(points.length, start + available - (points.length > start + available ? 1 : 0));
  return { text: `${prefix}${points.slice(start, end).join("")}${end < points.length ? "…" : ""}`, truncated: start > 0 || end < points.length };
}

export function searchLessonResources(resources: readonly LessonResource[], options: {
  query: string; status?: LessonStatus; limit?: number; offset?: number;
}) {
  const query = options.query.trim();
  const queryTerms = lessonQueryTerms(query);
  const directory = query.length === 0;
  const normalizedQuery = normalize(query);
  const limit = options.limit ?? 8;
  const offset = options.offset ?? 0;
  const ranked = resources.flatMap(resource => {
    const fields: Record<SearchField, string> = { rule: resource.rule, why: resource.why, check_text: resource.check_text,
      triggers: resource.triggers.join("、"), fail_reason: resource.fail_reason, source_project: resource.source_project };
    const matchedFields = new Set<SearchField>();
    const matchedTerms = new Set<string>();
    let score = 0;
    for (const field of LESSON_SEARCH_FIELDS) {
      const text = normalize(fields[field]);
      for (const term of queryTerms) {
        if (keywordPosition(text, term) < 0) continue;
        matchedFields.add(field); matchedTerms.add(term); score += weights[field];
      }
    }
    // A nonempty query with only stop words is not a request to dump the directory.
    if (!directory && matchedTerms.size === 0) return [];
    if (!directory && LESSON_SEARCH_FIELDS.some(field => keywordPosition(normalize(fields[field]), normalizedQuery) >= 0)) score += 20;
    const matched = LESSON_SEARCH_FIELDS.filter(field => matchedFields.has(field));
    const displayField = matched.find(field => field !== "rule") ?? matched[0]
      ?? (resource.status === "failed" && fields.fail_reason ? "fail_reason" : fields.why ? "why" : fields.check_text ? "check_text" : "rule");
    const rule = compact(resource.rule, 160);
    const source = compact(resource.source_project, 120);
    const preview = excerpt(fields[displayField], displayField, queryTerms);
    return [{ id: resource.id, status: resource.status, rule: rule.text, excerpt: preview.text,
      matched_fields: matched, matched_terms: queryTerms.filter(term => matchedTerms.has(term)), score,
      source_project: source.text, updated_at: resource.updated_at, truncated: rule.truncated || source.truncated || preview.truncated,
      read_more: { action: "getLesson" as const, args: { id: resource.id } } }];
  });
  ranked.sort((a, b) => b.matched_terms.length - a.matched_terms.length || b.score - a.score || b.id - a.id);
  const counts = { candidate: 0, verified: 0, failed: 0 };
  for (const resource of ranked) counts[resource.status]++;
  const filtered = options.status ? ranked.filter(resource => resource.status === options.status) : ranked;
  const lessons = filtered.slice(offset, offset + limit);
  const hasMore = offset + lessons.length < filtered.length;
  return {
    query, query_terms: queryTerms, matching: directory ? "directory" as const : "keywords" as const,
    matching_note: directory ? "空查询列出全部状态的资源目录，按 id 倒序；详情按 read_more 补读。"
      : queryTerms.length ? "本地关键词匹配：先按不同查询词的命中数量排序，再比较字段得分与短语加分，同分按编号倒序。请按 read_more 补读完整经验。"
      : "查询未提取到有效关键词（仅停用词或标点），返回0条；请补充具体工具、问题或目标。空查询才会列资源目录。",
    total: filtered.length, limit, offset, has_more: hasMore, next_offset: hasMore ? offset + lessons.length : null,
    counts, counts_scope: "query_matches_before_status_filter" as const, lessons,
  };
}

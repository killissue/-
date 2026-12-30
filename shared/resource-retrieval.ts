import { resourceRetrievalSchema, resourceStages, stageMetadataSchema, type ResourceRetrieval, type ResourceStage } from "./resource-stage-guidance";
import { retrievalTerms } from "./retrieval-keywords.mjs";

export type RetrievalRecord = {
  id: string;
  title?: unknown;
  summary?: unknown;
  keywords?: unknown;
  kind?: unknown;
  guide?: unknown;
  note?: unknown;
  stage_guidance?: unknown;
  retrieval?: unknown;
};

export type RetrievalQuery = {
  query: string;
  stage?: ResourceStage;
  film_type?: string;
  require_batch_review?: boolean;
  limit?: number;
};

export type RetrievalCandidate = {
  id: string;
  title: string;
  summary: string;
  stage: ResourceStage | null;
  intent: string[];
  guide: string | null;
  readiness: "ready" | "degraded" | "unknown";
  missing_capabilities: string[];
  score: number;
};

export type CapabilityReadinessLookup = (slug: string) => { status: string; missing?: string[]; detail?: string };

const REVIEW_QUERY = /验收|审片|审查|批次验收|batch[_\s-]?review|require_batch_review/i;
const SHADOW_QUERY = /皮影|shadow[-\s]?puppet/i;
const PAPER_QUERY = /纸片|剪纸|纸艺|纸雕|窗花|折纸|paper[-\s]?cut|paper[-\s]?craft|纸背景|纸底/i;

const norm = (value: string) => value.normalize("NFKC").toLowerCase();

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asTerms(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
}

function compactSummary(raw: string, fallback: string): string {
  const cleaned = (raw || fallback || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const first = cleaned.split(/[。！？!?;；\n]/)[0]?.trim() || cleaned;
  const chars = Array.from(first);
  return chars.length <= 48 ? first : chars.slice(0, 47).join("") + "…";
}

export function parseRetrieval(record: RetrievalRecord): ResourceRetrieval | null {
  const parsed = resourceRetrievalSchema.safeParse(record.retrieval);
  return parsed.success ? parsed.data : null;
}

export function declaredStages(record: RetrievalRecord): ResourceStage[] {
  const retrieval = parseRetrieval(record);
  if (retrieval?.stages?.length) return [...retrieval.stages];
  const meta = stageMetadataSchema.safeParse(record.stage_guidance);
  if (!meta.success) return [];
  return resourceStages.filter(stage => Boolean(meta.data.stages[stage]));
}

export function hasReviewGuidance(record: RetrievalRecord): boolean {
  const meta = stageMetadataSchema.safeParse(record.stage_guidance);
  return Boolean(meta.success && meta.data.stages.review) || declaredStages(record).includes("review");
}

export function isReviewGuide(record: RetrievalRecord): boolean {
  const stages = declaredStages(record);
  return stages.length > 0 && stages.every(stage => stage === "review");
}

function haystack(record: RetrievalRecord): string {
  const retrieval = parseRetrieval(record);
  return [
    record.id,
    asText(record.title),
    asText(record.summary),
    asText(record.note),
    ...asTerms(record.keywords),
    ...(retrieval?.intent ?? []),
  ].join(" ");
}

function hitsTerm(text: string, term: string): boolean {
  return Boolean(term) && norm(text).includes(norm(term));
}

function queryHits(query: string, terms: readonly string[]): string[] {
  return terms.filter(term => hitsTerm(query, term));
}

export function retrievalExclusionReason(record: RetrievalRecord, input: RetrievalQuery): string | null {
  const retrieval = parseRetrieval(record);
  const stages = declaredStages(record);
  const reviewOnly = isReviewGuide(record);
  const reviewish = input.stage === "review" || REVIEW_QUERY.test(input.query);
  if (reviewOnly && input.stage && input.stage !== "review") return "review-stage-gated";
  if (input.require_batch_review !== true && reviewish && (reviewOnly || hasReviewGuidance(record))) return "batch-review-disabled";
  if (input.stage && stages.length && !stages.includes(input.stage)) return "stage-mismatch";
  if (retrieval?.film_types?.length && input.film_type && !retrieval.film_types.includes(input.film_type)) return "film-type-mismatch";
  if ((retrieval?.exclude_when ?? []).some(term => hitsTerm(input.query, term))) return "exclude-when";
  if (SHADOW_QUERY.test(input.query) && !PAPER_QUERY.test(input.query)) {
    const text = haystack(record);
    if (PAPER_QUERY.test(text) && !SHADOW_QUERY.test(text)) return "shadow-excludes-paper";
  }
  return null;
}

function scoreRecord(record: RetrievalRecord, input: RetrievalQuery): { score: number; hits: string[] } {
  const retrieval = parseRetrieval(record);
  const intent = retrieval?.intent ?? [];
  const keywords = asTerms(record.keywords).filter(term => term.length >= 3);
  const title = asText(record.title);
  const intentHits = queryHits(input.query, intent);
  const titleHits = queryHits(input.query, [title, record.id]);
  const keywordHits = intent.length ? [] : queryHits(input.query, keywords);
  // Inverted term-in-query matching misses short queries such as 竖屏站位.
  // Title hits from segmented query terms recover vertical-framing records without
  // treating incidental summary words such as 故事 as evidence.
  const queryTermHits = retrievalTerms(input.query).filter(term => term.length >= 2 && hitsTerm(title, term));
  const hits = [...new Set([...intentHits, ...titleHits, ...keywordHits, ...queryTermHits])];
  let score = hits.length * 4;
  if (intentHits.length) score += 6;
  if (input.film_type && retrieval?.film_types?.includes(input.film_type)) score += 5;
  if (input.stage && declaredStages(record).includes(input.stage)) score += 3;
  if (hitsTerm(title, input.query)) score += 2;
  if (!hits.length && input.film_type && retrieval?.film_types?.includes(input.film_type) && (!input.stage || declaredStages(record).includes(input.stage))) {
    score += 4;
  }
  // Stage-only bonus must not surface unrelated catalog rows.
  if (!hits.length && !(input.film_type && retrieval?.film_types?.includes(input.film_type))) score = 0;
  return { score, hits };
}

function capabilityGate(record: RetrievalRecord, readiness?: CapabilityReadinessLookup): { degraded: boolean; missing: string[] } {
  const retrieval = parseRetrieval(record);
  const missing: string[] = [];
  for (const slug of retrieval?.requires_capability ?? []) {
    const status = readiness?.(slug);
    if (!status || status.status === "unknown") continue;
    if (status.status !== "ready") missing.push(...(status.missing?.length ? status.missing : [slug]));
  }
  return { degraded: missing.length > 0, missing: [...new Set(missing)] };
}

export function retrieveResourceCandidates(
  records: readonly RetrievalRecord[],
  input: RetrievalQuery,
  readiness?: CapabilityReadinessLookup,
): RetrievalCandidate[] {
  const limit = Math.max(1, Math.min(input.limit ?? 8, 20));
  const ranked: RetrievalCandidate[] = [];
  for (const record of records) {
    if (!record.id || typeof record.title !== "string") continue;
    if (retrievalExclusionReason(record, input)) continue;
    const { score, hits } = scoreRecord(record, input);
    if (score < 4) continue;
    const gate = capabilityGate(record, readiness);
    const stages = declaredStages(record);
    const stage = input.stage && stages.includes(input.stage) ? input.stage : (stages[0] ?? input.stage ?? null);
    ranked.push({
      id: record.id,
      title: record.title,
      summary: compactSummary(asText(record.summary), record.title),
      stage,
      intent: hits.slice(0, 6),
      guide: typeof record.guide === "string" ? record.guide : null,
      readiness: gate.degraded ? "degraded" : (parseRetrieval(record)?.requires_capability?.length ? "ready" : "unknown"),
      missing_capabilities: gate.missing,
      score: gate.degraded ? score - 20 : score,
    });
  }
  return ranked
    .filter(item => item.readiness !== "degraded")
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, limit);
}

export function passesRetrievalGate(
  record: RetrievalRecord,
  input: RetrievalQuery,
  readiness?: CapabilityReadinessLookup,
): boolean {
  if (retrievalExclusionReason(record, input)) return false;
  return !capabilityGate(record, readiness).degraded;
}

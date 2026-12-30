import { getFilmTypeFocusBundle } from "../../../../../shared/film-type-stage-hints.mjs";
import { fitsLessonFormat } from "../../../../../shared/lesson-format.mjs";
import { and, desc, eq } from "drizzle-orm";
import type { Ctx } from "../../../../../runtime/actions";
import { parseRunSteps, type RunStep } from "../../../../../shared/execution";
import * as schema from "../../../schema";
import { favoriteFirst } from "../../../../../shared/library-ranking.mjs";
import { loadStyleNodes } from "../style-tree";
import { readFavoriteIds } from "../../library-favorites";
import { designResourceRecords } from "../../design-library";
import { splitIntent, terms as visualTerms } from "../visual-intent";
import { parseRunBatches } from "../run";
import { parseStringArray } from "../parse";
import { isWiredUnverified, isCoreReviewSlug } from "../capability";
import { stages, terms } from "./terms";
import { addGraphObjectTerms } from "./graph-terms";
import { hitsExcluded, isReviewLesson, mediumExclusions, suppressReviewLessons } from "./filters";
import { stripNegated } from "../negation";
import { capabilityDependencyStatus } from "../../../../../runtime/readiness-probe";
import { readinessLookup } from "../../../../../runtime/resource-retriever";
import { passesRetrievalGate } from "../../../../../shared/resource-retrieval";
import type { ResourceStage } from "../../../../../shared/resource-stage-guidance";

type Item = NonNullable<RunStep["resource_push"]>[number];
const MIN_SCORE = 1;

export function acceptedWeights(history: { stepsJson: string; batchesJson: string }[]) {
  const weights = new Map<string, number>();
  for (const row of history) {
    if (!parseRunBatches(row.batchesJson).at(-1)?.reviewed_at) continue;
    const used = new Set<string>();
    for (const step of parseRunSteps(row.stepsJson)) {
      if (step.status !== "completed") continue;
      for (const item of step.resource_push ?? []) if (item.state === "used") used.add(item.ref);
    }
    for (const ref of used) weights.set(ref, Math.min(2, (weights.get(ref) ?? 0) + 1));
  }
  return weights;
}

export function recommend(ctx: Ctx, projectId: number, raw: string, step?: RunStep): Item[] {
  try {
    const pack = JSON.parse(raw);
    const task = [step?.title, step?.tool].join(" ").toLowerCase();
    const shot = step && (pack.scenes ?? []).find((s: { id: string }) => s.id === (step.capability_plan?.scene_id ?? step.key));
    const avoidText = Array.isArray(shot?.constraints?.avoid)
      ? shot.constraints.avoid.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0).map((x: string) => "避免" + x).join("，")
      : "";
    const rawGoal = [
      pack.project?.name,
      pack.project?.goal,
      pack.title,
      typeof pack.creative_intent?.intent === "string" ? pack.creative_intent.intent : "",
      shot?.why,
      shot?.motion,
      avoidText,
    ].filter(Boolean).join("。");
    const goal = stripNegated(rawGoal).toLowerCase().slice(0, 1500);
    const stage = stages.find(pattern => pattern.test(task));
    const filmType = typeof pack.project?.film_type === "string" ? pack.project.film_type : "";
    const retrievalStage: ResourceStage | undefined = !stage ? undefined
      : stage === stages[2] ? "script"
      : stage === stages[3] ? "visual"
      : stage === stages[4] ? "review"
      : "production";
    const focusBundle = getFilmTypeFocusBundle(filmType, retrievalStage ?? "");
    const focusText = [...focusBundle.primary, ...focusBundle.stage].join(" ");
    const local = terms(task), general = terms([goal, focusText].filter(Boolean).join(" "));
    addGraphObjectTerms(general, ctx, projectId);
    const db = ctx.db<typeof schema>();
    const runs = schema.runs;
    const weights = acceptedWeights(db.select({ stepsJson: runs.stepsJson, batchesJson: runs.batchesJson })
      .from(runs).where(and(eq(runs.projectId, projectId), eq(runs.status, "done")))
      .orderBy(desc(runs.id)).limit(12).all());
    const visual = splitIntent([goal, task, shot?.style, shot?.camera, shot?.material, pack.project?.goal].join(" "));
    const spatial = visual.positive;
    const positive = new Set(visualTerms(spatial).flatMap(axis => axis.values));
    const excluded = new Set([
      ...visualTerms(visual.negative).flatMap(axis => axis.values).filter(term => !positive.has(term)),
      ...mediumExclusions([goal, task, pack.project?.name, pack.project?.goal, shot?.style, shot?.material].join(" ")),
    ]);
    const hideReview = suppressReviewLessons(pack);
    const retrievalQuery = {
      query: [goal, task, focusText].filter(Boolean).join(" "),
      stage: retrievalStage,
      film_type: filmType || undefined,
      require_batch_review: pack.require_batch_review === true,
    };
    const readiness = readinessLookup(ctx.paths);
    const ranked: { item: Item; score: number }[] = [];
    function compactSummary(rawText: string | undefined, fallback: string): string {
      const cleaned = (rawText || fallback || "").replace(/\s+/g, " ").trim();
      if (!cleaned) return "";
      const firstClause = cleaned.split(/[。！？!?;；\n]/)[0]?.trim() || cleaned;
      const chars = Array.from(firstClause);
      return chars.length <= 24 ? firstClause : chars.slice(0, 23).join("") + "…";
    }
    function add(ref: string, title: string, keywords: string[], base = 0, styleMatch = "", note = "", rawSummary = "", scoreDelta = 0) {
      if (!title || ref.length > 220) return;
      const text = [title, ref.split(":")[1], ...keywords].join(" ").toLowerCase();
      if (hitsExcluded(text, excluded)) return;
      const hits = [...terms(text)].filter(t => local.has(t) || general.has(t));
      const direct = hits.filter(t => local.has(t));
      const asset = ref.startsWith("resource:");
      const related = stage?.test(text) && !asset && stage !== stages[3];
      if (asset && !styleMatch && !hits.some(t => !["配乐", "音效", "声音", "音频", "音乐", "合成", "剪辑", "导出", "编码", "旁白", "配音"].includes(t))) return;
      if (asset && stage && stage !== stages[3] && !direct.length) return;
      const titleHit = hits.some(term => term.length >= 2 && title.toLowerCase().includes(term));
      if (asset && !styleMatch && !direct.length && hits.length < 2 && !titleHit && !weights.has(ref)) return;
      if (stage && !related && !direct.length && !base && !(stage === stages[3] && hits.length && (asset || stages[3]?.test(text)))) return;
      const score = base + direct.length * 5 + hits.length + (related ? 3 : 0);
      if (score < MIN_SCORE) return;
      const bonus = weights.get(ref) ?? 0;
      const summary = compactSummary(rawSummary, title);
      ranked.push({
        // Missing local dependencies only lower the rank; the item stays visible with its reason.
        score: score + bonus + scoreDelta, item: {
          ref, title: title.slice(0, 120), ...(summary ? { summary } : {}), state: "pending",
          reason: [styleMatch || hits.slice(0, 4).join("、") || (base ? "冻结经验" : "阶段相关"), note, bonus ? "已验收版本用过" : ""].filter(Boolean).join(" · "),
        },
      });
    }
    const ids = new Set((pack.capabilities ?? []).map((c: { id: string }) => c.id));
    const c = schema.capabilities;
    for (const row of db.select({ slug: c.slug, name: c.name, triggers: c.triggersJson, kind: c.kind, status: c.status, notes: c.notes }).from(c).all()) {
      if (!ids.has(row.slug) || isCoreReviewSlug(row.slug)) continue;
      const dep = capabilityDependencyStatus(ctx.paths, row.slug);
      const depNote = dep.status === "missing" && dep.missing?.length ? `本机缺依赖：${dep.missing.join("、")}` : "";
      const depPenalty = dep.status === "missing" ? -20 : 0;
      const note = [isWiredUnverified(row) ? "自报接通、未核验" : "", depNote].filter(Boolean).join(" · ");
      add((row.kind === "skill" ? "skill:" : "capability:") + row.slug, row.name, [row.triggers], 0, "", note, row.notes || row.name, depPenalty);
    }
    const saved = new Set(readFavoriteIds(ctx).resource_ids);
    if (!pack.resource_workflow) {
      const liveLessonRows = db.select({
        id: schema.lessons.id, rule: schema.lessons.rule, triggers: schema.lessons.triggersJson,
        status: schema.lessons.status, styleStage: schema.lessons.styleStage,
      }).from(schema.lessons).all();
      const liveLessons = new Map(liveLessonRows.map(l => [l.id, l]));
      const packedLessonIds = new Set<number>();
      for (const lesson of pack.lessons ?? []) {
        const tags = Array.isArray(lesson.matchedBy) ? lesson.matchedBy.filter((x: unknown) => typeof x === "string") : [];
        if (hideReview && isReviewLesson(String(lesson.rule ?? ""), tags)) continue;
        if (hitsExcluded([lesson.rule, ...tags].join(" "), excluded)) continue;
        const current = liveLessons.get(lesson.id);
        const declared = current && current.rule === lesson.rule ? parseStringArray(current.triggers) : tags;
        if (!fitsLessonFormat(lesson.rule, declared, pack.formats ?? [])) continue;
        packedLessonIds.add(lesson.id);
        add("lesson:" + lesson.id, lesson.rule, tags, 0, "", "", lesson.rule);
      }
      const focusNeedles = [...focusBundle.primary, ...focusBundle.stage];
      if (focusNeedles.length) {
        for (const lesson of liveLessonRows) {
          if (lesson.status !== "verified" || lesson.styleStage || packedLessonIds.has(lesson.id)) continue;
          const tags = parseStringArray(lesson.triggers);
          const haystack = [lesson.rule, ...tags].join(" ");
          if (!focusNeedles.some(term => haystack.includes(term))) continue;
          if (hideReview && isReviewLesson(lesson.rule, tags)) continue;
          if (hitsExcluded(haystack, excluded)) continue;
          if (!fitsLessonFormat(lesson.rule, tags, pack.formats ?? [])) continue;
          add("lesson:" + lesson.id, lesson.rule, tags, 1, "", "片型焦点", lesson.rule);
        }
      }
      try {
        const styleRef = shot?.style_ref || pack.selected_style?.ref || pack.diffusion?.fields?.style?.ref;
        const style = styleRef && (!stage || stage === stages[3])
          ? loadStyleNodes(ctx).find(node => node.ref === styleRef) : undefined;
        const linked = new Set(style?.semantic.resource_ids ?? []);
        const styleReason = style ? "当前已选风格：" + style.name + "（" + style.ref + "）关联参考" : "";
        const wantsModel = /三维|3d|glb|建模|立体场景/i.test(spatial);
        for (const asset of designResourceRecords(ctx.paths.library, { projectId }, ctx.paths.data)) {
          const classMatch = linked.has(asset.id);
          if (typeof asset["title"] !== "string") continue;
          const haystack = [asset["title"], asset["summary"], ...(Array.isArray(asset["keywords"]) ? asset["keywords"] : [])].join(" ");
          if (hitsExcluded(haystack, excluded)) continue;
          if (classMatch && excluded.size && visualTerms(haystack).some(axis => axis.values.some(term => excluded.has(term)))) continue;
          if (asset["kind"] === "model" && (!wantsModel || stage && stage !== stages[3])) continue;
          if (!passesRetrievalGate(asset, retrievalQuery, readiness)) continue;
          const keywords = asset["kind"] === "model" && Array.isArray(asset["keywords"]) ? asset["keywords"].filter((x): x is string => typeof x === "string") : [];
          const rawSummary = typeof asset["summary"] === "string" && asset["summary"].trim() ? asset["summary"] : (typeof asset["note"] === "string" ? asset["note"] : "");
          add("resource:" + asset.id, asset["title"], keywords, classMatch ? 3 : 0, classMatch ? styleReason : "", "", rawSummary);
        }
      } catch { /* The optional catalog can be absent or under repair. */ }
    }
    const sorted = ranked.sort((a, b) => b.score - a.score || a.item.ref.localeCompare(b.item.ref));
    const assets = favoriteFirst(sorted.filter(row => row.item.ref.startsWith("resource:")), row => saved.has(row.item.ref.slice(9)));
    let index = 0;
    return sorted.slice(0, 3).map(row => {
      if (!row.item.ref.startsWith("resource:")) return row.item;
      const item = assets[index++]!.item;
      return saved.has(item.ref.slice(9)) ? { ...item, reason: item.reason + " · 收藏优先" } : item;
    });
  } catch { return []; }
}

export function traceFilmTypeFocus(raw: string, step?: { title?: string; tool?: string }) {
  try {
    const pack = JSON.parse(raw);
    const filmType = typeof pack.project?.film_type === "string" ? pack.project.film_type : "";
    const task = [step?.title, step?.tool].join(" ").toLowerCase();
    const stage = stages.find(pattern => pattern.test(task));
    const retrievalStage = !stage ? undefined
      : stage === stages[2] ? "script"
      : stage === stages[3] ? "visual"
      : stage === stages[4] ? "review"
      : "production";
    const bundle = getFilmTypeFocusBundle(filmType, retrievalStage ?? "");
    return {
      film_type: filmType,
      retrieval_stage: retrievalStage ?? null,
      primary: [...bundle.primary],
      stage: [...bundle.stage],
      keys: [...bundle.keys],
    };
  } catch {
    return { film_type: "", retrieval_stage: null, primary: [], stage: [], keys: [] };
  }
}

export function recordFeedback(step: RunStep, feedback: { ref: string; state: "used" | "reference" | "skipped" }[] = []) {
  for (const item of step.resource_push ?? []) {
    const decision = feedback.find(f => f.ref === item.ref);
    const capability = /^(skill|capability):/.test(item.ref);
    if (step.usage?.some(u => u.kind + ":" + u.slug === item.ref)) item.state = "used";
    else if (decision && (!capability || decision.state !== "used")) item.state = decision.state;
    else if (step.status === "completed" && item.state === "pending") item.state = "unreported";
  }
}

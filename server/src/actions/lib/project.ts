// 由 server/src/actions.ts 原样迁出（拆分第 4 组，2026-11-22），逻辑未改。
import { desc, eq, sql } from "drizzle-orm";
import { type Ctx, z } from "../../../../runtime/actions";
import type { TextReferences } from "../../../../shared/text-review";
import { liveDesignSystemId } from "../../retired-design-systems";
import { guideScope, GUIDES } from "../../guides";
import * as schema from "../../schema";
import { pruneLogs, truncVal } from "./audit";
import { parseFormats } from "./parse";
import { rankPickerItems, type PickerStats } from "./picker-stats";
import { insertTextNote } from "./text-notes";

export function projectOut(
  row: typeof schema.projects.$inferSelect,
  versionCount: number,
  latestVersionNo: number | null,
) {
  return {
    id: row.id,
    name: row.name,
    goal: row.goal,
    fps: row.fps,
    formats: parseFormats(row.formatsJson),
    design_system_id: liveDesignSystemId(row.designSystemId),
    film_type: row.filmType,
    ...(row.creativePathGroupId!==null && {creative_path_group_id:row.creativePathGroupId}),
    ...(row.imaginationJson && {has_imagination:true as const}),
    ...(row.creativePathJson && {creative_path_status:row.creativePathStarted?"started" as const:"waiting" as const}),
    ...(row.projectMode === "reverse" && {project_mode:"reverse" as const}),
    ...(row.scriptStyle ? { script_style: row.scriptStyle } : {}),
    version_count: versionCount,
    latest_version_no: latestVersionNo,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export const projectOutSchema = z.object({
  id: z.number(),
  name: z.string(),
  goal: z.string(),
  fps: z.number(),
  formats: z.array(z.string()),
  design_system_id: z.string(),
  film_type: z.string(),
  project_mode:z.literal("reverse").optional(),
  has_imagination:z.literal(true).optional(),
  creative_path_status:z.enum(["waiting","started"]).optional(),
  creative_path_group_id:z.number().int().positive().optional(),
  script_style: z.string().optional(),
  version_count: z.number(),
  latest_version_no: z.number().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const designSystemOut = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string(),
  color: z.string(),
  font: z.string(),
  official: z.boolean(),
  // 标记：official = 官方原版（界面「官方」），base = Token 底座（界面「底座」），"" = 无标记
  badge: z.enum(["official", "base", ""]),
  source: z.string(),
});

// badge → 界面标记文案（搜索「官方」/「底座」按此命中）
export const BADGE_LABEL: Record<string, string> = { official: "官方", base: "底座" };

export const guideOut = z.object({
  id: z.string(),
  category: z.string(),
  title: z.string(),
  summary: z.string(),
});

// 解析场景已挂指南 id：只保留索引中真实存在、去重保序（脏数据自动剔除，读时不报错）

// 关键词分词：英文/数字词（≥2 字符，去停用词）+ 中文二元组（场景文案多为中文，英文指南靠英文词与 id 词命中）
export const MATCH_STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "into", "onto", "that", "this",
  "are", "was", "were", "will", "can", "has", "have", "not", "but",
  "on", "in", "at", "to", "of", "an", "as", "is", "it", "be", "or",
]);

export function tokenizeForMatch(text: string): string[] {
  const lower = text.toLowerCase();
  const words = (lower.match(/[a-z0-9][a-z0-9-]{1,}/g) ?? []).filter(
    (w) => !MATCH_STOPWORDS.has(w),
  );
  const cjk = lower.match(/[一-鿿]+/g) ?? [];
  const grams: string[] = [];
  for (const seg of cjk) {
    if (seg.length === 1) grams.push(seg);
    for (let i = 0; i + 2 <= seg.length; i += 1) grams.push(seg.slice(i, i + 2));
  }
  return [...new Set([...words, ...grams])];
}

// 关键词重叠推荐：场景文本词与指南（标题 ×3 / 分类 ×2 / id 词 ×2 / 摘要 ×1）重叠计分，取前 8
export function recommendGuideList(
  sceneText: string,
  excludeIds: string[],
  stats: PickerStats["guide"] = {},
  scope: ReturnType<typeof guideScope> = "project",
): { id: string; category: string; title: string; summary: string; score: number; matched: string[] }[] {
  const tokens = tokenizeForMatch(sceneText);
  if (tokens.length === 0) return [];
  const exclude = new Set(excludeIds);
  const scored = GUIDES.filter((g) => guideScope(g.id) === scope && !exclude.has(g.id)).map((g) => {
    const titleToks = new Set(tokenizeForMatch([g.title, g.originalTitle].filter(Boolean).join(" ")));
    const catToks = new Set(tokenizeForMatch(g.category));
    const idToks = new Set(tokenizeForMatch(g.id.replace(/[/-]/g, " ")));
    const sumToks = new Set(tokenizeForMatch(g.summary));
    let score = 0;
    const matched: string[] = [];
    for (const t of tokens) {
      let w = 0;
      if (titleToks.has(t)) w += 3;
      if (catToks.has(t)) w += 2;
      if (idToks.has(t)) w += 2;
      if (sumToks.has(t)) w += 1;
      if (w > 0) {
        score += w;
        matched.push(t);
      }
    }
    return { ...g, score, matched };
  });
  return rankPickerItems(scored.filter((g) => g.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)), stats)
    .slice(0, 8)
    .map((g) => ({
      id: g.id,
      category: g.category,
      title: g.title,
      summary: g.summary,
      score: g.score,
      matched: g.matched.slice(0, 6),
    }));
}

export async function projectSummary(ctx: Ctx, projectId: number) {
  const v = schema.projectVersions;
  const [summary] = await ctx.db<typeof schema>().select({count:sql<number>`count(*)`,latest:sql<number|null>`max(${v.versionNo})`})
    .from(v).where(eq(v.projectId,projectId));
  return summary ?? {count:0,latest:null};
}

export async function appendProjectVersion(ctx: Ctx, projectId: number, script: string, reason: string, source: number | null,
  expected?: number | null, association?: { start: number; end: number; references: TextReferences }) {
  const db = ctx.db<typeof schema>();
  const version_no = db.transaction(tx => {
    const project = tx.select({id: schema.projects.id}).from(schema.projects).where(eq(schema.projects.id, projectId)).get();
    if (!project) throw new Error("项目不存在");
    const latest = tx.select({id: schema.projectVersions.id, number: schema.projectVersions.versionNo}).from(schema.projectVersions)
      .where(eq(schema.projectVersions.projectId, projectId)).orderBy(desc(schema.projectVersions.versionNo), desc(schema.projectVersions.id)).limit(1).get();
    if (expected !== undefined && expected !== (latest?.id ?? null)) throw new Error("文案已有新版，请比较后再保存");
    const next = (latest?.number ?? 0) + 1;
    const version = tx.insert(schema.projectVersions).values({projectId, versionNo: next, script, changeReason:reason, sourceVersionNo:source})
      .returning({id:schema.projectVersions.id, versionNo:schema.projectVersions.versionNo, script:schema.projectVersions.script}).get();
    if (!version) throw new Error("文案版本保存失败");
    tx.update(schema.projects).set({updatedAt:new Date()}).where(eq(schema.projects.id, projectId)).run();
    tx.insert(schema.opLogs).values({module:"version", action:source === null ? "保存新版本" : "恢复历史版本",
      targetType:"version",targetId:projectId,targetLabel:`v${next}`,
      detail:`项目 #${projectId} · 文案 v${next} · ${truncVal(reason)}`}).run();
    if (association) {
      const {start,end,references}=association;
      insertTextNote(tx, projectId, version, {version_id:version.id,start,end}, "", "用户", references);
    }
    return next;
  });
  ctx.invalidateQueries();
  await pruneLogs(ctx).catch(() => {});
  return {version_no};
}

export const versionOutSchema = z.object({
  id: z.number(),
  version_no: z.number(),
  script: z.string(),
  change_reason: z.string(),
  source_version_no: z.number().nullable(),
  created_at: z.string(),
});

// 兼容原导出位置（2026-11-23 为消除 project ↔ scene 循环依赖迁到 ./parse）
export { parseGuideIds } from "./parse";

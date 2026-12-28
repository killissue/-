import { validateReverseLesson } from "./lib/reverse-style";
import { styleStageSchema } from "../../../shared/stage-style";
// 由 server/src/actions.ts 原样迁出（拆分第 1 步，2026-11-22），逻辑未改。
import { desc, eq } from "drizzle-orm";
import { defineAction, z, type ActionsModule } from "../../../runtime/actions";
import * as schema from "../schema";
import { LESSON_SEARCH_FIELDS, searchLessonResources } from "../../../shared/lesson-search";
import { audited, diffSummary, truncVal } from "./lib/audit";
import { normalizeTriggers, okResponse, parseStringArray } from "./lib/parse";

const lessonOutSchema = z.object({
  id: z.number(),
  rule: z.string(),
  why: z.string(),
  check_text: z.string(),
  triggers: z.array(z.string()),
  status: z.enum(["candidate", "verified", "failed"]),
  fail_reason: z.string(),
  source_project: z.string(),
  style_stage: styleStageSchema.optional(),
  reverse_case_id:z.number().int().positive().optional(),
  created_at: z.string(),
  updated_at: z.string(),
});

export function lessonOut(row: typeof schema.lessons.$inferSelect) {
  return {
    id: row.id,
    rule: row.rule,
    why: row.why,
    check_text: row.checkText,
    triggers: parseStringArray(row.triggersJson),
    status: row.status,
    fail_reason: row.failReason,
    source_project: row.sourceProject,
    ...(row.reverseCaseId && {reverse_case_id:row.reverseCaseId}),
    ...(row.styleStage && { style_stage:row.styleStage }),
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export const lessonActions = {
  searchLessons: defineAction({
    readOnly: true,
    description: "把全部候选、已验证与失败经验作为可检索资源。中文分词和英文大小写无关的透明关键词相关性排序（不是语义向量）；覆盖规则、原因、检查、触发词、失败原因与来源。空查询列目录，返回紧凑摘要与getLesson补读入口；只读、不升级或自动执行任何经验。",
    request: z.object({ query: z.string().trim().max(500).default(""), status: z.enum(["candidate", "verified", "failed"]).optional(), limit: z.number().int().min(1).max(50).default(8), offset: z.number().int().nonnegative().default(0) }),
    response: z.object({
      query: z.string(), query_terms: z.array(z.string()), matching: z.enum(["keywords", "directory"]), matching_note: z.string(),
      total: z.number().int().nonnegative(), limit: z.number().int(), offset: z.number().int(), has_more: z.boolean(), next_offset: z.number().int().nonnegative().nullable(),
      counts: z.object({ candidate: z.number().int().nonnegative(), verified: z.number().int().nonnegative(), failed: z.number().int().nonnegative() }), counts_scope: z.literal("query_matches_before_status_filter"),
      lessons: z.array(z.object({ id: z.number().int().positive(), status: z.enum(["candidate", "verified", "failed"]), rule: z.string(), excerpt: z.string(), matched_fields: z.array(z.enum(LESSON_SEARCH_FIELDS)), matched_terms: z.array(z.string()), score: z.number().nonnegative(), source_project: z.string(), updated_at: z.string(), truncated: z.boolean(), read_more: z.object({ action: z.literal("getLesson"), args: z.object({ id: z.number().int().positive() }) }) })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.lessons);
      return searchLessonResources(rows.map(lessonOut), args);
    },
  }),

  getLesson: defineAction({
    readOnly: true,
    description: "按id读取一条经验的完整规则、原因、检查、触发词、状态、失败原因、来源与时间；检索摘要的补读入口。只读，候选或失败经验不会被升级或自动执行。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ lesson: lessonOutSchema }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.lessons).where(eq(schema.lessons.id, args.id)).limit(1);
      if (!row) throw new Error(`经验 #${args.id} 不存在`);
      return { lesson: lessonOut(row) };
    },
  }),

  listLessons: defineAction({
    readOnly: true,
    description: "列出经验条目（含 triggers 触发词数组），可按状态（候选/已验证/失败）筛选。",
    request: z.object({
      status: z.enum(["candidate", "verified", "failed"]).optional(),
    }),
    response: z.object({ lessons: z.array(lessonOutSchema) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = args.status
        ? await db
            .select()
            .from(schema.lessons)
            .where(eq(schema.lessons.status, args.status))
            .orderBy(desc(schema.lessons.id))
        : await db
            .select()
            .from(schema.lessons)
            .orderBy(desc(schema.lessons.id));
      return { lessons: rows.map(lessonOut) };
    },
  }),

  upsertLesson: defineAction({
    description:
      "新增或编辑一条经验（Rule/Why/Check 三段式 + triggers 触发词数组）；状态为失败时失败原因必填。triggers 供任务包组包匹配：场景文本命中触发词时，已验证经验自动带入任务包 lessons 段、失败经验带入 knownFailures 段，候选不带入；触发词保存时 trim/去空/去重。",
    request: z.object({
      id: z.number().int().positive().optional(),
      rule: z.string(),
      why: z.string(),
      check_text: z.string(),
      triggers: z.array(z.string()).default([]),
      status: z.enum(["candidate", "verified", "failed"]),
      fail_reason: z.string().default(""),
      source_project: z.string().default(""),
      style_stage: styleStageSchema.nullable().optional(),
      reverse_case_id:z.number().int().positive().optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      let logDetail = "";
      return audited(
        ctx,
        {
          module: "lesson",
          action: args.id ? "更新经验" : "新增经验",
          targetType: "lesson",
          targetId: args.id ?? null,
          targetLabel: args.rule,
        },
        async () => {
          if (!args.rule.trim()) throw new Error("经验必须填写 Rule");
          if (!args.why.trim()) throw new Error("经验必须填写 Why");
          if (!args.check_text.trim()) throw new Error("经验必须填写 Check");
          if (args.status === "failed" && !args.fail_reason.trim()) {
            throw new Error("状态为「失败」时必须填写失败原因");
          }
          const db = ctx.db<typeof schema>();
          const triggers = normalizeTriggers(args.triggers);
          const values = {
            rule: args.rule,
            why: args.why,
            checkText: args.check_text,
            triggersJson: JSON.stringify(triggers),
            status: args.status,
            failReason: args.status === "failed" ? args.fail_reason : "",
            sourceProject: args.source_project,
            ...(args.reverse_case_id !== undefined ? {reverseCaseId:args.reverse_case_id} : {}),
            ...(args.style_stage !== undefined ? {styleStage:args.style_stage} : {}),
          };
          if (args.id) {
            const [old] = await db
              .select()
              .from(schema.lessons)
              .where(eq(schema.lessons.id, args.id))
              .limit(1);
            if (old?.reverseCaseId && args.reverse_case_id && old.reverseCaseId!==args.reverse_case_id)
              throw Error("不能更换已有规则的来源案件；请另存新规则");
            const caseId=args.reverse_case_id ?? old?.reverseCaseId;
            const stage=args.style_stage===undefined ? old?.styleStage : args.style_stage;
            if (caseId && !stage) throw Error("逆向风格必须指定归属阶段");
            if (caseId && args.status==="verified") await validateReverseLesson(ctx,caseId,stage,args.rule,args.check_text);
            await db
              .update(schema.lessons)
              .set({ ...values, updatedAt: new Date() })
              .where(eq(schema.lessons.id, args.id));
            logDetail = old
              ? diffSummary(
                  {
                    rule: old.rule, why: old.why, check: old.checkText,
                    triggers: parseStringArray(old.triggersJson).join("、"),
                    status: old.status, fail: old.failReason,
                    source: old.sourceProject,
                  },
                  {
                    rule: args.rule, why: args.why, check: args.check_text,
                    triggers: triggers.join("、"),
                    status: args.status,
                    fail: values.failReason,
                    source: args.source_project,
                  },
                  [
                    ["rule", "Rule"], ["why", "Why"], ["check", "Check"],
                    ["triggers", "触发词"],
                    ["status", "状态"], ["fail", "失败原因"], ["source", "来源项目"],
                  ],
                ) || "无字段变化"
              : "原记录不存在，仅执行了更新";
            ctx.invalidateQueries();
            return { id: args.id };
          }
          if (args.reverse_case_id && !args.style_stage) throw Error("逆向风格必须指定归属阶段");
          if (args.reverse_case_id && args.status==="verified")
            await validateReverseLesson(ctx,args.reverse_case_id,args.style_stage,args.rule,args.check_text);
          const [row] = await db
            .insert(schema.lessons)
            .values(values)
            .returning({ id: schema.lessons.id });
          if (!row) throw new Error("upsertLesson: insert returned no rows");
          logDetail = `状态：${args.status}；触发词 ${triggers.length} 个${triggers.length > 0 ? `（${triggers.join("、")}）` : ""}${args.source_project ? `；来源项目：${truncVal(args.source_project)}` : ""}`;
          ctx.invalidateQueries();
          return { id: row.id };
        },
        (r) => ({ targetId: r.id, detail: logDetail }),
      );
    },
  }),

  setLessonStatus: defineAction({
    description: "流转一条经验的状态；转入失败时必须给失败原因。",
    request: z.object({
      id: z.number().int().positive(),
      status: z.enum(["candidate", "verified", "failed"]),
      fail_reason: z.string().default(""),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let label = "";
      let detail = "";
      return audited(
        ctx,
        {
          module: "lesson",
          action: "流转经验状态",
          targetType: "lesson",
          targetId: args.id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          if (args.status === "failed" && !args.fail_reason.trim()) {
            throw new Error("转入「失败」时必须填写失败原因");
          }
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.lessons)
            .where(eq(schema.lessons.id, args.id))
            .limit(1);
          if (old?.reverseCaseId && args.status==="verified")
            await validateReverseLesson(ctx,old.reverseCaseId,old.styleStage,old.rule,old.checkText);
          label = old?.rule ?? "";
          await db
            .update(schema.lessons)
            .set({
              status: args.status,
              failReason: args.status === "failed" ? args.fail_reason : "",
              updatedAt: new Date(),
            })
            .where(eq(schema.lessons.id, args.id));
          detail = `状态：${old?.status ?? "—"} → ${args.status}${args.status === "failed" ? `；失败原因：${truncVal(args.fail_reason)}` : ""}`;
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ targetLabel: label, detail }),
      );
    },
  }),

  deleteLesson: defineAction({
    description: "删除一条经验条目。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let label = "";
      return audited(
        ctx,
        {
          module: "lesson",
          action: "删除经验",
          targetType: "lesson",
          targetId: args.id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.lessons)
            .where(eq(schema.lessons.id, args.id))
            .limit(1);
          label = old?.rule ?? "";
          await db.delete(schema.lessons).where(eq(schema.lessons.id, args.id));
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ targetLabel: label }),
      );
    },
  }),
} satisfies ActionsModule;

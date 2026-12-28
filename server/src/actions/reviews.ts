// 由 server/src/actions.ts 原样迁出（拆分第 6 组，2026-11-22），逻辑未改。
import { desc, eq } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import * as schema from "../schema";
import { audited } from "./lib/audit";
import { reviewOutSchema } from "./lib/lesson";
import { okResponse, parseShots, shotSchema } from "./lib/parse";
import { buildResolveScenes, computeSceneEvents, ensureSceneSlugs, momentResolutionSchema, parseFormats, parseLayers, parseMarks, parseMomentSnapshot, resolveMomentAddress, sceneAddresses, sceneMomentNames } from "./lib/scene";

export const projectAddressActions = {
  listProjectAddresses: defineAction({
    readOnly: true,
    description:
      "汇总某项目全部场景的地址清单与时刻标记名（派生 <layer>In/Settled/Out + 自定义标记），供评价中心「时刻地址」选取。",
    request: z.object({ project_id: z.number().int().positive() }),
    response: z.object({
      addresses: z.array(z.string()),
      moments: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [p] = await db
        .select()
        .from(schema.projects)
        .where(eq(schema.projects.id, args.project_id))
        .limit(1);
      const fps = p?.fps ?? 30;
      const formats = p ? parseFormats(p.formatsJson) : ["wide", "vertical"];
      const rows = await ensureSceneSlugs(ctx, args.project_id);
      const addresses: string[] = [];
      const moments: string[] = [];
      for (const r of rows) {
        const layers = parseLayers(r.layersJson);
        const marks = parseMarks(r.marksJson);
        const ev = computeSceneEvents(layers, r.durFrames, fps, formats);
        addresses.push(...sceneAddresses(r.slug, layers));
        moments.push(...sceneMomentNames(r.slug, layers, ev.merged, marks));
      }
      return { addresses, moments };
    },
  }),
} satisfies ActionsModule;

export const reviewActions = {
  // ----- 评价中心 -----

  listReviews: defineAction({
    readOnly: true,
    description: "列出评价记录（可按项目筛选），按时间倒序。",
    request: z.object({
      project_id: z.number().int().positive().optional(),
    }),
    response: z.object({ reviews: z.array(reviewOutSchema) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const projectRows = await db.select().from(schema.projects);
      const nameById = new Map(projectRows.map((p) => [p.id, p.name]));
      const runRows = await db.select().from(schema.runs);
      const runTitleById = new Map(runRows.map((r) => [r.id, r.title]));
      const rows = args.project_id
        ? await db
            .select()
            .from(schema.reviews)
            .where(eq(schema.reviews.projectId, args.project_id))
            .orderBy(desc(schema.reviews.id))
        : await db
            .select()
            .from(schema.reviews)
            .orderBy(desc(schema.reviews.id));
      return {
        reviews: rows.map((r) => ({
          id: r.id,
          project_id: r.projectId,
          project_name: nameById.get(r.projectId) ?? "(已删除项目)",
          run_id: r.runId ?? null,
          run_title:
            r.runId != null ? (runTitleById.get(r.runId) ?? null) : null,
          scene_label: r.sceneLabel,
          next_scene_id: r.nextSceneId,
          moment: r.moment,
          moment_resolved: parseMomentSnapshot(r.momentResolved),
          criterion: r.criterion,
          shots: parseShots(r.shotsJson),
          score_visual: r.scoreVisual,
          score_expression: r.scoreExpression,
          score_engineering: r.scoreEngineering,
          problem: r.problem,
          change_needed: r.changeNeeded,
          keep: r.keep,
          created_at: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  createReview: defineAction({
    description:
      "新增一条评价：定位到场景与时刻地址，需要修改必填，三维评分可选，评分时需补全问题和保留项。apply_next 为真时将唯一匹配的场景要求带入下一张画面制作单一次；可选关联本项目一张已完成的执行单（run_id），不选也能存。时刻地址可解析时把解析结论快照一并存入（不可解析不拦截、快照为空）；criterion 入参可选——若评价场景属于某个对比，服务端取该对比的 criterion 存入，否则存入参值。shots 为锚定图引用列表 [{label, ref}]（引用式锚定，与执行单 outputs 同口径，不存二进制），整表可为空；每条 label 与 ref 都必填，缺任一拒绝并点名第几条。",
    request: z.object({
      project_id: z.number().int().positive(),
      run_id: z.number().int().positive().nullable().optional(),
      scene_label: z.string(),
      apply_next: z.boolean().optional(),
      moment: z.string(),
      criterion: z.string().default(""),
      shots: z.array(shotSchema).default([]),
      score_visual: z.number().min(1).max(5).optional(),
      score_expression: z.number().min(1).max(5).optional(),
      score_engineering: z.number().min(1).max(5).optional(),
      problem: z.string().default(""),
      change_needed: z.string(),
      keep: z.string().default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      // 校验后的锚定图（供日志 refine 引用；fn 抛错时 refine 不执行）
      let shots: z.infer<typeof shotSchema>[] = [];
      return audited(
        ctx,
        {
          module: "review",
          action: "新增评价",
          targetType: "review",
          targetLabel: args.scene_label,
        },
        async () => {
          if (!args.scene_label.trim()) throw new Error("评价必须填写场景");
          const rated = [args.score_visual, args.score_expression, args.score_engineering].filter(v => v != null).length;
          if (rated && rated !== 3) throw new Error("请同时填写三项评分，或全部留空");
          if (rated && !args.problem.trim()) throw new Error("评价必须填写「问题在哪」");
          if (!args.change_needed.trim()) {
            throw new Error("评价必须填写「改什么」");
          }
          if (rated && !args.keep.trim()) throw new Error("评价必须填写「保留什么」");
          // 锚定图逐条校验：label 与 ref 都必填，缺任一拒绝并点名第几条缺哪项
          shots = args.shots.map((s, i) => {
            const label = s.label.trim();
            const ref = s.ref.trim();
            if (!label) {
              throw new Error(`锚定图第 ${i + 1} 条缺少标签（label），请补全或删除该行`);
            }
            if (!ref) {
              throw new Error(`锚定图第 ${i + 1} 条缺少引用路径（ref），请补全或删除该行`);
            }
            return { label, ref };
          });
          const db = ctx.db<typeof schema>();
          let runId: number | null = null;
          if (args.run_id != null) {
            const [run] = await db
              .select()
              .from(schema.runs)
              .where(eq(schema.runs.id, args.run_id))
              .limit(1);
            if (!run) throw new Error("关联的执行单不存在");
            if (run.projectId !== args.project_id) {
              throw new Error("关联的执行单不属于这个项目");
            }
            if (run.status !== "done") {
              throw new Error("只能关联已完成（done）的执行单");
            }
            runId = run.id;
          }
          // 时刻地址解析快照：可解析则存结论，不可解析不拦截保存（快照为空）
          let momentResolved = "";
          const momentExpr = args.moment.trim();
          if (momentExpr) {
            try {
              const [proj] = await db
                .select()
                .from(schema.projects)
                .where(eq(schema.projects.id, args.project_id))
                .limit(1);
              const fps = proj?.fps ?? 30;
              const formats = proj
                ? parseFormats(proj.formatsJson)
                : ["wide", "vertical"];
              const sceneRows = await ensureSceneSlugs(ctx, args.project_id);
              const resolved = resolveMomentAddress(
                buildResolveScenes(sceneRows, fps, formats),
                fps,
                momentExpr,
              );
              momentResolved = JSON.stringify(resolved);
            } catch {
              momentResolved = "";
            }
          }
          // criterion 取值：评价场景（按 slug 或标题匹配）属于某个对比时取该对比的
          // criterion（取包含该场景的最新一个对比）；否则用入参值（默认空，旧行为不变）
          let criterion = args.criterion;
          let nextSceneId: number | null = null;
          {
            const label = args.scene_label.trim();
            const projScenes = await db
              .select()
              .from(schema.scenes)
              .where(eq(schema.scenes.projectId, args.project_id));
            const matches = projScenes.filter(
              (s) => s.slug === label || s.title === label,
            );
            const [matched] = matches;
            if (args.apply_next) {
              if (!matched || matches.length !== 1) throw new Error("请指定唯一的场景编号，或取消带入下一单");
              if (momentExpr && parseMomentSnapshot(momentResolved)?.scene_slug !== matched.slug)
                throw new Error("时刻无法定位到该场景，请核对或留空");
              nextSceneId = matched.id;
            }
            if (matched) {
              const links = await db
                .select()
                .from(schema.comparisonScenes)
                .where(eq(schema.comparisonScenes.sceneId, matched.id))
                .orderBy(desc(schema.comparisonScenes.comparisonId));
              const firstLink = links[0];
              if (firstLink) {
                const [comp] = await db
                  .select()
                  .from(schema.comparisons)
                  .where(eq(schema.comparisons.id, firstLink.comparisonId))
                  .limit(1);
                if (comp) criterion = comp.criterion;
              }
            }
          }
          const [row] = await db
            .insert(schema.reviews)
            .values({
              projectId: args.project_id,
              runId,
              nextSceneId,
              sceneLabel: args.scene_label,
              moment: args.moment,
              momentResolved,
              criterion,
              shotsJson: JSON.stringify(shots),
              scoreVisual: args.score_visual ?? 0,
              scoreExpression: args.score_expression ?? 0,
              scoreEngineering: args.score_engineering ?? 0,
              problem: args.problem,
              changeNeeded: args.change_needed,
              keep: args.keep,
            })
            .returning({ id: schema.reviews.id });
          if (!row) throw new Error("createReview: insert returned no rows");
          ctx.invalidateQueries();
          return { id: row.id };
        },
        (r) => ({
          targetId: r.id,
          detail: `项目 #${args.project_id}；时刻 ${args.moment || "（未填）"}；评分 视觉 ${args.score_visual} / 表达 ${args.score_expression} / 工程 ${args.score_engineering}${args.run_id != null ? `；关联执行单 #${args.run_id}` : ""}${shots.length > 0 ? `；锚定图 ${shots.length} 条（${shots.map((s) => `${s.label}→${s.ref}`).join("、")}）` : ""}`,
        }),
      );
    },
  }),

  deleteReview: defineAction({
    description: "删除一条评价记录。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let label = "";
      return audited(
        ctx,
        {
          module: "review",
          action: "删除评价",
          targetType: "review",
          targetId: args.id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.reviews)
            .where(eq(schema.reviews.id, args.id))
            .limit(1);
          label = old?.sceneLabel ?? "";
          await db.delete(schema.reviews).where(eq(schema.reviews.id, args.id));
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ targetLabel: label }),
      );
    },
  }),

  resolveMoment: defineAction({
    readOnly: true,
    description:
      "解析一个时刻地址表达式（针对所选项目的规划数据）：支持 scene.event、scene.event±N 帧偏移、scene.mid/end/settled 保留名、f<帧> 全片帧、<秒>s 按项目 fps 换算、#<n> 按序号选场景；字面名优先于偏移读法，自定义标记与派生时刻同等可解析。返回命中场景、场景内帧、折算秒数、全片帧、最近的前一个命名事件与是否处于过渡中（某图层 In 与 Settled 之间）；失败抛中文错误并写清具体原因。",
    request: z.object({
      project_id: z.number().int().positive(),
      expr: z.string(),
    }),
    response: momentResolutionSchema,
    async handler(ctx, args): Promise<z.infer<typeof momentResolutionSchema>> {
      const db = ctx.db<typeof schema>();
      const [proj] = await db
        .select()
        .from(schema.projects)
        .where(eq(schema.projects.id, args.project_id))
        .limit(1);
      if (!proj) throw new Error(`项目 #${args.project_id} 不存在`);
      const formats = parseFormats(proj.formatsJson);
      const rows = await ensureSceneSlugs(ctx, args.project_id);
      return resolveMomentAddress(
        buildResolveScenes(rows, proj.fps, formats),
        proj.fps,
        args.expr,
      );
    },
  }),
} satisfies ActionsModule;

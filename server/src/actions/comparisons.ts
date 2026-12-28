// 由 server/src/actions.ts 原样迁出（拆分第 3 组，2026-11-22），逻辑未改。
import { asc, desc, eq, inArray } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import * as schema from "../schema";
import { audited } from "./lib/audit";
import { okResponse, parseShots, shotSchema } from "./lib/parse";

export const comparisonActions = {
  listComparisons: defineAction({
    readOnly: true,
    description:
      "列出全部对比（名称、评价标准 criterion、场景数、创建时间），按创建时间倒序。",
    request: z.object({}),
    response: z.object({
      comparisons: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          criterion: z.string(),
          scene_count: z.number(),
          created_at: z.string(),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.comparisons)
        .orderBy(desc(schema.comparisons.id));
      const links = await db.select().from(schema.comparisonScenes);
      const countById = new Map<number, number>();
      for (const l of links) {
        countById.set(l.comparisonId, (countById.get(l.comparisonId) ?? 0) + 1);
      }
      return {
        comparisons: rows.map((r) => ({
          id: r.id,
          name: r.name,
          criterion: r.criterion,
          scene_count: countById.get(r.id) ?? 0,
          created_at: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  getComparison: defineAction({
    readOnly: true,
    description:
      "读取一个对比的详情：其下场景按顺序逐个带出场景卡信息与最新评价摘要（场景标题、所属项目、时长秒数；最新评价的平均分、时间与其第一条锚定图 first_shot（无锚定图为 null），无评价为 null）。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({
      comparison: z
        .object({
          id: z.number(),
          name: z.string(),
          criterion: z.string(),
          created_at: z.string(),
        })
        .nullable(),
      scenes: z.array(
        z.object({
          link_id: z.number(),
          scene_id: z.number(),
          scene_title: z.string(),
          scene_slug: z.string(),
          project_id: z.number(),
          project_name: z.string(),
          dur_frames: z.number(),
          dur_seconds: z.number().nullable(),
          latest_review: z
            .object({
              id: z.number(),
              avg: z.number(),
              score_visual: z.number(),
              score_expression: z.number(),
              score_engineering: z.number(),
              first_shot: shotSchema.nullable(),
              created_at: z.string(),
            })
            .nullable(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [comp] = await db
        .select()
        .from(schema.comparisons)
        .where(eq(schema.comparisons.id, args.id))
        .limit(1);
      if (!comp) return { comparison: null, scenes: [] };
      const links = await db
        .select()
        .from(schema.comparisonScenes)
        .where(eq(schema.comparisonScenes.comparisonId, args.id))
        .orderBy(
          asc(schema.comparisonScenes.sortOrder),
          asc(schema.comparisonScenes.id),
        );
      const projectRows = await db.select().from(schema.projects);
      const projectById = new Map(projectRows.map((p) => [p.id, p]));
      const scenes: {
        link_id: number;
        scene_id: number;
        scene_title: string;
        scene_slug: string;
        project_id: number;
        project_name: string;
        dur_frames: number;
        dur_seconds: number | null;
        latest_review: {
          id: number;
          avg: number;
          score_visual: number;
          score_expression: number;
          score_engineering: number;
          first_shot: { label: string; ref: string } | null;
          created_at: string;
        } | null;
      }[] = [];
      for (const link of links) {
        const [sc] = await db
          .select()
          .from(schema.scenes)
          .where(eq(schema.scenes.id, link.sceneId))
          .limit(1);
        if (!sc) continue;
        const proj = projectById.get(sc.projectId);
        const fps = proj?.fps ?? 30;
        const reviewRows = await db
          .select()
          .from(schema.reviews)
          .where(eq(schema.reviews.projectId, sc.projectId))
          .orderBy(desc(schema.reviews.id));
        const latest =
          reviewRows.find(
            (r) => r.scoreVisual > 0 && (r.sceneLabel === sc.slug || r.sceneLabel === sc.title),
          ) ?? null;
        scenes.push({
          link_id: link.id,
          scene_id: sc.id,
          scene_title: sc.title,
          scene_slug: sc.slug,
          project_id: sc.projectId,
          project_name: proj?.name ?? "(已删除项目)",
          dur_frames: sc.durFrames,
          dur_seconds:
            sc.durFrames > 0 && fps > 0
              ? Math.round((sc.durFrames / fps) * 10) / 10
              : null,
          latest_review: latest
            ? {
                id: latest.id,
                avg:
                  Math.round(
                    ((latest.scoreVisual +
                      latest.scoreExpression +
                      latest.scoreEngineering) /
                      3) *
                      10,
                  ) / 10,
                score_visual: latest.scoreVisual,
                score_expression: latest.scoreExpression,
                score_engineering: latest.scoreEngineering,
                first_shot: parseShots(latest.shotsJson)[0] ?? null,
                created_at: latest.createdAt.toISOString(),
              }
            : null,
        });
      }
      return {
        comparison: {
          id: comp.id,
          name: comp.name,
          criterion: comp.criterion,
          created_at: comp.createdAt.toISOString(),
        },
        scenes,
      };
    },
  }),

  createComparison: defineAction({
    description:
      "新建一个对比：一组场景 id（可跨项目、可重复，顺序即列序）；name 留空自动生成「对比 N」；criterion 为可选的评价标准文本（服务端不做长度限制）。scene_ids 中的场景必须全部存在，否则拒绝并点名缺失的 id。经操作日志记录（模块 comparison）。",
    request: z.object({
      name: z.string().default(""),
      criterion: z.string().default(""),
      scene_ids: z.array(z.number().int().positive()),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      return audited(
        ctx,
        {
          module: "comparison",
          action: "新建对比",
          targetType: "comparison",
          targetLabel: args.name.trim(),
        },
        async () => {
          const db = ctx.db<typeof schema>();
          if (args.scene_ids.length > 0) {
            const existing = await db
              .select({ id: schema.scenes.id })
              .from(schema.scenes)
              .where(inArray(schema.scenes.id, [...new Set(args.scene_ids)]));
            const existingIds = new Set(existing.map((r) => r.id));
            const missing = [...new Set(args.scene_ids)].filter(
              (id) => !existingIds.has(id),
            );
            if (missing.length > 0) {
              throw new Error(
                `场景不存在，无法建对比：id ${missing.join("、")}`,
              );
            }
          }
          let name = args.name.trim();
          if (!name) {
            const all = await db.select({ id: schema.comparisons.id }).from(schema.comparisons);
            name = `对比 ${all.length + 1}`;
          }
          const [row] = await db
            .insert(schema.comparisons)
            .values({ name, criterion: args.criterion })
            .returning({ id: schema.comparisons.id });
          if (!row) throw new Error("createComparison: insert returned no rows");
          if (args.scene_ids.length > 0) {
            await db.insert(schema.comparisonScenes).values(
              args.scene_ids.map((sceneId, i) => ({
                comparisonId: row.id,
                sceneId,
                sortOrder: i,
              })),
            );
          }
          ctx.invalidateQueries();
          return { id: row.id };
        },
        (r) => ({
          targetId: r.id,
          detail: `场景 ${args.scene_ids.length} 个（id：${args.scene_ids.join("、") || "无"}）${args.criterion ? `；评价标准：${args.criterion}` : ""}`,
        }),
      );
    },
  }),

  addComparisonScene: defineAction({
    description:
      "往一个对比里追加一个场景（追加到末尾）；同一场景可重复加入。对比与场景都必须存在。经操作日志记录（模块 comparison）。",
    request: z.object({
      comparison_id: z.number().int().positive(),
      scene_id: z.number().int().positive(),
    }),
    response: z.object({ link_id: z.number() }),
    async handler(ctx, args) {
      let compName = "";
      let sceneLabel = "";
      return audited(
        ctx,
        {
          module: "comparison",
          action: "对比加入场景",
          targetType: "comparison",
          targetId: args.comparison_id,
        },
        async () => {
          const db = ctx.db<typeof schema>();
          const [comp] = await db
            .select()
            .from(schema.comparisons)
            .where(eq(schema.comparisons.id, args.comparison_id))
            .limit(1);
          if (!comp) throw new Error(`对比 #${args.comparison_id} 不存在`);
          compName = comp.name;
          const [sc] = await db
            .select()
            .from(schema.scenes)
            .where(eq(schema.scenes.id, args.scene_id))
            .limit(1);
          if (!sc) throw new Error(`场景 #${args.scene_id} 不存在`);
          sceneLabel = `${sc.title}（${sc.slug}）`;
          const links = await db
            .select()
            .from(schema.comparisonScenes)
            .where(eq(schema.comparisonScenes.comparisonId, args.comparison_id));
          const nextOrder =
            links.reduce((m, l) => Math.max(m, l.sortOrder), -1) + 1;
          const [row] = await db
            .insert(schema.comparisonScenes)
            .values({
              comparisonId: args.comparison_id,
              sceneId: args.scene_id,
              sortOrder: nextOrder,
            })
            .returning({ id: schema.comparisonScenes.id });
          if (!row) throw new Error("addComparisonScene: insert returned no rows");
          ctx.invalidateQueries();
          return { link_id: row.id };
        },
        (r) => ({
          targetLabel: compName,
          detail: `加入场景 ${sceneLabel}，关联 id ${r.link_id}`,
        }),
      );
    },
  }),

  removeComparisonScene: defineAction({
    description:
      "从对比中移除一个场景关联（按关联 id，只删关联行，不删场景本身）。经操作日志记录（模块 comparison）。",
    request: z.object({ link_id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let detail = "";
      return audited(
        ctx,
        {
          module: "comparison",
          action: "对比移除场景",
          targetType: "comparison_scene",
          targetId: args.link_id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [link] = await db
            .select()
            .from(schema.comparisonScenes)
            .where(eq(schema.comparisonScenes.id, args.link_id))
            .limit(1);
          if (!link) throw new Error(`对比场景关联 #${args.link_id} 不存在`);
          detail = `对比 #${link.comparisonId} 移除场景 #${link.sceneId}`;
          await db
            .delete(schema.comparisonScenes)
            .where(eq(schema.comparisonScenes.id, args.link_id));
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ detail }),
      );
    },
  }),

  deleteComparison: defineAction({
    description:
      "删除一个对比及其全部场景关联（不删场景本身）。经操作日志记录（模块 comparison）。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let label = "";
      return audited(
        ctx,
        {
          module: "comparison",
          action: "删除对比",
          targetType: "comparison",
          targetId: args.id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.comparisons)
            .where(eq(schema.comparisons.id, args.id))
            .limit(1);
          label = old?.name ?? "";
          await db.batch([
            db
              .delete(schema.comparisonScenes)
              .where(eq(schema.comparisonScenes.comparisonId, args.id)),
            db
              .delete(schema.comparisons)
              .where(eq(schema.comparisons.id, args.id)),
          ]);
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ targetLabel: label }),
      );
    },
  }),
} satisfies ActionsModule;

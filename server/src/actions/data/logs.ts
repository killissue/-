// 由 server/src/actions.ts 原样迁出（拆分第 8 组，2026-11-22），逻辑未改。
import { asc, desc } from "drizzle-orm";
import { defineAction, z } from "../../../../runtime/actions";
import * as schema from "../../schema";
import { getLogCap, logOp } from "../lib/audit";
import { clampLogCap, LOG_CAP_DEFAULT, LOG_CAP_MAX, LOG_CAP_MIN } from "../../../../shared/log-cap";
import { okResponse } from "../lib/parse";

export const logsDataActions = {
  listLogs: defineAction({
    readOnly: true,
    description:
      "列出操作日志（时间倒序）：可按模块键、结果（success/rejected/failed）、关键词（动作/对象/详情）筛选；返回总数与各结果计数、当前日志上限。将 next_before_id 传给 before_id 可继续读取更早记录。日志模块自身的查询/导出/清空不入日志。",
    request: z.object({
      module: z.string().default(""),
      result: z.enum(["success", "rejected", "failed", ""]).default(""),
      query: z.string().default(""),
      before_id: z.number().int().positive().optional(),
      limit: z.number().int().min(1).max(500).default(200),
    }),
    response: z.object({
      total: z.number(),
      counts: z.object({
        success: z.number(),
        rejected: z.number(),
        failed: z.number(),
      }),
      cap: z.number(),
      next_before_id: z.number().optional(),
      logs: z.array(
        z.object({
          id: z.number(),
          module: z.string(),
          action: z.string(),
          target_type: z.string(),
          target_id: z.number().nullable(),
          target_label: z.string(),
          result: z.enum(["success", "rejected", "failed"]),
          detail: z.string(),
          created_at: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const all = await db
        .select()
        .from(schema.opLogs)
        .orderBy(desc(schema.opLogs.id));
      const counts = {
        success: all.filter((l) => l.result === "success").length,
        rejected: all.filter((l) => l.result === "rejected").length,
        failed: all.filter((l) => l.result === "failed").length,
      };
      const q = args.query.trim().toLowerCase();
      const filtered = all.filter((l) => {
        if (args.module && l.module !== args.module) return false;
        if (args.result && l.result !== args.result) return false;
        if (
          q &&
          ![l.action, l.targetLabel, l.detail, l.module]
            .join(" ")
            .toLowerCase()
            .includes(q)
        ) {
          return false;
        }
        return true;
      });
      const before = args.before_id;
      const remaining = before === undefined ? filtered : filtered.filter(l => l.id < before);
      const page = remaining.slice(0, args.limit);
      return {
        total: filtered.length,
        ...(remaining.length > page.length && { next_before_id: page.at(-1)!.id }),
        counts,
        cap: await getLogCap(ctx),
        logs: page.map((l) => ({
          id: l.id,
          module: l.module,
          action: l.action,
          target_type: l.targetType,
          target_id: l.targetId,
          target_label: l.targetLabel,
          result: l.result,
          detail: l.detail,
          created_at: l.createdAt.toISOString(),
        })),
      };
    },
  }),

  exportLogs: defineAction({
    description:
      "按与列表相同的筛选（模块/结果/关键词）导出操作日志 JSON（全量匹配，不分页），供维护排障归档。本动作自身不入日志，导出条数与列表计数一致。",
    request: z.object({
      module: z.string().default(""),
      result: z.enum(["success", "rejected", "failed", ""]).default(""),
      query: z.string().default(""),
    }),
    response: z.object({ json: z.string(), count: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const all = await db
        .select()
        .from(schema.opLogs)
        .orderBy(asc(schema.opLogs.id));
      const q = args.query.trim().toLowerCase();
      const filtered = all.filter((l) => {
        if (args.module && l.module !== args.module) return false;
        if (args.result && l.result !== args.result) return false;
        if (
          q &&
          ![l.action, l.targetLabel, l.detail, l.module]
            .join(" ")
            .toLowerCase()
            .includes(q)
        ) {
          return false;
        }
        return true;
      });
      const payload = {
        format: "creative-harness/op-logs@1",
        exported_at: new Date().toISOString(),
        filters: { module: args.module, result: args.result, query: args.query },
        count: filtered.length,
        logs: filtered.map((l) => ({
          id: l.id,
          module: l.module,
          action: l.action,
          target_type: l.targetType,
          target_id: l.targetId,
          target_label: l.targetLabel,
          result: l.result,
          detail: l.detail,
          created_at: l.createdAt.toISOString(),
        })),
      };
      return { json: JSON.stringify(payload, null, 2), count: filtered.length };
    },
  }),

  clearLogs: defineAction({
    description:
      "清空全部操作日志（界面二次确认后调用）。清空动作本身不入日志，清空后计数归零。",
    request: z.object({}),
    response: okResponse,
    async handler(ctx): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.opLogs);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setLogCap: defineAction({
    description:
      `设置操作日志滚动保留上限（${LOG_CAP_MIN}–${LOG_CAP_MAX}，默认 ${LOG_CAP_DEFAULT}）。保存后立即删除超限的最早记录，并记一条日志。`,
    request: z.object({ cap: z.number().int() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const cap = clampLogCap(args.cap);
      const old = await getLogCap(ctx);
      const db = ctx.db<typeof schema>();
      await db
        .insert(schema.settings)
        .values({ key: "log_cap", value: String(cap) })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value: String(cap) },
        });
      await logOp(
        ctx,
        {
          module: "log",
          action: "设置日志上限",
          targetType: "log",
          detail: `滚动保留上限：${old} → ${cap} 条`,
        },
        "success",
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
};

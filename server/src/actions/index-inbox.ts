// 由 server/src/actions.ts 原样迁出（拆分第 7 组，2026-11-22），逻辑未改。
import { asc, eq, inArray, sql } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import * as schema from "../schema";
import { capabilityNameBySlug } from "./lib/capability";
import { sha256Hex, stableStringify } from "./lib/hash";
import { annotationOut, annotationOutSchema, commentOut } from "./lib/run";

export const inboxActions = {
  getReviewInbox: defineAction({
    description: "快速读取新增或变化的批注，不加载全局地图、能力全文或任务包。cursor 按执行单隔离；检测要求改版、讨论追加和状态变化。只确认本次实际返回的条目，分页不会漏读。默认略过从未读过的已解决历史；每条只带最近 3 条讨论，其余数量明确提示。",
    request: z.object({
      run_id: z.number().int().positive().optional(),
      cursor: z.object({ run_id: z.number().int().positive().nullable(), entries: z.record(z.string().regex(/^[1-9]\d*$/), z.string().length(64)) }).nullable().default(null),
      limit: z.number().int().min(1).max(100).default(20),
      include_resolved: z.boolean().default(false),
    }),
    response: z.object({
      items: z.array(z.object({ change: z.enum(["new", "updated"]), project_name: z.string(), run_title: z.string(), annotation: annotationOutSchema, comment_count: z.number(), omitted_comments: z.number() })),
      cursor: z.object({ run_id: z.number().nullable(), entries: z.record(z.string(), z.string()) }),
      removed_ids: z.array(z.number()), has_more: z.boolean(), changed_count: z.number(),
      counts: z.object({ open: z.number(), addressed: z.number(), resolved: z.number() }), query_ms: z.number(),
    }),
    async handler(ctx, args) {
      const began = performance.now();
      const scope = args.run_id ?? null;
      if (args.cursor && args.cursor.run_id !== scope) throw new Error("批注游标的执行单范围不匹配，请使用对应范围的游标或从空游标开始");
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.annotations).where(args.run_id ? eq(schema.annotations.runId, args.run_id) : undefined).orderBy(asc(schema.annotations.id));
      const heads = rows.length ? await db.select({ annotationId: schema.annotationComments.annotationId, lastId: sql<number>`max(${schema.annotationComments.id})`, count: sql<number>`count(*)` }).from(schema.annotationComments).innerJoin(schema.annotations, eq(schema.annotationComments.annotationId, schema.annotations.id)).where(args.run_id ? eq(schema.annotations.runId, args.run_id) : undefined).groupBy(schema.annotationComments.annotationId) : [];
      const headById = new Map(heads.map(head => [head.annotationId, head]));
      const known = args.cursor?.entries ?? {};
      const entries = { ...known };
      const ids = new Set(rows.map(row => String(row.id)));
      const removed = Object.keys(known).filter(id => !ids.has(id)).map(Number);
      for (const id of removed) delete entries[String(id)];
      const changes = rows.flatMap(row => {
        const head = headById.get(row.id);
        const token = sha256Hex(stableStringify([row.reqVersion, row.handledReqVersion, row.status, row.text, row.prompt, row.anchorJson, row.batchId, head?.lastId ?? 0, head?.count ?? 0]));
        if (known[String(row.id)] === token) return [];
        if (row.status === "resolved" && !args.include_resolved && !Object.hasOwn(known, String(row.id))) return [];
        return [{ row, token }];
      });
      const selected = changes.slice(0, args.limit);
      const selectedIds = selected.map(item => item.row.id);
      const comments = selectedIds.length ? await db.select().from(schema.annotationComments).where(inArray(schema.annotationComments.annotationId, selectedIds)).orderBy(asc(schema.annotationComments.id)) : [];
      const runIds = [...new Set(selected.map(item => item.row.runId))];
      const projectIds = [...new Set(selected.map(item => item.row.projectId))];
      const runNames = runIds.length ? await db.select({ id: schema.runs.id, title: schema.runs.title }).from(schema.runs).where(inArray(schema.runs.id, runIds)) : [];
      const projectNames = projectIds.length ? await db.select({ id: schema.projects.id, name: schema.projects.name }).from(schema.projects).where(inArray(schema.projects.id, projectIds)) : [];
      const skills = selected.some(item => item.row.skillId) ? await capabilityNameBySlug(ctx) : new Map<string, string>();
      const items = selected.map(({ row, token }) => {
        const thread = comments.filter(comment => comment.annotationId === row.id);
        const recent = thread.slice(-3);
        entries[String(row.id)] = token;
        return { change: Object.hasOwn(known, String(row.id)) ? "updated" as const : "new" as const,
          project_name: projectNames.find(project => project.id === row.projectId)?.name ?? "",
          run_title: runNames.find(run => run.id === row.runId)?.title ?? "",
          annotation: annotationOut(row, skills.get(row.skillId) ?? null, recent.map(commentOut)), comment_count: thread.length, omitted_comments: thread.length - recent.length };
      });
      return { items, cursor: { run_id: scope, entries }, removed_ids: removed, has_more: changes.length > selected.length, changed_count: changes.length,
        counts: { open: rows.filter(row => row.status === "open").length, addressed: rows.filter(row => row.status === "addressed").length, resolved: rows.filter(row => row.status === "resolved").length }, query_ms: Math.round((performance.now() - began) * 100) / 100 };
    },
  }),
} satisfies ActionsModule;

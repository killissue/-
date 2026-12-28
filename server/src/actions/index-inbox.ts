// 由 server/src/actions.ts 原样迁出（拆分第 7 组，2026-11-22），逻辑未改。
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { goalSummary, parseRunSteps } from "../../../shared/execution";
import { humanTaskSchema, type HumanTask } from "../../../shared/human-tasks";
import * as schema from "../schema";
import { capabilityNameBySlug } from "./lib/capability";
import { sha256Hex, stableStringify } from "./lib/hash";
import { annotationBlocking, annotationOut, annotationOutSchema, commentOut, parseRunBatches } from "./lib/run";
import { compareProcessingPriority } from "../../../shared/processing-priority";

export const humanTaskActions = {
  listHumanTasks: defineAction({
    readOnly: true,
    description: "全局人工待办只读摘要：等待人工的小目标、新交付审片、待确认批注回应，以及执行单的意图、受控修改和入库审批；不读取任务包全文。",
    request: z.object({}),
    response: z.object({ tasks: z.array(humanTaskSchema) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const r = schema.runs;
      const a = schema.annotations;
      const i = schema.intentContracts;
      const c = schema.changeRequests;
      const p = schema.capabilityProposals;
      // Retain lightweight run identities for approvals, but do not load terminal goal
      // histories or older review batches. For a malformed legacy final entry, keep the
      // existing parser's fallback to the last valid batch instead of guessing.
      const waitingSteps = sql<string>`CASE WHEN ${r.status} IN ('claimed', 'running')
        AND instr(${r.stepsJson}, '"waiting"') > 0 THEN ${r.stepsJson} ELSE '[]' END`;
      const latestBatch = sql<string>`CASE WHEN ${r.status} IN ('claimed', 'running', 'done')
        AND json_valid(${r.batchesJson}) THEN
          CASE WHEN json_type(${r.batchesJson}, '$[#-1].id') = 'text'
            THEN json_array(json_extract(${r.batchesJson}, '$[#-1]'))
            ELSE ${r.batchesJson} END ELSE '[]' END`;
      const [runs, annotations, intents, changes, proposals] = await Promise.all([
        db.select({ id: r.id, projectId: r.projectId, title: r.title, status: r.status, steps: waitingSteps, batches: latestBatch, created: r.createdAt }).from(r).orderBy(desc(r.id)),
        db.select({ id: a.id, runId: a.runId, text: a.text, at: a.addressedAt, version: a.reqVersion }).from(a)
          .where(and(eq(a.status, "addressed"), eq(a.handledReqVersion, a.reqVersion))),
        db.select({ id: i.id, projectId: i.projectId, title: i.target, at: i.updatedAt }).from(i).where(eq(i.status, "proposed")),
        db.select({ id: c.id, runId: c.runId, at: c.updatedAt }).from(c).where(eq(c.status, "needs_approval")),
        db.select({ id: p.id, runId: p.runId, at: p.updatedAt }).from(p).where(eq(p.status, "proposed")),
      ]);
      const tasks: HumanTask[] = [];
      const byRun = new Map(runs.map(run => [run.id, run]));
      const byProject = new Map<number, typeof runs[number]>();
      const add = (run: typeof runs[number], task: Omit<HumanTask, "run_id" | "run_title">) =>
        tasks.push({ ...task, run_id: run.id, run_title: run.title.slice(0, 120) });
      for (const run of runs) {
        if (!byProject.has(run.projectId)) byProject.set(run.projectId, run);
        const active = run.status === "claimed" || run.status === "running";
        const waiting = active ? goalSummary(parseRunSteps(run.steps)).leaves.filter(step => step.status === "waiting") : [];
        for (const step of waiting) {
          // 备注/心跳不是新待办。连续 waiting 使用这一轮首次进入 waiting 的时间。
          let first = step.updates.length;
          while (first > 0 && step.updates[first - 1]?.status === "waiting") first--;
          const at = step.updates[first]?.at ?? step.updated_at ?? run.created.toISOString();
          add(run, { id: `step:${run.id}:${step.key}:${at}`, kind: "step", title: step.title, detail: step.note.slice(0, 140), step_key: step.key, at });
        }
        const batch = active || run.status === "done" ? parseRunBatches(run.batches).at(-1) : undefined;
        if (batch && !batch.reviewed_at && batch.outputs.length) add(run, {
          id: `batch:${run.id}:${batch.id}`, kind: "batch", title: "新交付批次待审片",
          detail: batch.note.slice(0, 140), batch_id: batch.id, at: batch.at,
        });
      }
      for (const item of annotations) {
        const run = byRun.get(item.runId);
        if (run) add(run, { id: `annotation:${item.id}:${item.version}:${item.at?.getTime() ?? 0}`, kind: "annotation", title: "批注回应待确认",
          detail: item.text.slice(0, 140), annotation_id: item.id, at: (item.at ?? run.created).toISOString() });
      }
      for (const item of intents) {
        const run = byProject.get(item.projectId);
        if (run) add(run, { id: `intent:${item.id}`, kind: "intent", title: "意图契约待确认", detail: item.title.slice(0, 140), at: item.at });
      }
      for (const item of changes) {
        const run = item.runId === null ? undefined : byRun.get(item.runId);
        if (run) add(run, { id: `change:${item.id}`, kind: "intent", title: `修改方案 #${item.id} 待批准`, at: item.at });
      }
      for (const item of proposals) {
        const run = byRun.get(item.runId);
        if (run) add(run, { id: `proposal:${item.id}`, kind: "proposal", title: `能力入库建议 #${item.id} 待确认`, at: item.at });
      }
      return { tasks: tasks.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)) };
    },
  }),
} satisfies ActionsModule;

export const inboxActions = {
  getReviewInbox: defineAction({
    readOnly: true,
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
      changes.sort((left, right) => compareProcessingPriority(
        { stage: "annotation", blocking: annotationBlocking(left.row) },
        { stage: "annotation", blocking: annotationBlocking(right.row) },
      ));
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

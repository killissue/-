import { makeChainSummary } from "../lib/creative-chain";
import { resolveSelectedStyle, selectedStyleSchema } from "../lib/style-tree";
import { keywordHints, keywordHintReceipt, keywordHintRequest } from "../lib/keyword-bridge";
import { incrementalPush, readDeliveredRefs, recommend, rememberPush } from "../lib/resource-push";
import { resourcePushSchema } from "../../../../shared/execution";
import { prepareStoryboard, insertStoryboard } from "../storyboard";
import { batchCloseout, requireReviewedBatch } from "../../../../shared/run-closeout";
import { requireRunAcceptance } from "../lib/run-acceptance";
// 由 server/src/actions.ts 原样迁出（拆分第 5 组，2026-11-22），逻辑未改。
import { and, eq } from "drizzle-orm";
import { defineAction, z } from "../../../../runtime/actions";
import { effectiveStepStatus, parseRunSteps, runStepsSchema } from "../../../../shared/execution";
import { requireRenderReceipt } from "../lib/render-relations";
import * as schema from "../../schema";
import { audited, truncVal } from "../lib/audit";
import { asRecord, okResponse } from "../lib/parse";
import { annotationBlocking, annotationStaleHandled, getRunRow, parseRunBatches, runProgressQueries, snapshotInfo } from "../lib/run";

import { frozenChecks, requireSelfCheck } from "../lib/self-check";
import { chainSummaryReceipt, keywordGoal, promoteClaimedRun, runIdFields, validRunId } from "./shared";

export const lifecycleRunActions = {
  claimRun: defineAction({
    description:
      "领取执行单，填 run_id 或旧字段 id，必填 claimed_by（领取方）。自动记录领取时间，返回 resource_push 资源建议与本地 candidate_keywords 词表；keyword_hints=false 关闭，known_revision 可略去未变词表。只能从「待领取」推进。",
    request: z.object({
      ...runIdFields,
      claimed_by: z.string({error:"claimed_by 必须填写领取方名称"}),
      keyword_hints:keywordHintRequest,
    }).superRefine(validRunId),
    response: okResponse.extend({resource_push:resourcePushSchema,...keywordHintReceipt,chain:chainSummaryReceipt,selected_style:selectedStyleSchema.optional()}),
    async handler(ctx, args) {
      const runId=args.id??args.run_id!;
      let runTitle = "";
      return audited(
        ctx,
        {
          module: "run",
          action: "领取执行单",
          targetType: "run",
          targetId: runId,
        },
        async () => {
          if (!args.claimed_by.trim()) {
            throw new Error("领取执行单必须填写领取方 claimed_by");
          }
          const row = await getRunRow(ctx, runId);
          runTitle = row.title;
          if (row.status !== "pending") {
            throw new Error(
              `执行单当前状态是「${row.status}」，只有待领取的执行单可以领取`,
            );
          }
          const db = ctx.db<typeof schema>();
          await db
            .update(schema.runs)
            .set({
              status: "claimed",
              claimedBy: args.claimed_by.trim(),
              claimedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(schema.runs.id, runId));
          ctx.invalidateQueries();
          const steps = parseRunSteps(row.stepsJson);
          const next = steps.find(s=>s.status==="pending" && !steps.some(child=>child.parent_key===s.key));
          const delivered = readDeliveredRefs(ctx, runId, row.stepsJson);
          const pushed = incrementalPush(recommend(ctx,row.projectId,row.taskPackJson,next), delivered);
          if (next && pushed.length) {
            next.resource_push = [...(next.resource_push ?? []), ...pushed].slice(0, 3);
            await db.update(schema.runs).set({ stepsJson: JSON.stringify(steps), updatedAt: new Date() }).where(eq(schema.runs.id, runId));
          }
          rememberPush(ctx, runId, delivered, pushed);
          let goal=row.title;
          try{goal=keywordGoal(JSON.parse(row.taskPackJson),row.title);}catch{/* legacy invalid pack does not block advisory hint */}
          let selectedStyle;
          try{const pack=JSON.parse(row.taskPackJson);
            selectedStyle=pack?.selected_style??resolveSelectedStyle(ctx,pack?.diffusion?.fields?.style?.ref);
          }catch{/* 旧任务包损坏不拦领取 */}
          return { ok: true as const, ...(selectedStyle&&{selected_style:selectedStyle}), resource_push:pushed,
            ...await keywordHints(ctx,row.projectId,[goal,next?.title].filter(Boolean).join(" "),args.keyword_hints),
            chain:makeChainSummary({...row,status:"claimed"}) };
        },
        () => ({
          targetLabel: runTitle,
          detail: `状态：待领取 → 已领取；领取方：${truncVal(args.claimed_by.trim())}`,
        }),
      );
    },
  }),

  startRun: defineAction({
    description: "开始执行一张已领取的执行单，填 run_id 或旧字段 id，自动记录开始时间。只能从「已领取」推进。",
    request: z.object(runIdFields).superRefine(validRunId),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const runId=args.id??args.run_id!;
      return audited(
        ctx,
        {
          module: "run",
          action: "开始执行",
          targetType: "run",
          targetId: runId,
          detail: "状态：已领取 → 执行中",
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const row = await getRunRow(ctx, runId);
          if (row.status !== "claimed") {
            throw new Error(
              `执行单当前状态是「${row.status}」，只有已领取的执行单可以开始`,
            );
          }
          const db = ctx.db<typeof schema>();
          await db
            .update(schema.runs)
            .set({ status: "running", startedAt: new Date(), updatedAt: new Date() })
            .where(eq(schema.runs.id, runId));
          ctx.invalidateQueries();
          return { ok: true };
        },
      );
    },
  }),

  completeRun: defineAction({
    description:
      "填 run_id 或旧字段 id。开启 require_batch_review 时须先验收最新批次。完成一张执行中的执行单并回写收据：摘要可由系统生成；省略产物和结果时只复用最新批次中有依据的记录；产物至少一项且须与最新批次匹配。check_results 必须逐项覆盖任务包快照里的全部 checks 且每项有 result（pass/fail），缺任何一项拒绝并指明缺项；失败或最新批次缺少通过证据时拒绝结单；另有协同批注闭环校验——本单存在 blocking 的未处理批注时禁止完成并点名条数（实时批注 open 恒阻断；预置批注带 prompt 的指令型 open 阻断、仅带 skillId 的强调型 open 不阻断），addressed 未 resolved 不拦；再加要求版本不变式：addressed/resolved 但 handled_req_version < req_version（处理针对旧版本要求）的批注同样阻断并点名 id 与当前 req_version。自动记录完成时间。",
    request: z.object({
      ...runIdFields,
      summary: z.string().optional(),
      from_batch_id: z.string().min(1).optional(),
      outputs: z.array(
        z.object({ label: z.string({error:"outputs 每项必须包含 label（给人看的名称）"}).min(1).describe("产物名称，必填"), ref: z.string().min(1).describe("产物引用，必填") }),
      ).optional(),
      check_results: z.array(
        z.object({
          check: z.string().min(1),
          result: z.enum(["pass", "fail"]),
          note: z.string(),
        }),
      ).optional(),
    }).superRefine(validRunId),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const runId=args.id??args.run_id!;
      let runTitle = "";
      let completed: { summary: string; outputsCount: number; pass: number; count: number; review: string };
      return audited(
        ctx,
        {
          module: "run",
          action: "完成执行单",
          targetType: "run",
          targetId: runId,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          let row = await getRunRow(ctx, runId);
          runTitle = row.title;
          if (row.status === "claimed") row = (await promoteClaimedRun(ctx, row)).row;
          if (row.status !== "running") {
            throw new Error(
              `执行单当前状态是「${row.status}」，只有执行中的执行单可以完成`,
            );
          }
          const finalBatch = parseRunBatches(row.batchesJson).at(-1);
          if (args.from_batch_id && args.from_batch_id !== finalBatch?.id) {
            throw new Error("最新批次已变，请刷新后重新结单");
          }
          requireReviewedBatch(asRecord(JSON.parse(row.taskPackJson))?.require_batch_review === true, finalBatch);
          const required = snapshotInfo(row.taskPackJson).checks;
          const reusable = batchCloseout(finalBatch, required);
          const outputs = args.outputs ?? reusable.outputs;
          const checkResults = args.check_results ?? reusable.check_results;
          if (outputs.length === 0) throw new Error("完成执行单必须至少回写一项产物 outputs");
          const pass = checkResults.filter(c => c.result === "pass").length;
          const summary = args.summary?.trim()
            || `交付 ${outputs.length} 项产物；${checkResults.length ? `检查 ${pass}/${checkResults.length} 项通过` : "无额外检查项"}。`;
          if (frozenChecks(row.taskPackJson)) {
            const latest = parseRunBatches(row.batchesJson).filter(batch=>batch.full_timeline).at(-1);
            const checked = latest?.outputs.filter(output=>/\.mp4$/i.test(output.ref)) ?? [];
            const final = outputs.filter(output=>/\.(mp4|mov|webm|mkv|avi|m4v|ogv)$/i.test(output.ref));
            if(checked.length!==1 || final.length!==1 || checked[0]!.ref!==final[0]!.ref)
              throw Error("自检单必须先登记已完成复测的整片批次");
            await requireSelfCheck(ctx,runId,row.taskPackJson,final[0]!.ref);
          }
          const renderedRelations=await requireRenderReceipt(ctx,row.taskPackJson,row.id,outputs.map(o=>o.ref));
          const goals = parseRunSteps(row.stepsJson);
          const unfinished = goals.filter(step => !goals.some(child => child.parent_key === step.key) && effectiveStepStatus(step, goals) !== "completed");
          if (unfinished.length) throw new Error(`完成被拒：还有 ${unfinished.length} 个小目标未完成：${unfinished.map(step => step.title).join("、")}`);
          const covered = new Set(checkResults.map((c) => c.check));
          const missing = required.filter((c) => !covered.has(c));
          if (missing.length > 0) {
            throw new Error(
              `完成被拒：check_results 缺少 ${missing.length} 项验收结果：${missing.join("；")}`,
            );
          }
          // 协同批注闭环：还有 blocking 的未处理批注时禁止完成——AI 必须先追加重渲批次回应；
          // blocking 口径：实时批注 open 恒阻断；预置批注带 prompt（指令）open 阻断、仅带 skillId（强调）open 不阻断；
          // addressed（已重渲待人确认）不拦，那是等人的确认，不该卡住交付
          const db = ctx.db<typeof schema>();
          const openAnns = await db
            .select()
            .from(schema.annotations)
            .where(eq(schema.annotations.runId, runId));
          const staleList = openAnns.filter((a) => annotationStaleHandled(a));
          const openList = openAnns.filter(
            (a) => a.status === "open" && annotationBlocking(a),
          );
          if (staleList.length > 0) {
            throw new Error(
              `完成被拒：本执行单还有 ${staleList.length} 条批注的处理已过期（针对旧版本要求）：${staleList.map((a) => `#${a.id}（当前要求 v${a.reqVersion}，已处理 v${a.handledReqVersion}）`).join("；")}。要求已改版，旧版本的回应/确认不算数，请按当前版本重新处理`,
            );
          }
          if (openList.length > 0) {
            throw new Error(
              `完成被拒：本执行单还有 ${openList.length} 条未处理批注（blocking）：${openList.map((a) => `#${a.id}「${(a.text || a.prompt).slice(0, 30)}」（要求 v${a.reqVersion}）`).join("；")}。请先追加批次回应这些批注（responds_to），或由批注人确认后再完成`,
            );
          }
          if(renderedRelations&&!finalBatch?.full_timeline)throw Error("完成被拒：编导关系回执必须与冻结全片批次一起提交");
          await requireRunAcceptance(ctx,row,finalBatch,checkResults,outputs);
          const board=await prepareStoryboard(ctx,row,outputs,true);
          const review = finalBatch ? `${finalBatch.id} · ${finalBatch.reviewed_at ? "用户已验收" : "用户未验收"}` : "无交付批次";
          completed = { summary, outputsCount: outputs.length, pass, count: checkResults.length, review };
          db.transaction(tx => {
            const current = tx.select().from(schema.runs).where(eq(schema.runs.id, runId)).get();
            if (!current || current.status !== "running" || current.batchesJson !== row.batchesJson
              || current.taskPackJson !== row.taskPackJson || current.stepsJson !== row.stepsJson) {
              throw new Error("执行单或批次已变，请刷新后重新结单");
            }
            const notes = tx.select().from(schema.annotations).where(eq(schema.annotations.runId, runId)).all();
            if (notes.some(note => annotationStaleHandled(note) || (note.status === "open" && annotationBlocking(note)))) {
              throw new Error("结单期间出现待处理批注，请先复核");
            }
            insertStoryboard(tx,row.projectId,board);
            tx.update(schema.runs).set({
              status: "done",
              summary,
              outputsJson: JSON.stringify(outputs),
              checkResultsJson: JSON.stringify(checkResults),
              finishedAt: new Date(),
              updatedAt: new Date(),
            }).where(eq(schema.runs.id, runId)).run();
          });
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => {
          const { summary, outputsCount, pass, count, review } = completed;
          return {
            targetLabel: runTitle,
            detail: `状态：执行中 → 已完成；产物 ${outputsCount} 项；检查 ${count} 项（通过 ${pass} / 未通过 ${count - pass}）；${review}；摘要：${truncVal(summary)}`,
          };
        },
      );
    },
  }),

  failRun: defineAction({
    description:
      "把一张执行中的执行单标记为失败：失败原因必填，自动记录结束时间。只能从「执行中」推进。",
    request: z.object({
      id: z.number().int().positive(),
      failure_reason: z.string(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let runTitle = "";
      return audited(
        ctx,
        {
          module: "run",
          action: "标记执行单失败",
          targetType: "run",
          targetId: args.id,
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          if (!args.failure_reason.trim()) {
            throw new Error("标记失败必须填写失败原因 failureReason");
          }
          const row = await getRunRow(ctx, args.id);
          runTitle = row.title;
          if (row.status !== "running") {
            throw new Error(
              `执行单当前状态是「${row.status}」，只有执行中的执行单可以标记失败`,
            );
          }
          const db = ctx.db<typeof schema>();
          await db
            .update(schema.runs)
            .set({
              status: "failed",
              failureReason: args.failure_reason.trim(),
              finishedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(schema.runs.id, args.id));
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({
          targetLabel: runTitle,
          detail: `状态：执行中 → 失败；失败原因：${truncVal(args.failure_reason.trim())}`,
        }),
      );
    },
  }),

  handoffRun: defineAction({
    description: "把已领取或执行中的任务交给新执行者。需要当前领取记录与理由；若旧执行进程已经停止，可明确暂停活动目标并保留现场。",
    request: z.object({
      run_id: z.number().int().positive(), expected_claimed_by: z.string().min(1),
      expected_claimed_at: z.iso.datetime(), claimed_by: z.string().trim().min(1).max(120),
      reason: z.string().trim().min(1).max(500), interrupt_running: z.boolean().default(false),
    }),
    response: z.object({ claimed_by: z.string(), claimed_at: z.iso.datetime() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "run", action: "移交执行单", targetType: "run", targetId: args.run_id }, async () => {
        const run = await getRunRow(ctx, args.run_id);
        if (run.status !== "claimed" && run.status !== "running") throw new Error("只能移交在制执行单");
        if (run.claimedBy !== args.expected_claimed_by || run.claimedAt?.toISOString() !== args.expected_claimed_at)
          throw new Error("领取记录已变化，请刷新后再移交");
        if (run.claimedBy === args.claimed_by) throw new Error("请填写不同的新执行者");
        const db = ctx.db<typeof schema>();
        const activeChanges = await db.select({ id: schema.changeRequests.id }).from(schema.changeRequests)
          .where(and(eq(schema.changeRequests.runId, run.id), eq(schema.changeRequests.status, "planned")));
        if (activeChanges.length) throw new Error("受控修改尚未回报结果，请先处理再移交");
        const steps = parseRunSteps(run.stepsJson);
        const active = steps.find(step => step.status === "running");
        if (active && !args.interrupt_running) throw new Error("还有小目标在执行；请先暂停，或确认旧进程已停止后接管");
        const now = new Date(Math.max(Date.now(), Date.parse(args.expected_claimed_at) + 1));
        if (active) {
          active.status = "waiting";
          active.note = `接管暂停 · ${args.reason}`;
          active.updated_at = now.toISOString();
          active.updates.push({ at: active.updated_at, status: "waiting", tool: active.tool, note: active.note, evidence: active.evidence });
          if (active.updates.length > 500) { active.updates.shift(); active.omitted_updates++; }
        }
        await db.update(schema.runs).set({
          claimedBy: args.claimed_by, claimedAt: now, updatedAt: now,
          ...(active ? {stepsJson: JSON.stringify(runStepsSchema.parse(steps))} : {}),
        }).where(eq(schema.runs.id, run.id));
        ctx.invalidateQueries(runProgressQueries);
        return { claimed_by: args.claimed_by, claimed_at: now.toISOString() };
      }, () => ({ detail: `${args.expected_claimed_by} → ${args.claimed_by}；${args.reason}` }));
    },
  }),

  deleteRun: defineAction({
    description: "删除一张执行单（关联它的评价会解除关联、保留评价本身）。",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      let label = "";
      return audited(
        ctx,
        {
          module: "run",
          action: "删除执行单",
          targetType: "run",
          targetId: args.id,
          detail: "关联评价解除关联、保留评价本身",
        },
        async (): Promise<z.infer<typeof okResponse>> => {
          const db = ctx.db<typeof schema>();
          const [old] = await db
            .select()
            .from(schema.runs)
            .where(eq(schema.runs.id, args.id))
            .limit(1);
          label = old?.title ?? "";
          await db.batch([
            db
              .update(schema.reviews)
              .set({ runId: null })
              .where(eq(schema.reviews.runId, args.id)),
            db
              .delete(schema.annotations)
              .where(eq(schema.annotations.runId, args.id)),
            db.delete(schema.runs).where(eq(schema.runs.id, args.id)),
          ]);
          ctx.invalidateQueries();
          return { ok: true };
        },
        () => ({ targetLabel: label }),
      );
    },
  }),
};

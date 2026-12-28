// 由 server/src/actions.ts 原样迁出（拆分第 5 组，2026-11-22），逻辑未改。
import { and, eq, sql } from "drizzle-orm";
import { type Ctx, z } from "../../../../runtime/actions";
import { runStepsSchema } from "../../../../shared/execution";
import * as schema from "../../schema";
import { logOp } from "../lib/audit";
import { asRecord } from "../lib/parse";
import { getRunRow, runProgressQueries, type RunRow } from "../lib/run";


// Match runPurpose(): only the literal "sketch" in a valid snapshot is a sketch.
export const runIdFields={id:z.number({error:"id 须为正整数"}).int().positive().optional(),run_id:z.number({error:"run_id 须为正整数"}).int().positive().optional()};
export function validRunId(x:{id?:number;run_id?:number},ctx:z.RefinementCtx){
  if(x.id===undefined&&x.run_id===undefined)ctx.addIssue({code:"custom",path:["run_id"],message:"请填写执行单编号 run_id（旧字段 id 也可）"});
  if(x.id!==undefined&&x.run_id!==undefined&&x.id!==x.run_id)ctx.addIssue({code:"custom",path:["run_id"],message:"run_id 与 id 不一致，请只指定同一执行单"});
}
export const chainSummaryReceipt=z.object({summary:z.string(),read_more:z.object({action:z.literal("getChainReport"),args:z.object({run_id:z.number().int()})})}).optional();
export const isSketchRun = sql`(case when json_valid(${schema.runs.taskPackJson}) then json_extract(${schema.runs.taskPackJson}, '$.purpose') else null end) is 'sketch'`;

// A delayed empty recall must not replace a concurrent hit or submitted result.
export function keywordGoal(pack: unknown,title:string) {
  const record=asRecord(pack), project=asRecord(record?.project), index=asRecord(record?.index);
  return (typeof project?.goal==="string"&&project.goal)||(typeof index?.project==="string"&&index.project)||title;
}
export function savePoolSteps(ctx: Ctx, run: RunRow, steps: z.infer<typeof runStepsSchema>, now: Date) {
  const saved = ctx.db<typeof schema>().update(schema.runs).set({
    stepsJson: JSON.stringify(runStepsSchema.parse(steps)), updatedAt: now,
  }).where(and(eq(schema.runs.id, run.id), eq(schema.runs.status, run.status),
    eq(schema.runs.stepsJson, run.stepsJson))).returning({ id: schema.runs.id }).get();
  if (!saved) throw new Error("执行进度已变化，请重新读取小目标及双池记录后再试");
  ctx.invalidateQueries(runProgressQueries);
}

export const statusTransitionSchema = z.literal("claimed -> running").optional();

export async function promoteClaimedRun(ctx: Ctx, run: RunRow): Promise<{ row: RunRow; status_transition?: "claimed -> running" }> {
  if (run.status !== "claimed") return { row: run };
  const now = new Date();
  const saved = ctx.db<typeof schema>().update(schema.runs).set({
    status: "running",
    startedAt: run.startedAt ?? now,
    updatedAt: now,
  }).where(and(eq(schema.runs.id, run.id), eq(schema.runs.status, "claimed"))).returning({ id: schema.runs.id }).get();
  if (!saved) {
    const latest = await getRunRow(ctx, run.id);
    if (latest.status === "running") return { row: latest };
    throw new Error("执行单状态已变化，请重新读取后再试");
  }
  await logOp(ctx, {
    module: "run",
    action: "自动开始执行",
    targetType: "run",
    targetId: run.id,
    targetLabel: run.title,
    detail: "状态：已领取 → 执行中",
  }, "success");
  ctx.invalidateQueries();
  return { row: { ...run, status: "running", startedAt: run.startedAt ?? now, updatedAt: now }, status_transition: "claimed -> running" };
}

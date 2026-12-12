import { searchLessonResources } from "../../../../shared/lesson-search";
import { keywordPosition, normalizeKeywordText } from "../../../../shared/retrieval-keywords.mjs";
import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import type { Ctx } from "../../../../runtime/actions";
import { projectStageStyleRecordSchema, styleStageSchema, styleStageNames, type StageStyleSelection, type stageStyleSnapshotSchema, type stageStyleTrialSchema } from "../../../../shared/stage-style";
import * as schema from "../../schema";
import { parseStringArray } from "./parse";
import type { RunBatch } from "./run";

type Lesson = typeof schema.lessons.$inferSelect;

export function readStageSelection(raw:string) {
  return projectStageStyleRecordSchema.parse(raw ? JSON.parse(raw) : {version:0,stages:{}});
}

export function projectStageStyle(selection?: StageStyleSelection, rows: Lesson[] = [], strict = false, pinned?:Record<string,string>) {
  const phases: z.output<typeof stageStyleSnapshotSchema> = {};
  const byId = new Map(rows.map(row => [row.id, row]));
  const unavailable: { stage: keyof StageStyleSelection; id: number }[] = [];
  for (const stage of styleStageSchema.options) {
    for (const id of selection?.[stage] ?? []) {
      const row = byId.get(id);
      if (!row || row.status !== "verified" || (row.styleStage !== null && row.styleStage !== stage)) {
        if (strict) throw new Error(`${styleStageNames[stage]}的经验 #${id} 不存在、尚未验证或归属其他阶段`);
        unavailable.push({ stage, id });
        continue;
      }
      const rule = row.rule.trim().slice(0,320), check = row.checkText.trim().slice(0,240);
      const revision = row.updatedAt.toISOString();
      const digest = createHash("sha256").update(JSON.stringify([stage,id,row.rule,row.checkText,revision])).digest("hex");
      if (pinned && pinned[String(id)] !== digest) {
        if (strict) throw new Error(`经验 #${id} 版本已变化或未预览，请重新选择`);
        unavailable.push({stage,id});
        continue;
      }
      (phases[stage] ??= []).push({ id, rule, check, revision, digest, ...(row.reverseCaseId && {reverse_case_id:row.reverseCaseId}) });
    }
  }
  return { phases, unavailable };
}

export async function readProjectStageStyle(ctx: Ctx, selection?: StageStyleSelection, strict = false, pinned?:Record<string,string>) {
  const ids = Object.values(selection ?? {}).flatMap(items => items ?? []);
  const rows = ids.length ? await ctx.db<typeof schema>().select().from(schema.lessons).where(inArray(schema.lessons.id,ids)) : [];
  return projectStageStyle(selection, await filterStageEvidence(ctx,rows,strict), strict, pinned);
}

async function filterStageEvidence(ctx:Ctx, rows:Lesson[], strict=false) {
  const {validateReverseLesson}=await import("./reverse-style");
  const checked=await Promise.all(rows.map(async row=>{
    if (row.status!=="verified" || !row.reverseCaseId) return row;
    try {
      await validateReverseLesson(ctx,row.reverseCaseId,row.styleStage,row.rule,row.checkText);
      return row;
    } catch (error) {
      if (strict) throw error;
      return null;
    }
  }));
  return checked.filter((row):row is Lesson=>row!==null);
}

export function buildStageStyleDraft(trial: z.output<typeof stageStyleTrialSchema>, batches: RunBatch[],
  scenes: Set<string>, runId: number, projectId: number, reason: string) {
  if (!scenes.has(trial.scene_id) || !scenes.has(trial.transfer_scene_id)) throw new Error("试验镜头须属于冻结执行单");
  const batchById = new Map(batches.map(batch => [batch.id,batch]));
  const before = batchById.get(trial.baseline_batch_id);
  const after = batchById.get(trial.accepted_batch_id);
  const transfer = batchById.get(trial.transfer_batch_id);
  if (!before?.covers.includes(trial.scene_id) || !after?.covers.includes(trial.scene_id)
    || !transfer?.covers.includes(trial.transfer_scene_id)) throw new Error("对照批次未明确覆盖相应镜头");
  if ([after,transfer].some(batch => !batch.reviewed_at || batch.checks?.some(item => item.result === "fail")))
    throw new Error("候选和迁移批次都须已有验收，不能用 Loop 分数代替");
  const sets = [before, after, transfer].map(batch => new Set(batch.outputs.map(item => item.ref)));
  if (sets.some((set,i) => ![...set].some(ref => sets.every((other,j) => i === j || !other.has(ref))))) {
    throw new Error("各批次至少需一项独立产物，不得拿同一产物充当迁移证据");
  }
  return { stage:trial.stage, lesson:{
    rule:trial.rule, check_text:trial.check, status:"candidate" as const, triggers:[],
    why:`${reason}。来源：执行单 #${runId}；${trial.scene_id}（${before.id} → ${after.id}），${trial.transfer_scene_id}（${transfer.id}）。`,
    source_project:`项目 #${projectId} · ${styleStageNames[trial.stage]}`, style_stage:trial.stage,
  }};
}


export async function recommendStageStyle(ctx: Ctx, stage: typeof styleStageSchema.options[number],
  rawQuery: string, pinned: StageStyleSelection | undefined) {
  // This is intentionally conservative: negative clauses do not supply positive
  // retrieval terms, and a negative-only query does not open the directory.
  const clauses=rawQuery.split(/[，,。；;！？!?\r\n]/).map(part=>part.trim()).filter(Boolean);
  const negation=/^(?:请)?(?:避免|不要|禁止|不使用|不加|别用|禁用|不用|取消|去掉)\s*/;
  const negatives=clauses.filter(part=>negation.test(part)).map(part=>normalizeKeywordText(part.replace(negation,"")));
  const query=clauses.filter(part=>!negation.test(part)).join(" ").slice(0,240);
  if (!query) return {stage, query, suggestions:[]};
  const excluded=new Set(Object.values(pinned ?? {}).flatMap(ids=>ids ?? []));
  const rows=await ctx.db<typeof schema>().select().from(schema.lessons)
    .where(and(eq(schema.lessons.styleStage,stage),eq(schema.lessons.status,"verified")));
  const available=(await filterStageEvidence(ctx,rows.filter(row=>!excluded.has(row.id)))).filter(row=>!excluded.has(row.id) &&
    !negatives.some(no=>no && keywordPosition(normalizeKeywordText(row.rule+" "+row.triggersJson),no)>=0));
  const result=searchLessonResources(available.map(row=>({
    id:row.id,status:row.status,rule:row.rule,why:"",check_text:row.checkText,fail_reason:"",
    triggers:parseStringArray(row.triggersJson),source_project:"",updated_at:row.updatedAt.toISOString(),
  })),{query,status:"verified",limit:3});
  const picks=projectStageStyle({ [stage]:result.lessons.map(lesson=>lesson.id) },available).phases[stage] ?? [];
  return { stage, query, suggestions:picks.map((pick,i)=>({
    ...pick, source:available.find(row=>row.id===pick.id)?.sourceProject.slice(0,160) ?? "", matched_terms:result.lessons[i]!.matched_terms,
  })) };
}

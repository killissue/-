import { searchLessonResources } from "../../../../shared/lesson-search";
import { keywordPosition, normalizeKeywordText } from "../../../../shared/retrieval-keywords.mjs";
import { createHash } from "node:crypto";
import { and, eq, inArray, like } from "drizzle-orm";
import type { z } from "zod";
import type { Ctx } from "../../../../runtime/actions";
import { projectStageStyleRecordSchema, styleStageSchema, styleStageNames, type StageStyleSelection, type stageStyleSnapshotSchema, type stageStyleTrialSchema } from "../../../../shared/stage-style";
import * as schema from "../../schema";
import { parseStringArray } from "./parse";
import type { RunBatch } from "./run";

type Lesson = typeof schema.lessons.$inferSelect & { conditions?: string; failure_bounds?: string };

export function readStageSelection(raw:string) {
  return projectStageStyleRecordSchema.parse(raw ? JSON.parse(raw) : {version:0,stages:{}});
}

function ruleDigest(stage:keyof StageStyleSelection,row:Lesson) {
  // Preserve existing pins: lesson writes advance updatedAt, including why edits.
  return createHash("sha256").update(JSON.stringify([stage,row.id,row.rule,row.checkText,row.updatedAt.toISOString()])).digest("hex");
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
      const digest = ruleDigest(stage,row);
      if (pinned && pinned[String(id)] !== digest) {
        if (strict) throw new Error(`经验 #${id} 版本已变化或未预览，请重新选择`);
        unavailable.push({stage,id});
        continue;
      }
      (phases[stage] ??= []).push({ id, rule, check, revision, digest,
        ...(row.why.trim() && {why:row.why.trim().slice(0,500)}),
        ...(row.conditions && {conditions:row.conditions, failure_bounds:row.failure_bounds}), ...(row.reverseCaseId && {reverse_case_id:row.reverseCaseId}) });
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
      const bounds=await validateReverseLesson(ctx,row.reverseCaseId,row.styleStage,row.rule,row.checkText);
      return {...row,...bounds};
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


// Only expand a request about text continuity when both the subject and intent
// are present. A topic change must not activate a rule about keeping the label.
function stageIntent(stage: keyof StageStyleSelection, input:string) {
  const clauses = input.slice(0,2000).split(/[，,。；;！？!?\r\n]/).map(s=>s.trim()).filter(Boolean);
  const negatives:string[]=[], positives:string[]=[];
  const deny = /避免|不要|禁止|不使用|不加|别用|禁用|不用|取消|去掉|删除|移除|不保留/;
  for (const clause of clauses) {
    const match = deny.exec(clause);
    if (!match) positives.push(clause);
    else {
      const subject = clause.slice(0,match.index).trim().replace(/^(?:请把|请|把)|(?:后|时)$/g,"");
      const object = clause.slice(match.index+match[0].length).trim().replace(/^(?:保留|使用|添加|显示)/,"");
      const excluded = object || subject;
      if (excluded) negatives.push(normalizeKeywordText(excluded));
    }
  }
  const query = positives.join(" ").slice(0,240);
  const label = /标签|标题|地名|行字|文字|字幕/;
  const change = /主题(?:已换|不同|无关|改变)|(?:转移|切换|改换)焦点|焦点改到|(?:字|标题|标签).*退场/.test(input);
  const restrict = stage==="visual" && (change || negatives.some(term=>label.test(term)));
  const expand = !restrict && stage==="visual" && label.test(query)
    && /原[处位地]|(?:别|不要|不)(?:跟随|跟着|移动|挪动)|继续.{0,8}(?:看|显示|展示|可见|保留)|保持不动|位置不变/.test(query);
  return {query, search: expand ? query+" 主标签 屏幕锚点" : query, accepts(row: Lesson) {
    const text=normalizeKeywordText(row.rule+" "+row.triggersJson);
    if (restrict && label.test(row.rule) && /保留|保持|不动|锚点|固定|连续/.test(row.rule)) return false;
    return !negatives.some(no=>keywordPosition(text,no)>=0);
  }};
}

// Validate only the next unfilled slots. Invalid evidence never occupies a slot,
// and an untrusted directory cannot fan out to hundreds of concurrent reads.
export async function firstVerified<T,U>(ranked:T[], verify:(items:T[])=>Promise<U[]>) {
  const results:U[]=[];
  for (let at=0; at<ranked.length && results.length<3;) {
    const next=ranked.slice(at,at+3-results.length);
    results.push(...await verify(next));
    at+=next.length;
  }
  return results;
}

export async function recommendStageStyle(ctx: Ctx, stage: keyof StageStyleSelection,
  rawQuery: string, pinned: StageStyleSelection | undefined) {
  const {query,search,accepts}=stageIntent(stage,rawQuery);
  if (!query) return {stage, query, suggestions:[]};
  const excluded=new Set(Object.values(pinned ?? {}).flatMap(ids=>ids ?? []));
  const rows=await ctx.db<typeof schema>().select().from(schema.lessons)
    .where(and(eq(schema.lessons.styleStage,stage),eq(schema.lessons.status,"verified")));
  const byId=new Map(rows.filter(row=>!excluded.has(row.id) && accepts(row)).map(row=>[row.id,row]));
  const result=searchLessonResources(Array.from(byId.values(),row=>({
    id:row.id,status:row.status,rule:row.rule,why:"",check_text:row.checkText,fail_reason:"",
    triggers:parseStringArray(row.triggersJson),source_project:"",updated_at:row.updatedAt.toISOString(),
  })),{query:search,status:"verified",limit:byId.size});
  if(!result.lessons.length)return {stage,query,suggestions:[]};
  // One reversible vote per project and exact frozen version. Merely selecting
  // or reusing a rule is never counted as preference.
  const votes=new Map<number,{more:number;less:number}>();
  const records=await ctx.db<typeof schema>().select({json:schema.projects.stageStyleJson}).from(schema.projects)
    .where(like(schema.projects.stageStyleJson,'%"preferences"%'));
  for(const {json} of records){
    let record;
    try { record=readStageSelection(json); } catch { continue; }
    for(const id of new Set(record.stages[stage]??[])){
      const row=byId.get(id), vote=record.preferences?.[id];
      if(!row || !vote || record.digests?.[id]!==ruleDigest(stage,row))continue;
      const count=votes.get(id)??{more:0,less:0};
      count[vote]++;
      votes.set(id,count);
    }
  }
  const preference=(id:number)=>{
    const v=votes.get(id);
    return v ? (v.more-v.less)/(v.more+v.less+2) : 0;
  };
  // Preference only breaks relevance ties. Evidence is checked before display.
  const supported=(id:number)=>Number(!!byId.get(id)?.reverseCaseId);
  const ranked=result.lessons.sort((a,b)=>b.matched_terms.length-a.matched_terms.length ||
    b.score-a.score || preference(b.id)-preference(a.id) || supported(b.id)-supported(a.id) || b.id-a.id);
  const matches=new Map(ranked.map(item=>[item.id,item.matched_terms]));
  const available=await firstVerified(ranked,items=>filterStageEvidence(ctx,items.map(item=>byId.get(item.id)!)));
  const picks=projectStageStyle({[stage]:available.map(row=>row.id)},available).phases[stage] ?? [];
  return {stage,query,suggestions:picks.map(pick=>({
    ...pick,preference:votes.get(pick.id),source:byId.get(pick.id)!.sourceProject.slice(0,160),matched_terms:matches.get(pick.id)!,
  }))};
}

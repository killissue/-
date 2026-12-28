import { inspectStyleVideo } from "./style-observation";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { parseRunSteps } from "../../../../shared/execution";
import { reverseSourceSchema, sourceMarkSchema } from "../../../../shared/reverse-engineering";
import { reviewCaseRecordSchema, type ReviewCaseRecord } from "../../../../shared/review-case";
import type { reverseStyleInputSchema } from "../../../../shared/stage-style";
import { z,type Ctx } from "../../../../runtime/actions";
import { reverseVideoDir, reverseVideoFile } from "../../reverse-video";
import * as schema from "../../schema";
import { parseCarry, parseMarks } from "./scene";
import { getRunRow, parseRunBatches } from "./run";
import { localRenderFile, renderFileHash } from "./render-relations";
import { buildStageStyleDraft } from "./stage-style-draft";

type Trial = z.output<typeof reverseStyleInputSchema>;
const videoPath=/\.(mp4|mov|webm|mkv)$/i;
type Saved = NonNullable<ReviewCaseRecord["reverse_trial"]>;

export async function captureReverseTrial(ctx:Ctx, projectId:number, runId:number, trial:Trial, verifyMedia=true):Promise<Saved> {
  const run=await getRunRow(ctx,runId);
  const db=ctx.db<typeof schema>();
  const [project]=await db.select().from(schema.projects).where(eq(schema.projects.id,projectId)).limit(1);
  if (!project || project.projectMode!=="reverse" || run.projectId!==projectId) throw Error("风格试验必须来自同一个逆向项目");
  // A recorded debug decision is the link to the actual execution, not a free-text filename.
  if (!parseRunSteps(run.stepsJson).some(step=>step.decisions?.some(item=>{
    const prior=item.style_trial;
    return prior && prior.stage===trial.stage && prior.rule===trial.rule && prior.check===trial.check
      && prior.scene_id===trial.scene_id && prior.transfer_scene_id===trial.transfer_scene_id
      && prior.baseline_batch_id===trial.baseline_batch_id && prior.accepted_batch_id===trial.accepted_batch_id
      && prior.transfer_batch_id===trial.transfer_batch_id;
  }))) throw Error("先在调试执行单中登记这组风格试验");
  const pack=JSON.parse(run.taskPackJson);
  const scenes=new Map<string,Record<string,unknown>>((pack.scenes ?? []).map((s:Record<string,unknown>)=>[String(s.id),s]));
  const shot=scenes.get(trial.scene_id);
  const target=scenes.get(trial.transfer_scene_id);
  const source=reverseSourceSchema.safeParse(shot?.reverse_source).data;
  const marks=z.array(z.object({name:z.string(),source_mark:sourceMarkSchema.optional()})).safeParse(shot?.marks).data;
  const mark=marks?.find(m=>m.name===trial.source_mark_name)?.source_mark;
  if (!source || !mark || mark.id!==source.id || mark.second<source.start || mark.second>=source.end)
    throw Error("试验须关联执行单中冻结的原片及有效标记");
  if (!target || target.reverse_source) throw Error("迁移镜头须是另做的异题试样，不能用原片片段冒充");
  const batches=parseRunBatches(run.batchesJson);
  buildStageStyleDraft(trial,batches,new Set(scenes.keys()),run.id,projectId,"对照");
  const wanted=[[trial.baseline_batch_id,trial.scene_id],[trial.accepted_batch_id,trial.scene_id],
    [trial.transfer_baseline_batch_id,trial.transfer_scene_id],[trial.transfer_batch_id,trial.transfer_scene_id]] as const;
  const readers=await Promise.all(wanted.map(async ([id,scene])=>{
    const batch=batches.find(item=>item.id===id);
    if (!batch || batch.covers.length!==1 || batch.covers[0]!==scene || batch.outputs.length!==1)
      throw Error("验证批次须各自只有一个指定镜头和一份独立产物");
    const output=batch.outputs[0]!;
    try {
      const file=await localRenderFile(ctx,output.ref);
      return {file,batch_id:id,label:output.label,ref:output.ref,sha256:await renderFileHash(file)};
    } catch { throw Error(`试样不存在或不可读：${id}`); }
  }));
  const outputs=readers.map(({file:_,...output})=>output);
  if (new Set(outputs.map(item=>item.sha256)).size!==4) throw Error("不同文件名不能冒充独立对照：试样内容重复");
  let motion:Saved["motion"];
  if (verifyMedia && trial.fixed_regions && !readers.every(item=>videoPath.test(item.file)))
    throw Error("固定区域检查需要四份视频");
  if (verifyMedia && readers.some(item=>videoPath.test(item.file))) {
    if (!readers.every(item=>videoPath.test(item.file))) throw Error("视频对照的四份试样必须都是可解码视频");
    const checks=[];
    for(const [i,reader] of readers.entries()){
      const region=i<2 ? trial.fixed_regions?.original : trial.fixed_regions?.transfer;
      checks.push(await inspectStyleVideo(reader.file,region));
    }
    if (checks[0]!.format!==checks[1]!.format || checks[2]!.format!==checks[3]!.format)
      throw Error("同题基线和候选的画幅、帧率、帧数必须相同，帧时间也要对齐");
    if (new Set(checks.map(item=>item.hash)).size!==4) throw Error("不同编码容器不能充当独立对照：解码画面相同");
    // A long source is still valid evidence. Never compare an arbitrary crop
    // of it to a whole trial. Source ROI is not inherited by a different subject.
    let reference;
    if(source.end-source.start<=20){
      const dir=reverseVideoDir(ctx.paths.data,project.id,+project.createdAt);
      const name=await reverseVideoFile(dir,source.id);
      if(!name || await renderFileHash(resolve(dir,name))!==source.id) throw Error("参考原片缺失或已更换");
      reference=(await inspectStyleVideo(resolve(dir,name),undefined,source)).observation;
    }
    motion={...(reference && {reference}),samples:checks.map(({observation},i)=>({batch_id:outputs[i]!.batch_id,observation}))};
  }
  return {run_id:runId,trial,source,mark,outputs,...(motion && {motion})};
}

export async function checkReverseEvidence(ctx:Ctx, record:ReviewCaseRecord) {
  const saved=record.reverse_trial;
  if (!saved || !record.project_id) throw Error("尚未登记可复核的原片与迁移试验");
  const db=ctx.db<typeof schema>();
  const [project]=await db.select().from(schema.projects).where(eq(schema.projects.id,record.project_id)).limit(1);
  if (!project || project.projectMode!=="reverse") throw Error("原逆向项目缺失");
  const [scene]=await db.select().from(schema.scenes).where(and(eq(schema.scenes.projectId,project.id),
    eq(schema.scenes.slug,saved.trial.scene_id))).limit(1);
  const source=parseCarry(scene?.carryJson).reverse_source;
  const mark=parseMarks(scene?.marksJson ?? "[]").find(item=>item.name===saved.trial.source_mark_name)?.source_mark;
  if (JSON.stringify(source)!==JSON.stringify(saved.source) || JSON.stringify(mark)!==JSON.stringify(saved.mark))
    throw Error("原片片段或重点标记已变化，请重新验证");
  const dir=reverseVideoDir(ctx.paths.data,project.id,+project.createdAt);
  const file=await reverseVideoFile(dir,saved.source.id);
  if (!file || await renderFileHash(resolve(dir,file)).catch(()=>null)!==saved.source.id)
    throw Error("原片已丢失或被更换，请重新验证");
  const run=await getRunRow(ctx,saved.run_id);
  if (record.task_pack_hashes[String(run.id)]!==createHash("sha256").update(run.taskPackJson).digest("hex"))
    throw Error("冻结执行单与试验记录不一致");
  const current=await captureReverseTrial(ctx,project.id,run.id,saved.trial,false);
  if (JSON.stringify(current.outputs)!==JSON.stringify(saved.outputs)) throw Error("对照产物已变化，请重新验证");
}

export async function requireReverseApproval(ctx:Ctx, record:ReviewCaseRecord) {
  await checkReverseEvidence(ctx,record);
  const saved=record.reverse_trial!;
  const experiments=record.experiments.filter(item=>item.variable===saved.trial.variable);
  if (!experiments.some(item=>item.outcome==="supports" && JSON.stringify(item.held_constant)===JSON.stringify(saved.trial.held_constant))
      || experiments.at(-1)?.outcome!=="supports") throw Error("没有支持该变量的对照记录，或最新结果仍有反证");
  const db=ctx.db<typeof schema>();
  const rows=record.annotation_ids.length ? await db.select().from(schema.annotations)
    .where(inArray(schema.annotations.id,record.annotation_ids)) : [];
  for (const id of [saved.trial.accepted_batch_id,saved.trial.transfer_batch_id]) {
    const out=saved.outputs.find(item=>item.batch_id===id)!;
    if (!rows.some(row=>row.runId===saved.run_id && row.projectId===record.project_id && row.kind==="keep"
        && row.origin==="live" && row.batchId===id && row.outputLabel===out.label))
      throw Error("请在原题候选和异题候选的实际产物上分别保留，源片标记不算验收");
  }
}

export async function validateReverseLesson(ctx:Ctx, caseId:number, stage:string|null|undefined, rule:string, check:string) {
  const [row]=await ctx.db<typeof schema>().select().from(schema.reviewCases).where(eq(schema.reviewCases.id,caseId)).limit(1);
  const parsed=row && reviewCaseRecordSchema.parse(JSON.parse(row.recordJson));
  if (!parsed || parsed.resolution?.decision!=="confirm" || !["confirmed","closed"].includes(parsed.status) || parsed.kind!=="strength")
    throw Error("逆向风格只能由用户确认的优势案件升格");
  const saved=parsed.reverse_trial;
  if (!saved || saved.trial.stage!==stage || saved.trial.rule!==rule.trim() || saved.trial.check!==check.trim())
    throw Error("规则、阶段或验收写法已变化，须重新审查");
  await requireReverseApproval(ctx,parsed);
  const profile=parsed.strength_profile;
  return profile ? { conditions:profile.conditions, failure_bounds:profile.failure_bounds } : {};
}

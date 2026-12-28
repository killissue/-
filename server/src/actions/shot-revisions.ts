import { and, eq, desc } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineAction, type Ctx, z } from "../../../runtime/actions";
import { digest } from "../../../runtime/lib/shot-source.mjs";
import { shotFiles } from "../../../shared/shot-files.mjs";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { getRunRow } from "./lib/run";
import { change, lookup, shotControlActions } from "./shot-controls";
import { enabled, hash } from "./lib/shot-controls";
import { scope, revisions, shotTarget, archive, checkArchive, entry, history, requestKey,
  writesEnabled, type Archive, type Entry } from "./lib/shot-journal";
import { cancelJob, findJob, jobStatus, jobSummary, listJobs, readCandidate, submitJob, viewJob } from "./lib/shot-jobs";

const job_id=z.uuid(),trial=z.number().int().min(1).max(5);
const selection={...shotTarget,expected_revision:hash,request_key:requestKey,actor:z.enum(["user","ai"]),
  reason:z.string().trim().min(1).max(300)};
const adopt=z.strictObject({...selection,job_id,trial,media_hash:hash});
const restore=z.strictObject({...selection,restore_sequence:z.number().int().nonnegative()});
type Decision=z.infer<typeof adopt>|z.infer<typeof restore>;
const identity=(run:typeof schema.runs.$inferSelect)=>digest(JSON.stringify([run.projectId,run.createdAt,run.taskPackJson]));
function conflict() {
  return new BusinessError("镜头已被修改，当前版本已保留。请刷新版本并重新试演");
}

async function commit(ctx:Ctx,args:Decision):Promise<Entry> {
  if(!writesEnabled())throw new BusinessError("采用与恢复未启用");
  const db=ctx.db<typeof schema>();
  const request_hash=digest(JSON.stringify(args));
  const prior=db.select({record:revisions.recordJson}).from(revisions)
    .where(and(scope(args),eq(revisions.requestKey,args.request_key))).get();
  if(prior){
    const saved=entry.parse(JSON.parse(prior.record));
    if(saved.request_hash!==request_hash)throw new BusinessError("幂等键对应另一项选择");
    return saved;
  }
  const run=await getRunRow(ctx,args.run_id);
  if(run.status==="done"||run.status==="failed")throw new BusinessError("已结单，不能修改镜头，请另建修订单");
  const {bound,origin,sequence,summary}=await lookup(ctx,args);
  if(!bound||!origin)throw new BusinessError(summary.reason??"镜头未绑定");
  if(bound.revision!==args.expected_revision)throw conflict();
  let artifact:Archive|undefined;
  let result:Pick<Entry,"values"|"evidence"|"restored_from">;
  if("job_id" in args){
    const job=findJob(ctx.paths.data,args.job_id);
    const plan=job.execution.shot_change;
    const candidate=job.results[args.trial-1];
    if(job.state!=="ready"||!candidate||candidate.hash!==args.media_hash)
      throw new BusinessError("请选择已完成且通过验证的候选原件");
    if(bound.adapter==="wind-title"&&!candidate.report.difference.frames)
      throw new BusinessError("本区间未观察到标题画面变化，请换候选值或包含动作的试演区间");
    if(job.identity!==identity(run)||plan.run_id!==run.id||plan.scene_id!==args.scene_id||
       plan.expected_revision!==bound.revision||bound.source_hash!==job.source)throw conflict();
    const effect=await shotControlActions.planShotChange.handler(ctx,plan);
    if(effect.status!=="checked"||effect.execution?.plan_hash!==job.execution.plan_hash)throw conflict();
    const files=await Promise.all(shotFiles(bound.adapter).map(path=>readFile(resolve(ctx.paths.root,path),"utf8")));
    artifact={files,video:readCandidate(ctx.paths.data,job,args.trial)};
    result={values:candidate.report.values,evidence:{plan_hash:job.execution.plan_hash,trial:args.trial,
      environment_hash:job.environment,media_hash:candidate.hash,fps:plan.fps,start:plan.span[0],end:plan.span[1],
      changed_frames:candidate.report.difference.frames,control:plan.control,object_id:plan.object_id,
      preserve:plan.preserve,intent:plan.intent,effect_span:effect.effect_span,unverified_spans:effect.unverified_spans}};
  } else {
    const at=args.restore_sequence;
    if(at>=sequence)throw new BusinessError("请选择更早的版本，0 代表冻结原版");
    const from=at?db.select({record:revisions.recordJson}).from(revisions)
      .where(and(scope(args),eq(revisions.sequence,at))).get():null;
    const source=at?entry.parse(JSON.parse(from?.record??"null")):origin;
    if(source.source_hash!==origin.source_hash||source.title!==origin.title)throw conflict();
    result={values:source.values,restored_from:at};
  }
  const body={run_id:run.id,scene_id:args.scene_id,sequence:sequence+1,parent:bound.revision,
    origin:origin.revision,source_hash:bound.source_hash,adapter:bound.adapter,...(bound.title!==undefined&&{title:bound.title}),values:result.values,
    created_at:new Date().toISOString(),reason:args.reason,actor:args.actor,
    restored_from:result.restored_from,evidence:result.evidence,request_hash};
  const canonical=entry.omit({revision:true}).parse(body);
  const record=entry.parse({...canonical,revision:digest(JSON.stringify(canonical))});
  if(artifact)checkArchive(record,artifact);
  db.transaction(tx=>{
    const now=tx.select().from(schema.runs).where(eq(schema.runs.id,run.id)).get();
    const last=tx.select({record:revisions.recordJson}).from(revisions).where(scope(args))
      .orderBy(desc(revisions.sequence)).limit(1).get();
    if(!now||identity(now)!==identity(run)||now.status!==run.status||
       (last?entry.parse(JSON.parse(last.record)).revision:origin.revision)!==args.expected_revision)throw conflict();
    tx.insert(revisions).values({runId:run.id,sceneId:args.scene_id,sequence:record.sequence,requestKey:args.request_key,
      recordJson:JSON.stringify(record),archiveJson:artifact?JSON.stringify(artifact):null}).run();
  },{behavior:"immediate"});
  ctx.invalidateQueries(["shot-controls","shot-revisions"]);
  return record;
}
function save(ctx:Ctx,args:Decision) {
  return audited(ctx,{module:"run",action:"job_id" in args?"采用镜头试演":"恢复镜头修订",
    targetType:"run",targetId:args.run_id,targetLabel:args.scene_id},()=>commit(ctx,args),
    row=>({detail:"修订 "+row.sequence+" · "+row.reason}));
}

export const shotRevisionActions={
  runShotTrials:defineAction({
    description:"在本机队列运行已预检的 video 计划，返回任务 ID。相同 request_key 去重，resume 只续跑同一计划未完成的候选。",
    request:z.strictObject({execution:z.strictObject({shot_change:change,plan_hash:hash}),request_key:requestKey,resume:z.boolean().optional()}),
    response:jobStatus,
    async handler(ctx,args){
      if(!writesEnabled())throw new BusinessError("后台试演与采用未启用");
      const input=args.execution.shot_change;
      const plan=await shotControlActions.planShotChange.handler(ctx,input);
      if(!plan.preview||!plan.execution||!plan.environment_hash||plan.execution.plan_hash!==args.execution.plan_hash)
        throw new BusinessError("计划或本机依赖发生变化，请重新预检 "+plan.missing.join("、"));
      const run=await getRunRow(ctx,input.run_id);
      return submitJob({root:ctx.paths.root,data:ctx.paths.data,key:args.request_key,execution:plan.execution,
        expected:plan.preview.trials,source:plan.preview.source_hash,environment:plan.environment_hash,
        identity:identity(run)},args.resume===true);
    }
  }),
  getShotTrial: defineAction({
    readOnly: true,
    description:"查询后台试演进度。传 trial 读取该候选已验证的同帧 MP4，序号从 1 开始。",
    request:z.strictObject({job_id,trial:trial.optional()}),response:jobStatus,
    async handler(ctx,args){
      const job=findJob(ctx.paths.data,args.job_id);
      if(job.identity!==identity(await getRunRow(ctx,job.execution.shot_change.run_id)))throw conflict();
      return viewJob(job,ctx.paths.data,args.trial);
    }
  }),
  listShotTrials: defineAction({
    readOnly: true,
    description:"按执行单或镜头找回本机试演任务、进度和续跑参数，不返回视频。服务重启后中断任务可用原 request_key 与 execution 续跑。",
    request:z.strictObject({run_id:shotTarget.run_id,scene_id:shotTarget.scene_id.optional()}),
    response:z.object({jobs:z.array(jobSummary).max(8)}),
    async handler(ctx,args){
      const run=await getRunRow(ctx,args.run_id);
      return {jobs:listJobs(ctx.paths.data,args.run_id,identity(run),args.scene_id)};
    }
  }),
  cancelShotTrial:defineAction({
    description:"取消等待中或正在运行的试演。保留已验证候选，不创建修订。",
    request:z.strictObject({job_id}),response:jobStatus,
    async handler(ctx,args){
      const job=findJob(ctx.paths.data,args.job_id);
      if(job.identity!==identity(await getRunRow(ctx,job.execution.shot_change.run_id)))throw conflict();
      return cancelJob(ctx.paths.data,job);
    }
  }),
  adoptShotTrial:defineAction({
    description:"明确选择已核对的候选后，核对原件摘要和镜头当前版本，追加修订。不得自动验收或覆盖旧批次。",
    request:adopt,response:entry,handler:save,
  }),
  restoreShotRevision:defineAction({
    description:"按历史序号恢复镜头参数并追加修订，0 为冻结原版。必须显式指定当前版本。",
    request:restore,response:entry,handler:save,
  }),
  listShotRevisions: defineAction({
    readOnly: true,
    description:"读取镜头最近 50 条修订。指定采用记录的 evidence_sequence 可取回备份中的对照 MP4，不加载或执行归档脚本。",
    request:z.strictObject({...shotTarget,evidence_sequence:z.number().int().positive().optional()}),
    response:z.object({items:z.array(entry),video:z.string().optional(),media_hash:hash.optional()}),
    async handler(ctx,args){
      if(!enabled())throw new BusinessError("镜头试改未启用");
      await getRunRow(ctx,args.run_id);
      const items=history(ctx,args);
      if(!args.evidence_sequence)return {items};
      const row=ctx.db<typeof schema>().select().from(revisions)
        .where(and(scope(args),eq(revisions.sequence,args.evidence_sequence))).get();
      if(!row?.archiveJson)throw new BusinessError("该版本没有独立原件，请选择采用记录");
      const record=entry.parse(JSON.parse(row.recordJson)),data=archive.parse(JSON.parse(row.archiveJson));
      checkArchive(record,data);
      return {items,video:data.video,media_hash:record.evidence!.media_hash};
    }
  })
};

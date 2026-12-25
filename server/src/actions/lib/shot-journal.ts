import { and, desc, eq } from "drizzle-orm";
import { type Ctx, z } from "../../../../runtime/actions";
import { digest } from "../../../../scripts/lib/shot-source.mjs";
import { checkedValues } from "../../../../shared/live-preview";
import { shotAdapters,shotAdapterSchema,shotTitleSchema } from "../../../../shared/shot-adapters";
import { shotFiles } from "../../../../shared/shot-files.mjs";
import * as schema from "../../schema";
import { BusinessError } from "./audit";
import { enabled, hash, sceneId } from "./shot-controls";

export const writesEnabled=()=>enabled()&&process.env.DIRECTOR_SHOT_ADOPTION==="1";
export const shotTarget={run_id:z.number().int().positive(),scene_id:sceneId};
export const requestKey=z.string().regex(/^[a-zA-Z0-9_-]{8,96}$/);
const number=z.number().int().nonnegative();
export const evidence=z.strictObject({
  plan_hash:hash,media_hash:hash,environment_hash:hash,trial:number.min(1).max(5),
  fps:number.positive(),start:number,end:number,changed_frames:number,
  control:z.string(),object_id:z.string(),preserve:z.array(z.string()),intent:z.string(),
  effect_span:z.tuple([number,number]).optional(),unverified_spans:z.array(z.tuple([number,number])).max(2).optional(),
});
export const entry=z.strictObject({...shotTarget,sequence:number.positive(),revision:hash,parent:hash,
  origin:hash,source_hash:hash,adapter:shotAdapterSchema,title:shotTitleSchema.optional(),
  values:z.record(z.string(),z.number()),created_at:z.iso.datetime(),reason:z.string().min(1).max(300),
  actor:z.enum(["user","ai"]),restored_from:number.optional(),evidence:evidence.optional(),
  request_hash:hash,
});
export type Entry=z.infer<typeof entry>;
export const archive=z.strictObject({files:z.array(z.string().max(300000)).max(12),video:z.string().max(6*1024*1024)});
export type Archive=z.infer<typeof archive>;

export function checkArchive(row:Entry,data:Archive) {
  const proof=row.evidence;
  if(!proof||data.files.length!==shotFiles(row.adapter).length||digest(JSON.stringify(data.files))!==row.source_hash)
    throw new BusinessError("试改源码归档与修订不一致");
  const bytes=Buffer.from(data.video,"base64");
  if(bytes.toString("ascii",4,8)!=="ftyp"||digest(bytes)!==proof.media_hash||bytes.toString("base64")!==data.video)
    throw new BusinessError("试改视频原件损坏");
}
export const backupRevision=z.strictObject({
  runId:shotTarget.run_id,sceneId,sequence:number.positive(),requestKey,recordJson:z.string(),archiveJson:z.string().nullable()
}).superRefine((row,ctx)=>{
  try {
    const record=entry.parse(JSON.parse(row.recordJson));
    const {revision,...body}=record;
    if(record.run_id!==row.runId||record.scene_id!==row.sceneId||record.sequence!==row.sequence||
      digest(JSON.stringify(body))!==revision)throw Error();
    if((record.adapter==="wind-title")!==(record.title!==undefined))throw Error();
    checkedValues(shotAdapters[record.adapter],record.values);
    if(record.evidence) {
      if(record.restored_from!==undefined||!row.archiveJson)throw Error();
      checkArchive(record,archive.parse(JSON.parse(row.archiveJson)));
    } else if(row.archiveJson!==null||record.restored_from===undefined||record.restored_from>=record.sequence)throw Error();
  } catch {ctx.addIssue({code:"custom",message:"镜头修订或原件校验失败"});}
});
export const revisions=schema.shotRevisions;
export type Target={run_id:number;scene_id:string};
export function scope(s:Target) {
  return and(eq(revisions.runId,s.run_id),eq(revisions.sceneId,s.scene_id));
}
export function history(ctx:Ctx,s:Target,limit=50):Entry[] {
  const rows=ctx.db<typeof schema>().select({record:revisions.recordJson}).from(revisions)
    .where(scope(s)).orderBy(desc(revisions.sequence)).limit(limit).all();
  return rows.map(row=>entry.parse(JSON.parse(row.record)));
}
export function latest(ctx:Ctx,s:Target,origin:string) {
  const head=history(ctx,s,1)[0];
  if(head&&head.origin!==origin)throw new BusinessError("修订与冻结镜头不匹配，请核对备份");
  return head;
}

// Reject a backup with a removed middle revision, a changed shot, or a dangling restore.
export function checkJournal(rows:z.infer<typeof backupRevision>[],data:Record<string,unknown>) {
  const runs=new Map<number,string>();
  for(const run of Array.isArray(data.runs)?data.runs:[])runs.set(run.id,run.task_pack_json);
  const byShot=new Map<string,{revision:string;values:Record<string,number>}[]>();
  for(const row of [...rows].sort((a,b)=>a.sequence-b.sequence)){
    const item=entry.parse(JSON.parse(row.recordJson));
    const group=JSON.stringify([row.runId,row.sceneId]);
    const bindings=JSON.parse(runs.get(row.runId)??"{}").shot_bindings;
    const base=Array.isArray(bindings)&&bindings.find(b=>b.scene_id===row.sceneId);
    if(!base||base.revision!==item.origin||base.source_hash!==item.source_hash||base.adapter!==item.adapter||base.title!==item.title)
      throw new BusinessError("镜头修订与冻结场景不匹配");
    const chain=byShot.get(group)??[base];
    if(chain.length!==row.sequence||chain.at(-1)!.revision!==item.parent)
      throw new BusinessError("镜头修订历史不连续");
    if(item.restored_from!==undefined&&JSON.stringify(chain[item.restored_from]?.values)!==JSON.stringify(item.values))
      throw new BusinessError("镜头恢复目标不一致");
    chain.push(item);
    byShot.set(group,chain);
  }
}

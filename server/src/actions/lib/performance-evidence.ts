import {createHash} from "node:crypto";
import {readFile,stat} from "node:fs/promises";
import type {Ctx} from "../../../../runtime/actions";
import {performanceSceneSchema} from "../../../../shared/performance-assets";
import {performanceReceipt,performanceEvidence,sameState,type PerformanceEvidence} from "../../../../shared/performance-evidence";
import {localRenderFile,renderFileHash} from "./render-relations";
import {inspectDeliveryVideo} from "../../../../scripts/lib/video-output.mjs";
import {capabilityEvidenceBatch} from "./capability-evidence";
import type {RunBatch,RunRow} from "./run";
import {parseRunBatches} from "./run";
export const performanceCheck="表演 · 首末状态回执";
const movie=(ref:string)=>/\.(mp4|webm)$/i.test(ref);
function plans(raw:string){
 const pack=JSON.parse(raw);
 return (pack.scenes??[]).flatMap((s:{performance_assets?:unknown})=>{
    const p=performanceSceneSchema.safeParse(s.performance_assets);
    return p.success?[p.data]:[];
 }) as Array<ReturnType<typeof performanceSceneSchema.parse>>;
}
export async function bindPerformanceEvidence(ctx:Ctx,row:RunRow,batch:RunBatch){
 const receipts=batch.outputs.filter(o=>o.ref.endsWith(".performance.json"));
 if(!receipts.length)return;
 if(receipts.length!==1||batch.full_timeline||batch.covers.length!==1||batch.outputs.filter(o=>movie(o.ref)).length!==1)
   throw Error("表演状态回执须与明确的单镜视频同批登记");
 const plan=plans(row.taskPackJson).find(p=>p.scene_id===batch.covers[0]);
 if(!plan)throw Error("当前镜头未冻结表演资产");
 const receipt_ref=receipts[0]!.ref,ref=batch.outputs.find(o=>movie(o.ref))!.ref;
 const path=await localRenderFile(ctx,receipt_ref);
 if((await stat(path)).size>128*1024)throw Error("表演回执过大");
 const bytes=await readFile(path),receipt=performanceReceipt.parse(JSON.parse(bytes.toString("utf8")));
 if(receipt.run_id!==row.id||receipt.scene_id!==plan.scene_id||receipt.revision!==plan.revision||
   receipt.frames!==plan.frames||receipt.fps!==plan.fps)throw Error("表演回执不是当前镜头或冻结版本");
 const video=await localRenderFile(ctx,ref);
 if(await renderFileHash(video)!==receipt.video_sha256)throw Error("表演回执与视频签名不一致");
 const measured=await inspectDeliveryVideo(video,receipt.video_sha256);
 if(measured.frames!==plan.frames||Math.abs(measured.fps-plan.fps)>.0001||Math.abs(measured.start_seconds??Infinity)>.002)throw Error("表演视频与冻结时段不符");
 if(await renderFileHash(video)!==receipt.video_sha256)throw Error("核验期间表演视频已变化");
 const mismatches:string[]=[];
 // Recheck pinned bytes even when a producer submits directly rather than
 // through execute-goal. This proves identity, not that the pixels used them.
 for(const actor of plan.actors){
  const path=await localRenderFile(ctx,actor.asset.snapshot_ref);
  if((await stat(path)).size!==actor.asset.bytes||await renderFileHash(path)!==actor.asset.sha256)
   throw Error("表演资产快照已变化："+actor.asset.id);
 }
 for(const actor of plan.actors){
  const a=receipt.actors.find(x=>x.asset_id===actor.asset.id);
  if(!a){mismatches.push(actor.asset.id+":缺少回执");continue;}
  if(a.asset_sha256!==actor.asset.sha256)mismatches.push(actor.asset.id+":资产版本");
  if(!sameState(a.initial,actor.initial))mismatches.push(actor.asset.id+":起态");
  if(!sameState(a.final,actor.final))mismatches.push(actor.asset.id+":末态");
 }
 for(const a of receipt.actors)if(!plan.actors.some(p=>p.asset.id===a.asset_id))mismatches.push(a.asset_id+":非冻结资产");
 return performanceEvidence.parse({ref,receipt_ref,receipt_sha256:createHash("sha256").update(bytes).digest("hex"),receipt,mismatches});
}
// Exact sources of the chosen assembly, never historical evidence for another take.
function sourceFor(batches:RunBatch[],selected:RunBatch|undefined,scene:string,preview:boolean){
 if(selected?.full_timeline)return capabilityEvidenceBatch(batches,selected,scene);
 if(selected?.covers.length===1&&selected.covers[0]===scene)return selected;
 return preview?[...batches].reverse().find(b=>!b.full_timeline&&b.covers.length===1&&b.covers[0]===scene):undefined;
}
async function intact(ctx:Ctx,e:PerformanceEvidence){
 try{return await renderFileHash(await localRenderFile(ctx,e.ref))===e.receipt.video_sha256&&
  await renderFileHash(await localRenderFile(ctx,e.receipt_ref))===e.receipt_sha256;}
 catch{return false;}
}
export async function requireSelectedPerformance(ctx:Ctx,row:RunRow,batch:RunBatch|undefined){
 if(!batch)return;
 const batches=parseRunBatches(row.batchesJson);
 for(const p of plans(row.taskPackJson)){
  const source=sourceFor(batches,batch,p.scene_id,false),e=source?.performance_evidence;
  if(!e||e.receipt.scene_id!==p.scene_id)continue;
  if(e.mismatches.length)throw Error("选定镜头表演状态不一致："+p.scene_id+" · "+e.mismatches.join("、"));
  if(!await intact(ctx,e))throw Error("选定镜头表演证据已变化："+p.scene_id);
 }
}
export async function performanceContinuity(ctx:Ctx,row:RunRow,batches:RunBatch[],scene:string){
 const ps=plans(row.taskPackJson);if(!ps.some(p=>p.scene_id===scene))return;
 const latest=batches.at(-1);const links=[];
 const cache=new Map<string,boolean>();
 for(const after of ps)for(const a of after.actors){
  const prior=a.inherited_from??ps.slice(0,ps.indexOf(after)).reverse().find(p=>p.actors.some(x=>x.asset.id===a.asset.id))?.scene_id;
  if(!prior||(prior!==scene&&after.scene_id!==scene))continue;
  const before=ps.find(p=>p.scene_id===prior);const b=before?.actors.find(x=>x.asset.id===a.asset.id);if(!b)continue;
  const sourceA=sourceFor(batches,latest,prior,true),sourceB=sourceFor(batches,latest,after.scene_id,true);
  const ea=sourceA?.performance_evidence,eb=sourceB?.performance_evidence;
  const basis=latest?.full_timeline?"selected" as const:sourceA||sourceB?"preview" as const:"planning" as const;
  const status=async()=>{
   if(a.entry.mode==="explicit")return "explicit-reset" as const;
   if(!sameState(b.final,a.initial)||b.asset.sha256!==a.asset.sha256)return "mismatch" as const;
   if(!ea||!eb||ea.receipt.scene_id!==prior||eb.receipt.scene_id!==after.scene_id)return basis==="planning"?"planned" as const:"unverified" as const;
   for(const e of [ea,eb]){if(!cache.has(e.receipt_ref))cache.set(e.receipt_ref,await intact(ctx,e));if(!cache.get(e.receipt_ref))return "unverified" as const;}
   const x=ea.receipt.actors.find(x=>x.asset_id===a.asset.id),y=eb.receipt.actors.find(x=>x.asset_id===a.asset.id);
   if(!x||!y||ea.mismatches.some(m=>m.startsWith(a.asset.id+":"))||eb.mismatches.some(m=>m.startsWith(a.asset.id+":"))||
     x.asset_sha256!==y.asset_sha256||!sameState(x.final,y.initial))return "mismatch" as const;
   return "observed-match" as const;
  };
  links.push({before:prior,after:after.scene_id,asset_id:a.asset.id,status:await status(),basis,
   ...(sourceA&&{before_batch:sourceA.id}),...(sourceB&&{after_batch:sourceB.id})});
 }
 return {hint:"回执证明渲染端记录的状态与视频文件绑定，不证明肉眼表演质量；无回执不能声称实证一致。explicit-reset 为有意切换。",links:links.slice(0,32)};
}

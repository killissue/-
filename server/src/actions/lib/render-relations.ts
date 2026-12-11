import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {readFile,realpath,stat} from "node:fs/promises";
import {isAbsolute,relative,resolve,sep} from "node:path";
import {type Ctx,z} from "../../../../runtime/actions";
import {graphEdgeSchema,type ScriptRelationGraph} from "../../../../shared/script-relation-graph";

const sha=z.string().regex(/^[a-f0-9]{64}$/);
const count=z.number().int().nonnegative();
export const sceneRenderContract=z.strictObject({
  schema:z.literal("director-render-relations/v1"),graph_revision:count.positive(),script_version:count.positive(),
  scene_id:z.string(),frames:count.positive(),fps:z.number().positive(),
  parts:z.array(graphEdgeSchema),relations:z.array(graphEdgeSchema).min(1),digest:sha,
});
type Contract=z.infer<typeof sceneRenderContract>;

export function freezeRenderRelations(graph:ScriptRelationGraph,version:unknown,fps:unknown,scenes:unknown[]) {
  const rules=graph.edges.filter(e=>e.scope);
  if(!rules.length)return;
  if(graph.script_version!==version)throw Error("编导图谱的渲染关系已过期，请按当前文稿更新后再冻结");
  const contracts:Record<string,Contract>=Object.create(null);
  for(const scene_id of new Set(rules.map(e=>e.scope!.scene_id))){
    const scene=(scenes as Array<{id?:string,dur?:number}>).find(s=>s?.id===scene_id);
    const frames=scene?.dur;
    const relations=rules.filter(e=>e.scope!.scene_id===scene_id);
    if(typeof frames!=="number"||!Number.isSafeInteger(frames)||relations.some(e=>e.scope!.end_frame>frames))
      throw Error("编导图谱的关系未对应到有效场景或帧段："+scene_id);
    const objects=new Set(relations.flatMap(e=>[e.from,e.to]));
    const parts:typeof rules=[];
    let added=true;
    while(added){
      added=false;
      for(const e of graph.edges)if(e.kind==="part_of"&&objects.has(e.from)&&!parts.includes(e)){
        parts.push(e);objects.add(e.to);added=true;
      }
    }
    const data={schema:"director-render-relations/v1",graph_revision:graph.graph_revision,script_version:graph.script_version,
      scene_id,frames,fps,parts,relations};
    contracts[scene_id]=sceneRenderContract.parse({...data,digest:createHash("sha256").update(JSON.stringify(data)).digest("hex")});
  }
  return contracts;
}
export const relationObservation=z.strictObject({
  id:z.string(),tested_frames:count,overlap_frames:count,failed_frames:count,max_error_px:z.number().finite().nonnegative(),
  handoff_px:z.number().finite().nonnegative().nullish(),
});
const receipt=z.strictObject({
  schema:z.literal("director-render-receipt/v1"),run_id:count.positive(),video_sha256:sha,
  scenes:z.array(z.strictObject({id:z.string(),digest:sha,checks:z.array(relationObservation).max(96)})).max(96),
});
export async function localRenderFile(ctx:Ctx,ref:string){
  const parts=ref.split("/");
  if(parts.shift()!=="deliverables"||!parts.length||parts.some(p=>!p||p==="."||p===".."||/[\\?#:%]/.test(p)))
    throw Error("回执或成片必须位于交付目录");
  const base=await realpath(ctx.paths.deliverables), file=await realpath(resolve(base,...parts)), rel=relative(base,file);
  if(!rel||rel===".."||rel.startsWith(".."+sep)||isAbsolute(rel)||!(await stat(file)).isFile())throw Error("回执或成片不在交付目录");
  return file;
}
export async function requireRenderReceipt(ctx:Ctx,raw:string,runId:number,refs:string[]){
  const snapshot=JSON.parse(raw).render_relations;
  if(!snapshot)return false;
  const contracts=Object.values(z.record(z.string(),sceneRenderContract).parse(snapshot));
  const proofs=refs.filter(ref=>ref.endsWith(".render-receipt.json"));
  const movies=refs.filter(ref=>/\.(mp4|mov|webm|mkv)$/i.test(ref));
  if(proofs.length!==1||movies.length!==1)throw Error("完成被拒：需提交一份渲染关系回执和一份对应成片");
  const proof=await readRenderReceipt(ctx,proofs[0]!);
  if(proof.run_id!==runId||proof.scenes.length!==contracts.length||new Set(proof.scenes.map(p=>p.id)).size!==contracts.length)
    throw Error("完成被拒：渲染关系回执未覆盖当前执行单");
  for(const c of contracts){
    const actual=proof.scenes.find(s=>s.id===c.scene_id&&s.digest===c.digest);
    if(!actual||actual.checks.length!==c.relations.length)throw Error("缺少对应版本的镜头关系回执："+c.scene_id);
    for(const rule of c.relations){
      const check=actual.checks.find(x=>x.id===rule.id), n=rule.scope!.end_frame-rule.scope!.start_frame;
      const jump=rule.anchors?.max_handoff_px;
      if(!check||check.tested_frames!==n||check.failed_frames||check.overlap_frames>n||
        (rule.kind==="occludes"&&!check.overlap_frames)||(rule.anchors&&check.max_error_px>rule.anchors.max_error_px)||
        (jump!==undefined&&(check.handoff_px==null||check.handoff_px>jump)))
        throw Error("镜头关系未通过："+c.scene_id+"/"+rule.id);
    }
  }
  if(await renderFileHash(await localRenderFile(ctx,movies[0]!))!==proof.video_sha256)throw Error("渲染关系回执不是这份成片的证据");
  return true;
}

export async function readRenderReceipt(ctx:Ctx,ref:string){
  const file=await localRenderFile(ctx,ref);
  if((await stat(file)).size>1_048_576)throw Error("渲染关系回执文件过大");
  return receipt.parse(JSON.parse(await readFile(file,"utf8")));
}

export async function renderFileHash(path:string){
  const hash=createHash("sha256");
  for await(const chunk of createReadStream(path))hash.update(chunk);
  return hash.digest("hex");
}

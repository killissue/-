import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, readFile, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, posix, relative, resolve, sep } from "node:path";
import { z, type Ctx } from "../../../../runtime/actions";
import { capabilityEvidenceInputs, type capabilityNeedSchema, type capabilityEvidenceSchema } from "../../../../shared/capability-match";
import { parseRunSteps } from "../../../../shared/execution";
import { asRecord } from "./parse";
import { parseRunBatches, type RunBatch, type RunRow } from "./run";

type Request = z.output<typeof capabilityEvidenceInputs>[number];
type Receipt = z.output<typeof capabilityEvidenceSchema>[number];
type Need = z.output<typeof capabilityNeedSchema>;
const identity = (goal: string, need: string) => JSON.stringify([goal, need]);
const visual = /\.(png|jpg|jpeg|webp|mp4|webm)$/i;
const digestFrom = async (path: string) => {
  const state = createHash("sha256");
  for await (const chunk of createReadStream(path)) state.update(chunk);
  return state.digest("hex");
};
async function local(ctx: Ctx, ref: string, max: number) {
  const [mount,...parts]=ref.split("/");
  if (mount!=="deliverables" || !parts.length || parts.some(p=>!p || p==="." || p===".." || /[\\?#:%\u0000-\u001f]/.test(p)))
    throw Error("能力证据必须是工作台交付目录内的文件："+ref);
  const root = await realpath(ctx.paths.deliverables);
  const file = await realpath(resolve(root,...parts)).catch(()=>null);
  const rel = file ? relative(root,file) : "";
  if (!file || !rel || rel===".." || rel.startsWith(".."+sep) || isAbsolute(rel)) throw Error("找不到能力证据："+ref);
  const meta = await stat(file);
  if (!meta.isFile() || meta.size<=0 || meta.size>max) throw Error("能力证据为空或超出验证限制："+ref);
  return {file,size:meta.size};
}
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const meshCache = z.strictObject({
  format:z.literal("forma.mesh-cache@1"),
  scene_id:z.string().min(1).max(160),
  fps:z.number().int().positive(), start_frame:z.literal(0),
  frames:z.array(z.strictObject({file:z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,123}\.glb$/i),sha256:sha})).min(1).max(600),
});
const MiB=1024*1024;
const renderReceipt=z.strictObject({
  format:z.literal("forma.mesh-cache-render@1"),
  input:z.string(), cache_sha256:sha, frame_sha256:z.array(sha).min(1).max(600), output_sha256:sha,
});

// Validate the portable cache's GLB frame envelope and its linked position data.
// Deliberately does not interpret shading, solve fluid dynamics, or infer visual quality.
async function inspectGlb(file:string,size:number) {
  const handle=await open(file,"r");
  const read=async (length:number, offset:number) => {
    const bytes=Buffer.alloc(length);
    const got=await handle.read(bytes,0,length,offset);
    if (got.bytesRead!==length) throw Error("GLB 数据不完整");
    return bytes;
  };
  try {
    if(size<32)throw Error("GLB 数据不完整");
    const header=await read(20,0);
    const n=header.readUInt32LE(12);
    if(header.toString("ascii",0,4)!=="glTF" || header.readUInt32LE(4)!==2 || header.readUInt32LE(8)!==size ||
      header.toString("ascii",16,20)!=="JSON" || !n || n%4 || n>MiB || n+28>size)
      throw Error("能力缓存包含无效的 GLB 网格");
    const doc=JSON.parse((await read(n,20)).toString("utf8"));
    const binary=await read(8,n+20), dataLen=binary.readUInt32LE(0);
    if(binary.toString("ascii",4,8)!=="BIN\0" || !dataLen || n+28+dataLen!==size ||
      doc.buffers?.length!==1 || doc.buffers[0].uri!==undefined || doc.asset?.version!=="2.0")
      throw Error("GLB 应含完整内嵌网格，不支持外部缓存");
    const int=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0;
    const hasMesh=Array.isArray(doc.meshes) && doc.meshes.some((mesh:{primitives?:unknown[]})=>Array.isArray(mesh.primitives)&&mesh.primitives.some((raw)=>{
      const primitive=asRecord(raw);
      const ix=asRecord(primitive?.attributes)?.POSITION;
      const ac= int(ix) && doc.accessors?.[ix];
      const view=ac && int(ac.bufferView) && doc.bufferViews?.[ac.bufferView];
      const a=ac?.byteOffset??0,v=view?.byteOffset??0,b=view?.byteLength,stride=view?.byteStride??12;
      return ac?.type==="VEC3" && ac.componentType===5126 && !ac.sparse && int(ac.count) && ac.count>=3 &&
        view?.buffer===0 && int(a) && int(v) && int(b) && int(stride) && stride>=12 &&
        v+b<=dataLen && a+(ac.count-1)*stride+12<=b;
    }));
    if (!hasMesh) throw Error("GLB 缺少有效网格顶点");
  } finally {await handle.close();}
}

function demands(row:RunRow) {
  const entries = new Map<string,{goal:string;scene?:string;need:Need}>();
  for (const step of parseRunSteps(row.stepsJson)) if (step.capability_match?.evidence_gate===1 && step.capability_plan) {
    for(const need of step.capability_plan.query.needs) entries.set(identity(step.key,need.key),
      {goal:step.key,scene:step.capability_plan.scene_id,need});
  }
  return entries;
}
async function readEvidence(ctx:Ctx,row:RunRow,ref:string,need:Need,scene:string|undefined):Promise<Pick<Receipt,"kind"|"digest">> {
  if (need.output==="fluid-mesh-cache") {
    if (!ref.endsWith(".json")) throw Error("液体烘焙需要网格缓存清单，不能用预览视频替代："+ref);
    const {file}=await local(ctx,ref,256*1024);
    const bytes=await readFile(file);
    const manifest=meshCache.parse(JSON.parse(bytes.toString("utf8")));
    const pack=JSON.parse(row.taskPackJson);
    const shot=Array.isArray(pack.scenes)?pack.scenes.find((s:{id:string})=>s.id===scene):undefined;
    if (!shot || manifest.scene_id!==scene || manifest.fps!==pack.fps || manifest.frames.length!==shot.dur)
      throw Error("烘焙缓存未覆盖绑定镜头的帧范围或帧率不符："+ref);
    const checked=new Map<string,string>();
    const base=posix.dirname(ref);
    let totalBytes=0;
    for(const frame of manifest.frames){
      const frameRef=base+"/"+frame.file;
      if(!checked.has(frameRef)){
        const asset=await local(ctx,frameRef,12*MiB);
        // Resolve symlinks through the same local policy and keep the whole cache in one directory.
        if(dirname(asset.file)!==dirname(file))throw Error("缓存各帧须和清单同目录");
        totalBytes+=asset.size;
        if(totalBytes>192*MiB)throw Error("缓存验证范围超过 192 MiB；请用较短镜头");
        await inspectGlb(asset.file,asset.size);
        checked.set(frameRef,await digestFrom(asset.file));
      }
      if(checked.get(frameRef)!==frame.sha256)throw Error("烘焙网格帧缺失或内容签名不一致："+frame.file);
    }
    return {kind:"mesh-cache",digest:createHash("sha256").update(bytes).digest("hex")};
  }
  if (need.output === "glb"){
    if(!/\.glb$/i.test(ref))throw Error("建模证据需要 GLB 原件："+ref);
    const obj=await local(ctx,ref,64*MiB);await inspectGlb(obj.file,obj.size);
    return {kind:"artifact",digest:await digestFrom(obj.file)};
  }
  if (need.output && /^[a-z0-9]{2,8}$/.test(need.output) && !ref.toLowerCase().endsWith("."+need.output))
    throw Error("能力证据格式不符："+need.output);
  if ((!need.output || need.effect==="spatial-material") && !visual.test(ref))
    throw Error("视觉能力需要本批可审阅的成片或静帧作为证据："+ref);
  const obj=await local(ctx,ref,512*MiB);
  return {kind:visual.test(ref) ? "visual-review" : "artifact",digest:await digestFrom(obj.file)};
}

export async function bindCapabilityEvidence(ctx:Ctx,row:RunRow,batch:RunBatch,requests:Request[]) {
  const needs=demands(row);
  const records=new Map(requests.map(e=>[identity(e.goal_key,e.need),e]));
  const result:Receipt[]=[];
  for(const e of requests){
    const target=needs.get(identity(e.goal_key,e.need));
    if(!target)throw Error("能力证据不属于当前冻结需求："+e.goal_key+"/"+e.need);
    if(!batch.outputs.some(o=>o.ref===e.ref))throw Error("能力证据须登记在同一批次："+e.ref);
    if (target.scene && !batch.full_timeline && !batch.covers.includes(target.scene))
      throw Error("能力证据不在本批覆盖的镜头："+target.scene);
    const linkedRefs=(target.need.inputs_from??[]).map(link=>records.get(identity(e.goal_key,link.need))?.ref);
    if(linkedRefs.some(ref=>!ref) || new Set(e.inputs).size!==e.inputs.length ||
      e.inputs.includes(e.ref) || JSON.stringify([...new Set(linkedRefs)].sort())!==JSON.stringify([...e.inputs].sort()))
      throw Error("下游须声明本批消费的同一份上游产物："+e.goal_key+"/"+e.need);
    result.push({...e,...await readEvidence(ctx,row,e.ref,target.need,target.scene)});
  }
  for(const e of result){
    const parentCaches=result.filter(r=>r.kind==="mesh-cache" && e.inputs.includes(r.ref) && r.goal_key===e.goal_key);
    if(!parentCaches.length){
      if(e.render_receipt)throw Error("本证据没有需要绑定的液体缓存");
      continue;
    }
    const cache=parentCaches[0]!;
    if(parentCaches.length!==1 || !e.render_receipt || !batch.outputs.some(r=>r.ref===e.render_receipt) ||
       !/\.(mp4|webm)$/i.test(e.ref))throw Error("读取液体缓存的镜头须登记同批缓存渲染回执："+e.need);
    const sidecar=await local(ctx,e.render_receipt,256*1024);
    const raw=await readFile(sidecar.file);
    const proof=renderReceipt.parse(JSON.parse(raw.toString("utf8")));
    const input=await local(ctx,cache.ref,256*1024);
    const manifest=meshCache.parse(JSON.parse(await readFile(input.file,"utf8")));
    if(proof.input!==cache.ref || proof.cache_sha256!==cache.digest || proof.output_sha256!==e.digest ||
      JSON.stringify(proof.frame_sha256)!==JSON.stringify(manifest.frames.map(frame=>frame.sha256)))
      throw Error("渲染回执与缓存、帧序列或成片内容不一致："+e.need);
    e.receipt_digest=createHash("sha256").update(raw).digest("hex");
  }
  return result;
}

// For a native assembly use exactly the source batch selected by that shot.
// Direct deliveries and old manifests keep the original same-batch semantics.
export function capabilityEvidenceBatch(batches:RunBatch[], batch:RunBatch|undefined, scene:string|undefined) {
  if(!batch||!scene) return batch;
  const assemblies=batch.scene_assemblies??[];
  const linked=assemblies.some(a=>a.shots.some(s=>s.source_batch_id));
  if(!linked)return batch;
  if(assemblies.length!==1)return undefined;
  const shot=assemblies[0]!.shots.find(s=>s.scene_id===scene);
  const source=batches.find(b=>b.id===shot?.source_batch_id);
  return source && !source.full_timeline && source.covers.length===1 && source.covers[0]===scene && source.outputs.filter(o=>/\.(mp4|mov|webm|mkv|avi|m4v|ogv)$/i.test(o.ref)).length===1 &&
    source.outputs.some(o=>o.ref===shot?.ref) ? source : undefined;
}

export function capabilityAcceptanceProgress(row:RunRow,batch:RunBatch|undefined) {
  const required=[...demands(row).values()].filter(item=>item.need.priority==="required");
  if(!required.length)return undefined;
  const batches=parseRunBatches(row.batchesJson);
  const missing=required.filter(item=>!capabilityEvidenceBatch(batches,batch,item.scene)?.capability_evidence?.some(r=>r.goal_key===item.goal&&r.need===item.need.key))
    .map(item=>({goal:item.goal,need:item.need.key,subject:item.need.subject,outcome:item.need.outcome}));
  // During production expose the most recent independently covered scene as
  // progress only. It is not the final adopted source and cannot unlock closeout.
  const previewSources=new Map<string,RunBatch>();
  for(const item of batches)if(!item.full_timeline&&item.covers.length===1)previewSources.set(item.covers[0]!,item);
  const preview_recorded=required.filter(item=>(item.scene?previewSources.get(item.scene):batch)?.capability_evidence?.some(r=>r.goal_key===item.goal&&r.need===item.need.key)).length;
  return {required:required.length,recorded:required.length-missing.length,missing,
    ...(previewSources.size?{preview_recorded}:{})};
}

export async function requireCapabilityEvidence(ctx:Ctx,row:RunRow,batch:RunBatch|undefined) {
  const progress=capabilityAcceptanceProgress(row,batch);
  if(!progress)return;
  if(progress.missing.length||!batch)throw Error("本批缺少必需能力证据："+progress.missing.map(item=>item.subject+" / "+item.outcome).join("；"));
  const batches=parseRunBatches(row.batchesJson);
  const assembly=batch.scene_assemblies?.find(a=>a.shots.some(s=>s.source_batch_id));
  if(assembly){
    if(batch.scene_assemblies?.length!==1 || !batch.full_timeline ||
       batch.outputs.filter(o=>/\.(mp4|mov|webm|mkv|avi|m4v|ogv)$/i.test(o.ref)).length!==1 ||
       !batch.outputs.some(o=>o.ref===assembly.output.ref) ||
       assembly.run_id!==row.id || assembly.pack_sha256!==createHash("sha256").update(row.taskPackJson).digest("hex"))
       throw Error("最终组装凭据不唯一或不属于本单");
    // The stored assembly is bound to the delivered bytes, not merely the file name.
    const movie=await local(ctx,assembly.output.ref,Number.MAX_SAFE_INTEGER);
    if(await digestFrom(movie.file)!==assembly.output.sha256)throw Error("组装成片内容已变化");
    for(const shot of assembly.shots){
      if(!shot.source_batch_id)continue;
      const source=capabilityEvidenceBatch(batches,batch,shot.scene_id);
      if(!source)throw Error("组装镜头缺少选中的原批次："+shot.scene_id);
      const original=await local(ctx,shot.ref,512*MiB);
      if(await digestFrom(original.file)!==shot.sha256)throw Error("组装镜头原件已变化："+shot.scene_id);
    }
  }
  const sources=new Map<string,RunBatch>();
  for(const item of demands(row).values()){
    const source=capabilityEvidenceBatch(batches,batch,item.scene);
    if(source)sources.set(source.id,source);
  }
  // Revalidate each distinct source once, including its optional upstream dependencies.
  for(const source of sources.values()){
    if(source.id!==batch.id && source.checks?.some(check=>check.result==="fail"))
      throw Error("选定镜头批次仍有未通过的检查："+source.id);
    const existing=source.capability_evidence??[];
    // Only requests are passed through; never trust a historical digest when re-reading.
    const current=await bindCapabilityEvidence(ctx,row,source,existing);
    if(current.some((r,i)=>r.digest!==existing[i]?.digest || r.kind!==existing[i]?.kind || r.receipt_digest!==existing[i]?.receipt_digest))
      throw Error("能力证据文件已变化，请用新批次重新提交。");
  }
}

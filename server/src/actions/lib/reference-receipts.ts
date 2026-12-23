import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {mkdtemp,readFile,realpath,rm,stat,writeFile} from "node:fs/promises";
import {basename,isAbsolute,relative,resolve,sep} from "node:path";
import type {Ctx} from "../../../../runtime/actions";
import {isVideoOutput,probeStreams} from "../../../../scripts/lib/video-output.mjs";
import {compareReferenceMeasurements,frozenReferences,measureReferenceSamples,referenceCheckPrefix,referenceEvidenceSchema,referenceMeasurementSchema,referenceObservationsSchema,referenceVideoRef,validateReferenceSamples,
  type ReferenceObservation} from "../../../../shared/reference-measurement";
import {contiguousReviewSpan,parseTimeline} from "../../../../shared/review-timeline";
import {verifyReferenceSource} from "../../reference-evidence";
import {calibrateVisual} from "./visual-calibration";
import type {RunBatch,RunRow} from "./run";

async function digest(file:string) {
  const hash=createHash("sha256");
  for await(const chunk of createReadStream(file))hash.update(chunk);
  return hash.digest("hex");
}
async function fileFor(ctx:Ctx,ref:string) {
  if(!ref.startsWith("deliverables/")||ref.split("/").slice(1).some(p=>!p||p==="."||p===".."||/[\\?#:%]/.test(p)))throw Error("参考实测须使用本地交付文件");
  const root=await realpath(ctx.paths.deliverables);
  const file=await realpath(resolve(root,ref.slice(13))).catch(()=>null);
  const rel=file?relative(root,file):"";
  if(!file||!rel||isAbsolute(rel)||rel===".."||rel.startsWith(".."+sep)||!(await stat(file)).isFile())
    throw Error("找不到参考实测证据或视频："+ref);
  return file;
}
export async function bindReferenceReceipts(ctx:Ctx,row:RunRow,batch:RunBatch,observations:ReferenceObservation[]=[],probeOnly=false){
  const frozen=frozenReferences(row.taskPackJson);
  const timeline=parseTimeline(row.taskPackJson);
  const videos=batch.outputs.filter(o=>isVideoOutput(o.ref));
  if(!videos.length){
    if(observations.length)throw Error("参考验收必须指向本批实际交付的视频");
    return;
  }
  for(const obs of observations){
    if(!frozen.some(c=>c.id===obs.contract_id))throw Error("参考验收不属于该执行单冻结的设计契约");
    if(videos.filter(video=>video.ref===obs.output_ref).length!==1)throw Error("参考实测必须指向本批唯一成片");
    const c=frozen.find(c=>c.id===obs.contract_id)!;
    if(c.reference_measurement.version===2 && c.reference_scene_slug && !batch.full_timeline && !batch.covers.includes(c.reference_scene_slug))
      throw Error("视觉量尺观测不属于本批覆盖的冻结场景");
  }
  const eligible=frozen.filter(c=>observations.some(obs=>obs.contract_id===c.id)||!probeOnly&&(batch.full_timeline || (c.reference_scene_slug&&batch.covers.includes(c.reference_scene_slug))));
  if(!eligible.length)return;
  if(eligible.length>12||(batch.checks?.length??0)+eligible.length>50)throw Error("参考实测或批次检查数超限，请分批交付");
  const base=await realpath(ctx.paths.deliverables);
  const folder=await mkdtemp(resolve(base,"reference-check-"));
  const bindings:NonNullable<RunBatch["reference_evidence"]>=[];
  try {
  for(const [index,c] of eligible.entries()){
    const reference=c.reference_measurement;
    const obs=observations.find(o=>o.contract_id===c.id);
    const selected=obs?videos.find(v=>v.ref===obs.output_ref):videos.length===1?videos[0]:undefined;
    let output:NonNullable<typeof bindings[number]["output"]>|null=null, path:string|undefined;
    // Missing observations remain explicitly manual; bind the exact new file if unique.
    if(selected){
      referenceVideoRef.parse(selected.ref);
      path=await fileFor(ctx,selected.ref);
      output={ref:selected.ref,sha256:await digest(path)};
      if(obs&&output.sha256!==obs.sha256)throw Error("成片与取样时的文件不一致，请复测");
    }
    if(obs&&path){
      await verifyReferenceSource(ctx.paths.deliverables,reference);
      const info=await probeStreams(path), video=info.streams?.find((s:{codec_type:string})=>s.codec_type==="video");
      const duration_seconds=Number(video?.duration)||Number(info.format?.duration);
      if(!video?.width||!(duration_seconds>0))throw Error("无法核实实测成片尺寸及时间");
      validateReferenceSamples(obs.samples,{width:video.width,duration_seconds});
    }
    const results=compareReferenceMeasurements(reference,obs?.samples);
    let visual: Awaited<ReturnType<typeof calibrateVisual>> | {status:"missing"|"unavailable"|"incomparable";reason:string} | undefined;
    if(reference.version===2){
      if(!obs||!path||obs.visual_start_ms===undefined)visual={status:"missing",reason:"未指定同长度输出窗口；仅保留待复测"};
      else {
        const refPath=await fileFor(ctx,reference.ref);
        // A full timeline can only sample the frozen target shot. A single
        // scene-local export/technical probe has its own explicit time origin.
        const shot=c.reference_scene_slug?timeline.scenes.find(s=>s.id===c.reference_scene_slug):undefined;
        const span=contiguousReviewSpan(timeline,batch);
        const multiple=batch.full_timeline||batch.covers.length>1;
        const wrongScope=!probeOnly&&!!c.reference_scene_slug&&multiple&&(!shot||!span||
          obs.visual_start_ms<(shot.start-span.start)*1000/timeline.fps-1e-6||
          obs.visual_start_ms+reference.visual.duration_ms>(shot.start+shot.dur-span.start)*1000/timeline.fps+1e-6);
        if(wrongScope)visual={status:"incomparable",reason:"成片取样不在冻结目标镜头的对应窗口；未打分"};
        else try{visual=await calibrateVisual(refPath,path,reference.visual,obs.visual_start_ms);}
        catch{visual={status:"unavailable",reason:"未能解码指定视觉窗口，请核对本机 FFmpeg 与视频；未打分"};}
        if(await digest(refPath)!==reference.sha256)throw Error("参考视频在取样期间发生变化，请复测");
      }
    }
    if(path&&output&&await digest(path)!==output.sha256)throw Error("成片在参考实测期间发生变化，请复测");
    const verdict=results.some(r=>r.result==="fail")?"fail":results.some(r=>r.result==="manual")?"manual":"pass";
    // v2 visual deltas are advisory (including when legacy metrics passed).
    const reportData={version:reference.version,contract_id:c.id,segment_id:c.segment_id,scope:c.scope,
      reference,observed:obs??null,output,legacy_sampler:"externally-marked",
      reference_values:measureReferenceSamples(reference.samples),actual_values:measureReferenceSamples(obs?.samples??{}),
      checks:results,verdict,...(visual&&{visual})};
    const bytes=JSON.stringify(reportData,null,2)+"\n";
    const filename="reference-"+(index+1)+".json";
    const report_ref="deliverables/"+basename(folder)+"/"+filename;
    await writeFile(resolve(folder,filename),bytes,{flag:"wx"});
    const check=referenceCheckPrefix+c.scope.slice(0,90)+" · "+c.id;
    const note=results.map(r=>r.label+"："+(r.result==="manual"?"待人工":Number(r.actual!.toFixed(2))+r.unit+"（"+(r.result==="pass"?"通过":"超差或停播")+"）")).join("；")
      +(visual?"；视觉量尺（建议）："+(visual.status==="measured"?visual.checks.map(x=>x.metric+" "+x.delta.toFixed(2)+" pp").join("、"):visual.reason):"");
    batch.outputs.push({label:"参考实测证据 · "+c.scope,ref:report_ref});
    (batch.checks??=[]).push({check,result:verdict,note,evidence:report_ref});
    bindings.push({contract_id:c.id,report_ref,report_sha256:createHash("sha256").update(bytes).digest("hex"),output,check,result:verdict,
      ...(visual&&{visual_summary:{status:visual.status,...(visual.status==="measured"?{deltas_pp:visual.checks.map(x=>({metric:x.metric,delta:x.delta,tolerance:x.tolerance,result:x.result as "within"|"outside"}))}:{reason:visual.reason})}})});
  }
  batch.reference_evidence=referenceEvidenceSchema.parse(bindings);
  } catch(error) { await rm(folder,{recursive:true,force:true}); throw error; }
}
export async function verifyReferenceReceipts(ctx:Ctx,row:RunRow,batch?:RunBatch) {
  if(!batch)return;
  const frozen=frozenReferences(row.taskPackJson);
  if(!batch.reference_evidence?.length){
    // Historical reports have no recorded report digest; do not manufacture
    // one. When not yet accepted, reject a contradictory or missing receipt.
    if(batch.reviewed_at)return;
    for(const check of batch.checks??[]){
      if(!check.check.startsWith(referenceCheckPrefix))continue;
      if(!check.evidence||batch.outputs.filter(o=>o.ref===check.evidence).length!==1)
        throw Error("历史参考实测缺少证据，请重新提交取样");
      const path=await fileFor(ctx,check.evidence);
      if((await stat(path)).size>1_000_000)throw Error("历史参考实测报告过大");
      const report=JSON.parse(await readFile(path,"utf8"));
      const c=frozen.find(c=>c.id===report.contract_id);
      const original=referenceMeasurementSchema.safeParse(report.reference);
      if(!c||!original.success||JSON.stringify(c.reference_measurement)!==JSON.stringify(original.data)||
        check.check!==referenceCheckPrefix+c.scope.slice(0,90)+" · "+c.id)
        throw Error("历史参考实测与冻结契约不符，请重新提交取样");
      const obs=report.observed?referenceObservationsSchema.parse([report.observed])[0]:undefined;
      if(obs&&(obs.contract_id!==c.id||batch.outputs.filter(o=>o.ref===obs.output_ref).length!==1||
        await digest(await fileFor(ctx,obs.output_ref))!==obs.sha256))throw Error("历史参考实测成片已变化，请重新提交");
      const results=compareReferenceMeasurements(c.reference_measurement,obs?.samples);
      const verdict=results.some(r=>r.result==="fail")?"fail":results.some(r=>r.result==="manual")?"manual":"pass";
      if(check.result!==verdict||report.verdict!==verdict)
        throw Error("历史参考实测结果与原回执不一致，请重新提交取样");
    }
    return;
  }
  for(const evidence of batch.reference_evidence){
    if(!frozen.some(c=>c.id===evidence.contract_id)||batch.outputs.filter(o=>o.ref===evidence.report_ref).length!==1||
      !batch.checks?.some(c=>c.check===evidence.check&&c.result===evidence.result&&c.evidence===evidence.report_ref))
      throw Error("参考实测回执与冻结契约或批次不符");
    const bytes=await readFile(await fileFor(ctx,evidence.report_ref));
    if(createHash("sha256").update(bytes).digest("hex")!==evidence.report_sha256)throw Error("参考实测回执已变化，请提交新批次复测");
    if(evidence.output&&(batch.outputs.filter(o=>o.ref===evidence.output!.ref).length!==1||
      await digest(await fileFor(ctx,evidence.output.ref))!==evidence.output.sha256))throw Error("参考实测成片已变化，请提交新批次复测");
  }
}

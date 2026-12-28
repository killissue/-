import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { renderToStaticMarkup } from "react-dom/server";
import { framePreviewRequest, requestedFrames, type FramePreview } from "../../shared/frame-preview";
import { addressFrame, coverSpan, finalOnlyReviewOutputs, parseTimeline } from "../../shared/review-timeline";
import { sketchPoseFiles, sketchDraftSchema } from "../../shared/design-sketch";
import { sketchRenderFrames } from "../../shared/sketch-playback";
import { sketchFrameAt } from "../../shared/gsap-sketch";
import { SketchPicture } from "../../shared/sketch-render/SketchPicture";
import { refPath } from "../../runtime/review-revision.mjs";
import {inspectLoopVideo} from "../../runtime/lib/loop-diagnostics.mjs";
import {loopDiagnosticsSchema} from "../../shared/shot-technical-plan";
import { mediaTool, probeStreams } from "../../runtime/lib/video-output.mjs";
import { parseRunBatches, parseRunOutputs } from "./actions/lib/run";

const exec = promisify(execFile);
const digest = (value:unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const fingerprint = async (file:string) => {
  const v=await stat(file,{bigint:true});
  return [v.dev,v.ino,v.size,v.mtimeNs,v.ctimeNs].map(String);
};
export type FramePreviewRunRow = {project_id:number;task_pack_json:string;batches_json:string;outputs_json:string};
type Context = {
  root:string;
  findRun:(id:number)=>FramePreviewRunRow|null;
  readSketch:(project:number,id:string,revision?:number)=>Promise<unknown>;
};

let running=0;
export async function previewFrames(input:unknown,ctx:Context):Promise<FramePreview> {
  const {source,at,radius,length,sheet,loop_check}=framePreviewRequest.parse(input);
  if (source.kind==="sketch") {
    const draft=sketchDraftSchema.parse(await ctx.readSketch(source.project_id,source.sketch_id,source.revision));
    const doc=draft.sketch, fps=doc.fps;
    if ("address" in at) throw new Error("草图使用自身帧号或秒数定位");
    const center="frame" in at?at.frame:Math.round(at.seconds*fps);
    const end=sketchRenderFrames(doc);
    const section=doc.sections?.find(x=>x.start<=center&&center<x.end);
    if (doc.sections?.length && !section) throw new Error("当前帧不在草图的有效片段内");
    const frames=requestedFrames(center,radius,section?.start??0,section?.end??end,fps,length,sheet);
    const sources=new Map<keyof typeof sketchPoseFiles,string>();
    const poses=new Set(doc.keyframes.flatMap(f=>f.shapes.flatMap(s=>s.kind==="figure"?[s.pose??"front"]:[])));
    await Promise.all([...poses].map(async pose=>{
      const path=sketchPoseFiles[pose].replace(/^\/guides\//,"");
      sources.set(pose,"data:image/svg+xml;base64,"+(await readFile(join(ctx.root,"library/guides",path))).toString("base64"));
    }));
    let bytes=0;
    const stills=frames.map(frame=>{
      const svg=renderToStaticMarkup(<SketchPicture frame={sketchFrameAt(doc,frame)} aspect={doc.aspect} light={doc.light} characterSource={pose=>sources.get(pose)??""}/>)
        .replace(/^<svg /,'<svg xmlns="http://www.w3.org/2000/svg" ');
      bytes+=Buffer.byteLength(svg);
      if(bytes>9_000_000||Buffer.byteLength(svg)>900_000) throw new Error("草图帧过大，请先单帧预览或简化元素");
      return {frame,seconds:frame/fps,image:"data:image/svg+xml;base64,"+Buffer.from(svg).toString("base64")};
    });
    if(stills.reduce((sum,f)=>sum+f.image.length,0)>(length?12_000_000:5_000_000)) throw new Error("证据图组过大，请改用单帧");
    return {source:"sketch",label:doc.title,version:`草图 r${draft.revision} · ${digest([doc,[...sources].sort()]).slice(0,12)}`,
      timelineKey:digest([source.project_id,draft.id,doc.anchor,doc.aspect,fps,end,doc.sections]),fps,center,scene:section?.id??draft.id,...(sheet&&{preview_width:sheet.width}),stills};
  }
  const row=ctx.findRun(source.run_id);
  if(!row) throw new Error("找不到执行单");
  const timeline=parseTimeline(row.task_pack_json);
  const {fps,total,scenes}=timeline;
  if(!Number.isSafeInteger(fps)||fps<1||fps>120) throw new Error("执行单没有可核对的冻结帧时钟");
  const batches=parseRunBatches(row.batches_json), batch=batches.find(x=>x.id===source.batch_id);
  const candidate=(source.batch_id==="final"?finalOnlyReviewOutputs(batches,parseRunOutputs(row.outputs_json)):batch?.outputs)
    ?.find(x=>x.ref===source.ref);
  if(!candidate || !/\.mp4$/i.test(candidate.ref)) throw new Error("只支持执行单已登记的本机 MP4");
  const center="frame" in at?at.frame:"seconds" in at?Math.round(at.seconds*fps):addressFrame(at.address,timeline);
  // 无分镜的整片只能按帧号或秒数取样，必须有显式的冻结帧率和整片声明。
  const unsegmented=!scenes.length && batch?.full_timeline===true;
  if(!total) {
    const pack=unsegmented ? JSON.parse(row.task_pack_json) : null;
    if(!Array.isArray(pack?.scenes)||pack.scenes.length!==0||pack.fps!==fps)
      throw new Error("执行单没有可核对的冻结帧时钟");
  }
  const scene=scenes.find(x=>center!==null && center>=x.start && center<x.start+x.dur);
  if(center===null||(!scene&&!unsegmented)||("address" in at && (!scene || !(at.address===scene.id || at.address.startsWith(scene.id+".")))))
    throw new Error("时刻不在指定的冻结镜头内");
  const full=batch?.full_timeline || batch?.scene_assemblies?.some(x=>x.output.ref===source.ref);
  const mapped=!full && batch?.covers.length===1 && batch.outputs.filter(out=>/\.mp4$/i.test(out.ref)).length===1
    ? coverSpan(batch.covers[0]!,timeline):null;
  const singleScene=mapped && scenes.some(s=>s.start===mapped.start&&s.start+s.dur===mapped.end) ? mapped:null;
  if(!full && batch?.covers.length && !singleScene) throw new Error("批次未声明完整时间轴，也不能唯一定位到一镜");
  if(running>=2) throw new Error("正在生成其他画面预览，请稍后重试");
  running++;
  let dir:string|undefined;
  try {
    const file=await refPath(candidate.ref,"source");
    const fingerprintBefore=await fingerprint(file);
    const info=await probeStreams(file,5_000);
    const video=info.streams?.find((s:{codec_type:string})=>s.codec_type==="video");
    const [num,den]=String(video?.avg_frame_rate??"").split("/").map(Number);
    const count=Number(video?.nb_frames);
    const start=singleScene?.start??0,end=unsegmented?count:(singleScene?.end??total);
    if(!num||!den||num/den!==fps||!Number.isSafeInteger(count)||count<1||count!==end-start)
      throw new Error("视频帧率或帧数与冻结范围不匹配，不能做指定帧对照");
    const frames=requestedFrames(center,radius,Math.max(start,scene?.start??0),scene?Math.min(end,scene.start+scene.dur):end,fps,length,sheet);
    const videoStart=Number(video?.start_time??0);
    dir=await mkdtemp(join(tmpdir(),"director-frame-"));
    const lo=frames[0]!-start,hi=frames.at(-1)!-start;
    const scale=sheet?`scale=w='min(iw,${sheet.width})':h=-1`:length?"scale=512:512:force_original_aspect_ratio=decrease:force_divisible_by=2":"scale=w='min(iw,640)':h=-1";
    const selector=sheet?frames.map(frame=>`eq(n\\,${frame-start})`).join("+"):`between(n\\,${lo}\\,${hi})`;
    const {stderr}=await exec(mediaTool("ffmpeg"),[
      "-nostdin","-hide_banner","-loglevel","info","-xerror","-copyts","-protocol_whitelist","file,pipe","-threads","2","-i",file,
      "-map","0:V:0","-an","-sn","-dn","-filter_threads","1","-vf",`select=${selector},showinfo,${scale}`,
      "-frames:v",String(frames.length),"-fps_mode","passthrough","-threads","1","-q:v","3",join(dir,"%03d.jpg"),
    ],{timeout:15_000,maxBuffer:512_000,windowsHide:true}).catch(()=>{throw new Error("未能在时限内提取指定帧；可先定位到已登记的单镜头产物");});
    const timestamps=[...stderr.matchAll(/\bpts_time:([^\s]+)/g)].map(m=>Number(m[1]));
    if(!Number.isFinite(videoStart)||timestamps.length!==frames.length ||
      timestamps.some((t,i)=>!Number.isFinite(t)||Math.abs(t-videoStart-(frames[i]!-start)/fps)>0.0015))
      throw new Error("视频原始帧时间不符合固定帧率，不能精确对照");
    const stills:FramePreview["stills"]=[];
    let bytes=0;
    for(const [i,frame] of frames.entries()) {
      const data=await readFile(join(dir!,String(i+1).padStart(3,"0")+".jpg"));
      bytes+=data.length;
      if(length&&bytes>16_000_000) throw new Error("区间图片过大，请缩短试演范围");
      stills.push({frame,seconds:frame/fps,image:"data:image/jpeg;base64,"+data.toString("base64")});
    }
    const loop_diagnostics=loop_check?loopDiagnosticsSchema.parse(await inspectLoopVideo(file,scene?.dur??count,(scene?.start??start)-start)):undefined;
    if(JSON.stringify(fingerprintBefore)!==JSON.stringify(await fingerprint(file))) throw new Error("预览期间原文件已变化，请重新取帧");
    return {source:"video",label:candidate.label,version:`${source.batch_id} · ${digest(fingerprintBefore).slice(0,12)}`,
      timelineKey:digest([row.project_id,fps,unsegmented?{run:source.run_id,count}:scenes.map(s=>[s.id,s.start,s.dur])]),
      fps,center,scene:scene?.title??"整片",...(sheet&&{preview_width:sheet.width}),...(loop_diagnostics&&{loop_diagnostics}),stills};
  } finally {
    running--;
    if(dir) await rm(dir,{recursive:true,force:true,maxRetries:2}).catch(()=>{});
  }
}

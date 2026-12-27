import {execFileSync} from "node:child_process";
import {realpath,mkdir,mkdtemp,writeFile,readFile} from "node:fs/promises";
import {join,resolve,relative,isAbsolute} from "node:path";
import {mediaTool} from "./media-tools.mjs";

async function localWork(root,file){
  const path=await realpath(resolve(root,file));
  const rel=relative(await realpath(join(root,"work")),path);
  if(!rel||isAbsolute(rel)||rel.startsWith(".."))throw Error("候选和对照记录仅限 work 目录");
  return path;
}

export function clipSpan(scene,fps,from,to){
  const a=Math.round(from*fps),b=Math.round(to*fps);
  if(!(fps>0&&Number.isFinite(a)&&Number.isFinite(b)&&a>=scene.start&&b<=scene.end&&b>a))
    throw Error("请在冻结场景内指定有效起止秒数");
  return {from:a/fps,to:b/fps,frames:b-a};
}

export async function compareLocal({root,id,scene,fps,before,v,digest,total}){
  const span=clipSpan(scene,fps,Number(v.from),Number(v.to));
  const scope=before.covers;
  if(scope.length && (scope.length!==1||scope[0]!==scene.scene))throw Error("原片覆盖范围不符");
  if(Math.abs(before.duration*fps-(scope.length?scene.end-scene.start:total))>1)
    throw Error("原片时间轴与冻结计划不符");
  const path=await localWork(root,v.candidate);
  if(!/\.(mp4|webm)$/i.test(path))throw Error("需要 MP4 或 WebM 候选片段");
  const common=["-v","error","-protocol_whitelist","file"];
  const opts={encoding:"utf8",windowsHide:true,timeout:120000};
  const probe=file=>JSON.parse(execFileSync(mediaTool("ffprobe"),[...common,"-select_streams","v:0",
    "-count_frames","-show_entries","stream=width,height,nb_read_frames,avg_frame_rate","-of","json",file],opts)).streams[0];
  const info=probe(path);
  if(!info)throw Error("候选缺少可解码的视频流");
  const [n,d]=info.avg_frame_rate.split("/").map(Number);
  if(Number(info.nb_read_frames)!==span.frames||n/d!==fps)throw Error("候选帧数或帧率不匹配");
  const parent=join(root,"work","scene-review");
  await mkdir(parent,{recursive:true});
  const dir=await mkdtemp(join(parent,"local-"));
  const preview=join(dir,"comparison.mp4");
  const start=span.from-(scope.length?scene.start/fps:0);
  const fit="setpts=PTS-STARTPTS,scale=768:432:force_original_aspect_ratio=decrease,pad=768:432:(ow-iw)/2:(oh-ih)/2,setsar=1";
  execFileSync(mediaTool("ffmpeg"),[...common,"-nostdin","-xerror","-ss",String(start),"-i",before.path,
    "-protocol_whitelist","file","-i",path,"-filter_complex","[0:v:0]"+fit+"[a];[1:v:0]"+fit+"[b];[a][b]hstack=shortest=1[v]",
    "-map","[v]","-map","0:a:0?","-t",String(span.frames/fps),"-r",String(fps),"-fps_mode","cfr","-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac",preview],opts);
  if(Number(probe(preview).nb_read_frames)!==span.frames)throw Error("对照帧数不符");
  const result={run:id,scene:scene.scene,...span,fps,before,candidate:{path,hash:await digest(path)},
    preview,previewHash:await digest(preview),guide:"左原片、右候选，声音取自原片。看完后用 --decision 记录取舍，不发布或改写原片。"};
  const manifest=join(dir,"local.json");
  await writeFile(manifest,JSON.stringify(result,null,2));
  return {...result,manifest};
}

export async function decideLocal({root,id,v,digest,source,run}){
  if(!["original","candidate","neither"].includes(v.pick)||!v.reason?.trim())throw Error("需给出选择和理由");
  const {file}=await verifyComparison({root,id,v,digest,source,run});
  const decision={run:id,scene:v.scene,pick:v.pick,reason:v.reason.trim(),proof:file,hash:await digest(file),published:false};
  await writeFile(file+".decision.json",JSON.stringify(decision,null,2),{flag:"wx"});
  return decision;
}

async function verifyComparison({root,id,v,digest,source,run}){
  const file=await localWork(root,v.decision);
  const proof=JSON.parse(await readFile(file,"utf8"));
  if(proof.run!==id||proof.scene!==v.scene)throw Error("对照记录不属于当前执行单和场景");
  const before=await source(run,proof.before.id,proof.before.ref);
  if(before.hash!==proof.before.hash||await digest(await localWork(root,proof.candidate.path))!==proof.candidate.hash||
    await digest(await localWork(root,proof.preview))!==proof.previewHash)throw Error("媒体已变化，请重新比较");
  return {file,proof};
}

export async function localLessonEvidence({root,id,scene,path,digest,source,run}){
  const {file,proof}=await verifyComparison({root,id,v:{scene,decision:path},digest,source,run});
  const record=await localWork(root,file+".decision.json");
  const decision=JSON.parse(await readFile(record,"utf8"));
  if(decision.run!==id||decision.scene!==scene||decision.hash!==await digest(file)||
    await localWork(root,decision.proof)!==file||!decision.reason?.trim())
    throw Error("选择记录与局部对照不符");
  const pick=decision.pick==="candidate"?"候选版":decision.pick==="original"?"原版":null;
  if(!pick)throw Error("未选定版本，不提炼为优选经验");
  return {comparison:proof.before.id+"@"+proof.before.hash.slice(0,10)+" ↔ 局部@"+proof.candidate.hash.slice(0,10)+" · 选择"+pick,
    note:"AI 局部试改选择"+pick+"："+decision.reason.trim()};
}

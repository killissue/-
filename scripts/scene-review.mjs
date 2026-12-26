import {parseArgs} from "node:util";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFile,writeFile,mkdir,mkdtemp,realpath} from "node:fs/promises";
import {createReadStream} from "node:fs";
import {resolve,join,relative,isAbsolute,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {spokenBeats} from "../shared/expression-review.ts";
import {directorMap,expressionIdea} from "../shared/director-map.ts";
import {mediaTool} from "./lib/media-tools.mjs";

const root=fileURLToPath(new URL("../",import.meta.url));
const options=Object.fromEntries("run project scene before after from to media-before media-after lesson trial".split(" ").map(k=>[k,{type:"string"}]));
const {values:v}=parseArgs({options:{...options,execute:{type:"boolean"},help:{type:"boolean"}}});
const host=new URL(process.env.DIRECTOR_URL||"http://127.0.0.1:18735");
if(!["localhost","127.0.0.1"].includes(host.hostname)||host.protocol!=="http:")throw Error("仅限本机 Forma");
async function call(action,args){
  const r=await fetch(new URL("/actions",host),{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({action,args}),redirect:"error",signal:AbortSignal.timeout(60000)});
  const data=await r.json();
  if(!r.ok||!data.ok)throw Error(data.error||"动作执行失败");
  return data.data;
}
async function digest(path){
  const h=createHash("sha256");
  for await(const chunk of createReadStream(path))h.update(chunk);
  return h.digest("hex");
}
async function source(run,id,choice){
  const batch=run.batches.find(b=>b.id===id);
  const videos=batch?.outputs.filter(o=>/^deliverables\/.+\.(mp4|webm)$/i.test(o.ref))??[];
  const ref=choice?videos.find(o=>o.ref===choice)?.ref:videos.length===1?videos[0].ref:null;
  if(!ref)throw Error("请核对批次或指定该批次的媒体路径");
  const folder=await realpath(process.env.DIRECTOR_DELIVERABLES_DIR||resolve(root,"deliverables"));
  const path=await realpath(resolve(folder,ref.slice("deliverables/".length)));
  const local=relative(folder,path);
  if(isAbsolute(local)||local.startsWith(".."))throw Error("媒体路径越界");
  const result=JSON.parse(execFileSync(mediaTool("ffprobe"),["-v","error","-protocol_whitelist","file","-select_streams","v:0","-show_entries","stream=duration:format=duration","-of","json",path],{encoding:"utf8"}));
  const duration=Number(result.streams[0]?.duration??result.format.duration);
  if(!result.streams.length||!Number.isFinite(duration))throw Error("无法核对画面时长");
  return {id,ref,path,duration,hash:await digest(path),covers:batch.full_timeline?[]:batch.covers??[]};
}
async function main(){
  if(v.help)return {plan:"--project 1 或 --run 1",compare:"--run 1 --before batch-1 --after batch-2 --scene shot-04 [--from 180 --to 186] [--media-before deliverables/a.mp4 --media-after deliverables/b.mp4]",trial:"--run 1 --scene shot-04 --trial 参数文件.json [--execute 提交试演，不自动采用]",learn:"--run 1 --lesson 复盘记录.json（proof、rule、reason、check、exception、triggers）"};
  if(v.project){
    const p=await call("listScenes",{project_id:Number(v.project)});
    return directorMap(p.scenes,p.fps);
  }
  const id=Number(v.run);
  const run=(await call("listRuns",{run_id:id})).runs.find(x=>x.id===id);
  if(!run)throw Error("执行单不存在");
  const pack=JSON.parse(run.task_pack_json),fps=pack.fps;
  const rows=directorMap(pack.scenes,fps);
  const scene=rows.find(r=>r.scene===v.scene);
  if(v.lesson){
    const input=JSON.parse(await readFile(v.lesson,"utf8"));
    for(const key of ["proof","rule","reason","check","exception"])if(!input[key]?.trim())throw Error("缺少 "+key);
    const proof=JSON.parse(await readFile(input.proof,"utf8"));
    if(proof.run!==id||proof.before.id===proof.after.id||!rows.some(r=>r.scene===proof.scene))throw Error("复盘与执行单不符");
    const bound=rows.find(r=>r.scene===proof.scene);
    if(!(proof.from>=bound.start/fps&&proof.to<=bound.end/fps&&proof.to>proof.from))throw Error("经验时间范围不符");
    for(const key of ["before","after"]){
      const item=proof[key];
      if((await source(run,item.id,item.ref)).hash!==item.hash)throw Error("媒体已更换，请重新对照");
    }
    const origin=[run.project_name,"执行单 "+id,proof.scene,proof.before.id+"@"+proof.before.hash.slice(0,10)+" → "+proof.after.id+"@"+proof.after.hash.slice(0,10),proof.from+"–"+proof.to+" 秒"].join(" · ");
    const draft={rule:input.rule.trim(),why:input.reason.trim()+"\n不适用情形："+input.exception.trim(),
      check_text:input.check.trim(),source_project:origin,status:"candidate",triggers:input.triggers??[],style_stage:"direction"};
    const existing=(await call("listLessons",{})).lessons.find(l=>l.rule===draft.rule&&l.source_project===origin);
    if(existing)return {existing:existing.id,status:existing.status,changed:false};
    return {...await call("upsertLesson",draft),status:"candidate",source:origin};
  }
  if(!v.scene&&!v.before&&!v.after&&!v.trial)return rows;
  if(!scene)throw Error("需要有效的冻结场景编号");
  if(v.trial){
    const params=JSON.parse(await readFile(v.trial,"utf8"));
    if(params.run_id!==id||params.scene_id!==scene.scene)throw Error("试改参数与当前场景不一致");
    const plan=await call("planShotChange",params);
    if(v.execute){
      if(!plan.execution)throw Error("计划未通过可执行性检查");
      const job=await call("runShotTrials",{execution:plan.execution,request_key:plan.execution.plan_hash.slice(0,32)});
      return {scene,job,follow:{action:"getShotTrial",args:{job_id:job.job_id}}};
    }
    return {scene,plan};
  }
  if(!v.before&&!v.after)return scene;
  if(v.before===v.after)throw Error("需指定不同批次");
  const before=await source(run,v.before,v["media-before"]),after=await source(run,v.after,v["media-after"]);
  const from=Number(v.from??scene.start/fps),to=Number(v.to??scene.end/fps);
  if(!(from>=scene.start/fps&&to<=scene.end/fps&&to>from))throw Error("区间须在冻结场景内");
  for(const item of [before,after]){
    const scope=item.covers.length===1?rows.find(r=>r.scene===item.covers[0]):null;
    if(item.covers.length&&scope!==scene)throw Error("分片覆盖不明确，不能推断时间偏移");
    item.offset=scope?scope.start/fps:0;
    if(Math.abs(item.duration-(scope?scope.seconds:rows.at(-1).end/fps))>Math.max(.08,2/fps))throw Error("时长不同，需重新对齐");
  }
  const folder=join(root,"work","scene-review");
  await mkdir(folder,{recursive:true});
  const dir=await mkdtemp(join(folder,"compare-"));
  const left=Math.max(before.offset,after.offset,from-1);
  const right=Math.min(before.offset+before.duration,after.offset+after.duration,to+1);
  for(const [key,item] of Object.entries({before,after})){
    const file=join(dir,key+".mp4");
    execFileSync(mediaTool("ffmpeg"),["-v","error","-nostdin","-protocol_whitelist","file","-ss",String(left-item.offset),"-i",item.path,"-t",String(right-left),"-map","0:v:0","-map","0:a:0?","-c:v","libx264","-preset","veryfast","-crf","17","-c:a","aac",file]);
    item.preview=file;
  }
  let text="";
  try{
    const srt=await realpath(after.path.replace(/\.(mp4|webm)$/i,".srt"));
    if(dirname(srt)===dirname(after.path)){
      text=spokenBeats(await readFile(srt,"utf8"),after.duration)
        .filter(b=>b.start+after.offset<to&&b.end+after.offset>from).map(b=>b.text).join("");
    }
  }catch{/* Without a sidecar the prompt remains scoped to the frozen scene. */}
  const proof={run:id,scene:scene.scene,text,source:text?"字幕":"分镜计划",neighbors:scene.neighbors,from,to,left,right,before,after};
  const manifest=join(dir,"proof.json");
  await writeFile(manifest,JSON.stringify(proof,null,2));
  return {...proof,manifest,...(text?expressionIdea(text):{question:scene.question,experiment:scene.experiment})};
}
main().then(result=>console.log(JSON.stringify(result,null,2))).catch(e=>{console.error(e.message);process.exitCode=1;});

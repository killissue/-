import {parseArgs} from "node:util";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFile,writeFile,mkdir,mkdtemp,realpath} from "node:fs/promises";
import {createReadStream} from "node:fs";
import {resolve,join,relative,isAbsolute,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {spokenBeats} from "../shared/expression-review.ts";
import {directorMap,expressionIdea,preflight,compareIdeas,handoffs} from "../shared/director-map.ts";
import {mediaTool} from "./lib/media-tools.mjs";

const root=fileURLToPath(new URL("../",import.meta.url));
const options=Object.fromEntries("run project scene before after from to media-before media-after lesson trial candidate decision pick reason line concept ideas memory start view".split(" ").map(k=>[k,{type:"string"}]));
const {values:v}=parseArgs({options:{...options,handoffs:{type:"boolean"},preflight:{type:"boolean"},execute:{type:"boolean"},cinetic:{type:"boolean"},help:{type:"boolean"}}});
const host=new URL(process.env.DIRECTOR_URL||"http://127.0.0.1:18735");
if(!["localhost","127.0.0.1"].includes(host.hostname)||host.protocol!=="http:")throw Error("仅限本机 Forma");
async function call(action,args){
  const r=await fetch(new URL("/actions",host),{method:"POST",headers:await (await import("./lib/control-auth.mjs")).controlAuthHeaders(host,{"Content-Type":"application/json"}),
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
  if(v.help)return {cinetic:"在原有局部对照命令末尾加 --cinetic，按能力契约运行可选 Cinetic 复盘；证据不自动验收。",memory:"--run 2 --scene shot-05 --preflight --handoffs --memory 轨迹.json [--start 全片起始帧 --view 机位]",handoffs:"--run 2 --scene shot-05 --preflight --handoffs [--line 4]",ideas:"--run 2 --scene shot-05 --preflight --line 4 --ideas 方案.json，字段见 docs/局部试演.md",preflight:"--run 2 --scene shot-05 --preflight [--line 3 --concept 画面构思]，也可使用 --project",local:"--run 2 --scene shot-05 --before batch-1 --from 258.233333 --to 266.166667 --candidate work/clip.mp4",decision:"--run 2 --scene shot-05 --decision work/scene-review/local-xxx/local.json --pick original|candidate|neither --reason 理由",plan:"--project 1 或 --run 1",compare:"--run 1 --before batch-1 --after batch-2 --scene shot-04 [--from 180 --to 186] [--media-before deliverables/a.mp4 --media-after deliverables/b.mp4]",trial:"--run 1 --scene shot-04 --trial 参数文件.json [--execute 提交试演，不自动采用]",learn:"--run 1 --lesson 复盘记录.json（proof 可指向已选择的 local.json 或批次 proof.json，另填 rule、reason、check、exception、triggers）"};
  if(v.cinetic&&(!v.run||!v.scene||!v.before||!v.candidate||v.decision||v.trial||v.after||v.preflight||v.lesson||v.execute||v.project))throw Error("--cinetic 仅支持执行单内原片与局部候选对照");
  if((v.start!==undefined||v.view!==undefined)&&v.memory===undefined)throw Error("仅轨迹预检支持 --start 和 --view");
  if(v.memory!==undefined&&(!v.run||!v.preflight||!v.handoffs||v.line!==undefined))throw Error("视觉记忆需要执行单和整场衔接预检");
  if(!v.preflight&&(v.handoffs||v.line!==undefined||v.concept!==undefined||v.ideas!==undefined))throw Error("逐句构思需要 --preflight");
  if(v.preflight){
    const allowed=["run","project","scene","preflight","line","concept","ideas","handoffs","memory","start","view"];
    if(!v.scene||!!v.project===!!v.run||Object.keys(v).some(k=>!allowed.includes(k)))
      throw Error("预检只读，请单独指定项目或执行单及场景");
  }
  async function inspect(scenes,fps){
    const target=scenes.find(s=>(s.slug??String(s.id))===v.scene);
    if(!target)throw Error("场景不存在");
    if(v.handoffs){
      if(v.ideas!==undefined||v.concept!==undefined)throw Error("衔接预检请单独使用");
      const report=handoffs(scenes,v.scene,v.line===undefined?undefined:Number(v.line));
      if(v.memory===undefined)return report;
      const {visualMemory}=await import("../shared/visual-memory.ts");
      const data=JSON.parse((await readFile(v.memory,"utf8")).replace(/^\uFEFF/,""));
      let source=data;
      if(Array.isArray(data?.frames)){
        if(!v.start?.trim()||!v.view?.trim())throw Error("草图轨迹需提供 --start 全片起始帧和 --view 机位");
        source={run:Number(v.run),fps,clips:[{scene:v.scene,start:Number(v.start),view:v.view,sketch:data}]};
      }else if(v.start!==undefined||v.view!==undefined)throw Error("完整时间轴不能再次指定偏移和机位");
      const tracks=source?.clips?(await import("../shared/rendered-memory.ts")).renderedMemory(source):source;
      return {...report,visual:visualMemory(tracks,Number(v.run),fps,directorMap(scenes,fps),v.scene)};
    }
    if(v.ideas!==undefined){
      if(!v.line||v.concept!==undefined)throw Error("方案对照需指定 --line，不能同时传入 --concept");
      const file=JSON.parse((await readFile(v.ideas,"utf8")).replace(/^\uFEFF/,""));
      return {...compareIdeas(target,Number(v.line),file),scope:v.run?{run:Number(v.run)}:{project:Number(v.project)}};
    }
    return preflight(target,v.line===undefined?undefined:Number(v.line),v.concept);
  }
  if(v.project&&(v.candidate||v.decision||v.pick||v.reason))throw Error("局部对照需要执行单");
  if(v.project){
    const p=await call("listScenes",{project_id:Number(v.project)});
    return v.preflight?inspect(p.scenes,p.fps):directorMap(p.scenes,p.fps);
  }
  const id=Number(v.run);
  const run=(await call("listRuns",{run_id:id})).runs.find(x=>x.id===id);
  if(!run)throw Error("执行单不存在");
  const pack=JSON.parse(run.task_pack_json),fps=pack.fps;
  if(v.preflight)return inspect(pack.scenes,pack.fps);
  const rows=directorMap(pack.scenes,fps);
  const scene=rows.find(r=>r.scene===v.scene);
  if(v.candidate||v.decision||v.pick||v.reason){
    if(!scene||!!v.candidate===!!v.decision||v.trial||v.lesson||v.execute||v.after||v.project||
      (v.candidate&&(v.pick||v.reason)))throw Error("请单独指定候选对照或选择记录，并提供有效场景");
    const {compareLocal,decideLocal}=await import("./lib/local-comparison.mjs");
    if(v.decision)return decideLocal({root,id,v,digest,source,run});
    const before=await source(run,v.before,v["media-before"]);
    const comparison=await compareLocal({root,id,scene,fps,before,v,digest,total:rows.at(-1).end});
    if(!v.cinetic)return comparison;
    const {reviewCineticComparison}=await import("./lib/cinetic-review.mjs");
    const cinetic=await reviewCineticComparison({root,call,digest,comparison:{...comparison,sceneStart:scene.start/fps}});
    if(cinetic.status==="failed"||cinetic.status==="unavailable")process.exitCode=1;
    return {...comparison,cinetic};
  }
  if(v.lesson){
    const input=JSON.parse(await readFile(v.lesson,"utf8"));
    for(const key of ["proof","rule","reason","check","exception"])if(!input[key]?.trim())throw Error("缺少 "+key);
    const proof=JSON.parse(await readFile(input.proof,"utf8"));
    if(proof.run!==id||!rows.some(r=>r.scene===proof.scene))throw Error("复盘与执行单不符");
    const bound=rows.find(r=>r.scene===proof.scene);
    if(!(proof.from>=bound.start/fps&&proof.to<=bound.end/fps&&proof.to>proof.from))throw Error("经验时间范围不符");
    let comparison,note="";
    if(proof.candidate){
      const {localLessonEvidence}=await import("./lib/local-comparison.mjs");
      const evidence=await localLessonEvidence({root,id,scene:proof.scene,path:resolve(input.proof),digest,source,run});
      comparison=evidence.comparison;
      note="\n"+evidence.note;
    }else{
      if(!proof.after||proof.before.id===proof.after.id)throw Error("复盘与执行单不符");
      for(const item of [proof.before,proof.after]){
        if((await source(run,item.id,item.ref)).hash!==item.hash)throw Error("媒体已更换，请重新对照");
      }
      comparison=proof.before.id+"@"+proof.before.hash.slice(0,10)+" → "+proof.after.id+"@"+proof.after.hash.slice(0,10);
    }
    const origin=[run.project_name,"执行单 "+id,proof.scene,comparison,proof.from+"–"+proof.to+" 秒"].join(" · ");
    const draft={rule:input.rule.trim(),why:input.reason.trim()+note+"\n不适用情形："+input.exception.trim(),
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

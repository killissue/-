// Explicit, local-only adapter for the registered Cinetic review contracts.
// It analyzes fresh, safely decoded evidence clips, never publishes a candidate
// and never silently claims an artistic score or original-export compliance.
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {constants} from "node:fs";
import {access,mkdir,readFile,realpath,stat,writeFile} from "node:fs/promises";
import {resolve,join,dirname,isAbsolute,delimiter} from "node:path";
import {mediaTool} from "./media-tools.mjs";

const exec=promisify(execFile);
const windows=process.platform==="win32";
const slug="cinetic-review",version="v3@3f7836b";
const commit="3f7836b6b7b49f09c4b9768d8930b1ca8004164b";
const need=(key,effect,output,outcome)=>({key,subject:"冻结镜头的本地对照片",effect,dimension:"any",mode:"authored",
  outcome,inputs:["candidate-video"],output,priority:"optional"});
export const cineticReviewQuery={needs:[
  need("pace","ext:visual-pace-review","pace-report","定位局部原片与候选的安静段和变化窗口"),
  need("export","ext:export-verification","export-review","核对实际解码的静音对照证据片规格和帧数")
],exclude:[]};
const limits={timeout:90000,windowsHide:true,maxBuffer:1024*1024};
const mediaCommon=["-v","error","-nostdin","-protocol_whitelist","file"];
const frameRate=stream=>{const [n,d]=String(stream?.avg_frame_rate).split("/").map(Number);return n/d;};
const safeDirs=(process.env.PATH??process.env.Path??"").split(delimiter).map(s=>s.trim().replace(/^"|"$/g,"")).filter(isAbsolute);
async function executable(file){
  try{if(!(await stat(file)).isFile())return null;await access(file,windows?constants.F_OK:constants.X_OK);return await realpath(file);}
  catch{return null;}
}
async function findNamed(dirs,names){
  for(const dir of dirs)for(const name of names){
    const hit=await executable(join(dir,name+(windows?".exe":"")));if(hit)return hit;
  }
  return null;
}
async function pythonTool(root){
  const explicit=process.env.DIRECTOR_CINETIC_PYTHON?.trim();
  if(explicit){
    if(!isAbsolute(explicit))throw Error("DIRECTOR_CINETIC_PYTHON 必须指向绝对路径");
    const path=await executable(explicit);if(!path)throw Error("DIRECTOR_CINETIC_PYTHON 无法执行");return explicit;
  }
  const venv=resolve(root,".venv-cinetic",windows?"Scripts/python.exe":"bin/python");
  if(await executable(venv))return venv;
  const python=await findNamed(safeDirs,windows?["python","python3"]:["python3","python"]);
  if(!python)throw Error("缺少本机 Python，请先按 Cinetic 接入说明配置独立环境");
  return python;
}
async function pinnedScripts(root,digest){
  const folder=resolve(root,"integrations/cinetic-studio");
  const manifest=JSON.parse(await readFile(join(folder,"UPSTREAM.json"),"utf8"));
  if(manifest.commit!==commit)throw Error("Cinetic 版本与已支持的上游提交不匹配");
  const scripts={};
  for(const name of ["tempo","review","study"]){
    const rel="scripts/"+name+".py",path=join(folder,"upstream",rel);
    const pin=manifest.files.find(x=>x.path===rel);
    if(!pin||await digest(path)!==pin.sha256)throw Error("Cinetic 固定脚本摘要已改变："+rel);
    scripts[name]=path;
  }
  return scripts;
}
async function probe(ffprobe,path){
  const {stdout}=await exec(ffprobe,["-v","error","-protocol_whitelist","file","-select_streams","v:0",
    "-show_entries","stream=width,height,avg_frame_rate","-of","json",path],limits);
  const stream=JSON.parse(stdout).streams?.[0];
  if(!stream||!Number.isFinite(frameRate(stream)))throw Error("无法核对证据画面规格");
  return stream;
}
async function proofClip(ffmpeg,ffprobe,path,to,start,frames,fps){
  const source=await probe(ffprobe,path);
  if(Math.abs(frameRate(source)-fps)>1e-6)throw Error("源片帧率与冻结镜头不符，拒绝猜测时间映射");
  // Both clips are authoring evidence at the exact frozen span, safely encoded
  // as new local MP4. Upstream hardcodes decoder names; do not pass arbitrary
  // existing media containers to that code. Intentional silence here only.
  await exec(ffmpeg,[...mediaCommon,"-xerror","-ss",String(start),"-i",path,"-map","0:v:0","-an",
    "-vf","scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2,setsar=1,setpts=PTS-STARTPTS",
    "-frames:v",String(frames),"-r",String(fps),"-fps_mode","cfr","-c:v","libx264","-threads","2","-preset","veryfast",
    "-crf","16","-pix_fmt","yuv420p","-n",to],limits);
  return {source_dimensions:[source.width,source.height],clip:to};
}
function errorText(error){
  return String(error?.stderr||error?.message||error).slice(-1600);
}

export async function reviewCineticComparison({root,call,comparison,digest}){
  const folder=join(dirname(comparison.manifest),"cinetic");
  await mkdir(folder); // unique original comparison directory; do not overwrite
  const receiptPath=join(folder,"receipt.json");
  const {run,scene,from,to,fps,frames,before,candidate,preview,previewHash}=comparison;
  const report={version:1,run,scene,span:{from,to,fps,frames,timebase:"全片"},comparison:{manifest:comparison.manifest,
    digest:await digest(comparison.manifest),preview,preview_sha256:previewHash},
    inputs:{original:{batch:before.id,ref:before.ref,sha256:before.hash},candidate:{path:candidate.path,sha256:candidate.hash}},
    upstream:{slug,version,commit},status:"failed",stage:"match",
    published:false,note:"复盘候选；技术检查针对规范化的局部静音证据副本，不验证原始音轨、原始输出规格或创作质量，不改变审批。"};
  async function finish(){await writeFile(receiptPath,JSON.stringify(report,null,2),{flag:"wx"});return {...report,receipt:receiptPath};}
  try{
    if(frames/fps<.4||frames/fps>30||frames>1800)throw Error("Cinetic 局部复盘限 0.4–30 秒且最多 1800 帧");
    const matches=await call("matchCapabilityNeeds",cineticReviewQuery);
    const picks=cineticReviewQuery.needs.map(n=>matches.results.find(r=>r.need.key===n.key)?.candidates.find(c=>
      c.slug===slug&&c.version===version&&c.contract.id===n.key&&!c.missing_inputs.length&&
      (c.readiness==="check-local"||c.readiness==="check-install")));
    if(picks.some(p=>!p)){
      report.status="unavailable";
      report.error="未找到符合固定版本与输入的已登记 Cinetic 复盘契约。请先核对能力中心，缺失时用 node scripts/register-capabilities.mjs cinetic-review 登记。";
      return finish();
    }
    report.contracts=picks.map(p=>({slug:p.slug,version:p.version,route:p.contract.id,readiness:p.readiness}));
    report.stage="preflight";
    const scripts=await pinnedScripts(root,digest),python=await pythonTool(root);
    const ffmpeg=mediaTool("ffmpeg"),ffprobe=mediaTool("ffprobe");
    // Upstream tools call these names via PATH. Preflight exact selected binary
    // names in isolated subprocess environment rather than accidentally mixing tools.
    const dirs=[...new Set([dirname(ffmpeg),dirname(ffprobe),...safeDirs])];
    const env={...process.env,PATH:dirs.join(delimiter),PYTHONDONTWRITEBYTECODE:"1"};
    if(await findNamed(dirs,["ffmpeg"])!==await realpath(ffmpeg)||await findNamed(dirs,["ffprobe"])!==await realpath(ffprobe))
      throw Error("Cinetic 需要同一路径配置可按 ffmpeg/ffprobe 名称解析的媒体工具");
    await exec(python,["-c","import sys,numpy; assert sys.version_info >= (3,10), 'Python >=3.10 required'"],{...limits,env});
    const unchanged=async()=>{
      if(await digest(before.path)!==before.hash||await digest(candidate.path)!==candidate.hash||await digest(preview)!==previewHash||
        await digest(comparison.manifest)!==report.comparison.digest)throw Error("原片、候选或对照已变化，请重新比较");
    };
    await unchanged();
    report.stage="decode";
    // For a single-scene registered fragment, clip starts at scene's local zero;
    // supplied sceneStart is the freeze row's real absolute start.
    if(before.covers.length&&!Number.isFinite(comparison.sceneStart))throw Error("缺少局部原片的冻结场景起点");
    const start=from-(before.covers.length?comparison.sceneStart:0);
    if(!Number.isFinite(start)||start<0)throw Error("局部原片时间偏移不符");
    const left=await proofClip(ffmpeg,ffprobe,before.path,join(folder,"original.mp4"),start,frames,fps);
    const right=await proofClip(ffmpeg,ffprobe,candidate.path,join(folder,"candidate.mp4"),0,frames,fps);
    report.stage="tempo";
    const pacePath=join(folder,"pace.json");
    await exec(python,[scripts.tempo,left.clip,right.clip,"--out",pacePath,"--tail","0"],{...limits,env});
    const pace=JSON.parse(await readFile(pacePath,"utf8"));
    if(!Array.isArray(pace)||pace.length!==2||pace.some(p=>p.frames!==frames||Math.abs(p.seconds-frames/fps)>1/fps))
      throw Error("Cinetic tempo 解码帧数或时长与冻结区间不符");
    report.pace={path:pacePath,sha256:await digest(pacePath),summary:pace.map(p=>({file:p.file,seconds:p.seconds,frames:p.frames,
      median_area:p.median_area,quiet_runs:p.quiet_runs,inspect:p.inspect,strongest:p.strongest})),timebase:"各证据片局部秒数；加 span.from 映射全片"};
    report.stage="review";
    report.reviews=[];
    for(const [side,item] of [["original",left],["candidate",right]]){
      const dest=join(folder,side+"-review"),framesAt=[0,Math.floor(frames/2),frames-1];
      try{
        await exec(python,[scripts.review,item.clip,"--fps",String(fps),"--seconds",String(frames/fps),
          "--size","640x360","--silent","--out",dest,"--frame",...framesAt.map(String),"--radius","0"],{...limits,env});
      }catch(error){if(error.code!==1)throw error;/* Upstream technical flags exit 1 with a report; verify it below. */}
      const json=join(dest,"report.json"),review=JSON.parse(await readFile(json,"utf8"));
      if(review.frames!==frames||Math.abs(review.fps-fps)>1e-6||!Array.isArray(review.errors))throw Error("Cinetic 技术报告的解码规格与冻结证据不符");
      report.reviews.push({side,clip:item.clip,source_dimensions:item.source_dimensions,clip_sha256:await digest(item.clip),
        report:json,sha256:await digest(json),overview:join(dest,"overview.png"),overview_sha256:await digest(join(dest,"overview.png")),
        frames:review.frames,dimensions:review.dimensions,errors:review.errors});
    }
    await unchanged();
    report.status=report.reviews.some(r=>r.errors.length)?"issues":"complete";report.stage="done";
  }catch(error){report.error=errorText(error);}
  return finish();
}

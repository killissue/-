import {accessSync,constants,statSync} from "node:fs";
import {readFile,stat,mkdir,writeFile,copyFile,realpath,readdir} from "node:fs/promises";
import {dirname,resolve,join,relative,sep,isAbsolute,basename,delimiter} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {mediaTool} from "../../scripts/lib/media-tools.mjs";
import {parsePlan,expectedFrames,MANIM_VERSION,QUALITIES,MAX_PLAN_BYTES} from "./plan.mjs";
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,"../..");
const hash=b=>createHash("sha256").update(b).digest("hex");
const suffix=process.platform==="win32"?".exe":"";
function executable(path){
  try{return statSync(path).isFile()&&(accessSync(path,process.platform==="win32"?constants.F_OK:constants.X_OK),true)}catch{return false;}
}
function fromPath(name){
  for(const entry of (process.env.PATH??process.env.Path??"").split(delimiter)){
    const path=entry.trim().replace(/^"(.*)"$/,"$1");
    if(!isAbsolute(path))continue;
    const bin=join(path,name);
    if(executable(bin))return bin;
  }
  return null;
}
function chooseManim(){
  const variable=process.env.FORMA_MANIM_BIN?.trim();
  if(!variable)return fromPath("manim"+suffix);
  if(isAbsolute(variable)&&executable(variable))return variable;
  if(variable==="manim"||variable==="manim.exe")return fromPath("manim"+suffix);
  return null;
}
function safeEnv(extra={}){
  const env={...process.env,...extra,PYTHONNOUSERSITE:"1",PYTHONDONTWRITEBYTECODE:"1"};
  for(const key of ["PYTHONHOME","PYTHONPATH","PYTHONSTARTUP","PYTHONINSPECT","MANIM_CONFIG_FILE"])delete env[key];
  return env;
}
function checked(exe,args,{cwd=root,env=safeEnv(),timeout=180000}={}){
  const p=spawnSync(exe,args,{cwd,env,timeout,encoding:"utf8",windowsHide:true,shell:false,maxBuffer:8*1024*1024});
  const output=(p.stdout??"")+(p.stderr?"\n"+p.stderr:"");
  // Caller owns output logs; don't mistake a nonzero exit for a receipt.
  if(p.error||p.status!==0)throw Object.assign(Error(p.error?.message??"程序退出码 "+p.status),{output});
  return {stdout:p.stdout??"",output};
}
function mediaProbe(name){
  try{const exe=mediaTool(name,root),r=checked(exe,["-version"],{timeout:8000});
    return {ready:true,executable:exe,version:r.stdout.split("\n")[0].trim()};
  }catch(e){return {ready:false,error:e.message};}
}
export function probe(){
  let executable=chooseManim(),version=null,error=null;
  try{
    if(!executable)throw Error("Manim 尚未安装，或 FORMA_MANIM_BIN 未指向实际可执行文件");
    const p=checked(executable,["--version"],{timeout:15000});
    version=p.output.match(/Manim Community v(\d+\.\d+\.\d+)\b/)?.[1]??null;
    if(version!==MANIM_VERSION)throw Error("仅已验证 Manim Community "+MANIM_VERSION+"；当前："+(version??"未知"));
  }catch(e){error=e.message;}
  const ffmpeg=mediaProbe("ffmpeg"),ffprobe=mediaProbe("ffprobe");
  return {schema:"forma-manim-probe/v1",ready:!error&&ffmpeg.ready&&ffprobe.ready,version,expectedVersion:MANIM_VERSION,executable,ffmpeg,ffprobe,error,note:"仅探测版本和媒体工具；字体、Cairo/Pango 实际渲染须通过 render 验证。"};
}
function isInside(parent,path){const r=relative(parent,path);return !r||(!isAbsolute(r)&&r!==".."&&!r.startsWith(".."+sep));}
async function inputPlan(path){
  const info=await stat(path);
  if(!info.isFile()||info.size>MAX_PLAN_BYTES)throw Error("输入必须为不超过 64 KiB 的普通 JSON 文件");
  const bytes=await readFile(path),parsed=parsePlan(bytes);
  return {bytes,parsed};
}
async function freshDir(raw){
  const p=resolve(raw),parent=await realpath(dirname(p)),dest=join(parent,basename(p));
  const actualRepo=await realpath(root);
  if(isInside(join(actualRepo,"library"),dest)||isInside(join(actualRepo,".git"),dest)||isInside(here,dest))throw Error("输出不能写入资料库、git 或 Manim 适配器源目录");
  await mkdir(dest); // fail if it already exists (including symlinks); no overwrite
  return dest;
}
async function writeOnce(path,data){await writeFile(path,data,{flag:"wx"});}
async function regularArtifact(path,max){
  const info=await stat(path);
  if(!info.isFile()||info.size<=0||info.size>max)throw Error("产物缺失或超出大小边界："+basename(path));
  // output dir was newly created, and only the trusted local renderer writes here.
  if(await realpath(path)!==path)throw Error("拒绝链接产物："+basename(path));
  return {bytes:info.size,sha256:hash(await readFile(path))};
}
function streamInfo(ffprobe,file,cwd,count){
  const args=["-v","error","-select_streams","v:0"];
  if(count)args.push("-count_frames");
  args.push("-show_entries","stream=width,height,r_frame_rate,codec_name,nb_frames,nb_read_frames:format=duration,format_name","-of","json",file);
  const ans=JSON.parse(checked(ffprobe,args,{cwd,timeout:60000}).stdout),stream=ans.streams?.[0];
  if(!stream)throw Error("无可核验的视频流");
  return {stream,format:ans.format};
}
function decode(ffmpeg,file,cwd){checked(ffmpeg,["-v","error","-xerror","-i",file,"-map","0:v:0","-f","null","-"],{cwd,timeout:90000});}
export async function render(input,output){
  const {bytes,parsed}=await inputPlan(resolve(input));
  const found=probe();
  if(!found.ready)throw Error("Manim 未就绪："+(found.error??found.ffmpeg.error??found.ffprobe.error??"媒体依赖不可用"));
  const out=await freshDir(output),planPath=join(out,"plan.json"),settings=QUALITIES[parsed.quality];
  const normalized=JSON.stringify(parsed,null,2)+"\n";
  await writeOnce(planPath,normalized);
  const source=join(here,"scene.py"),argv=[settings.flag,"--renderer=cairo","--disable_caching"],env=safeEnv({
    FORMA_MANIM_PLAN:planPath, XDG_CACHE_HOME:join(out,"cache")
  });
  const mp4root=join(out,"_video"),pngroot=join(out,"_still");
  async function manim(args,logName){
    try{const r=checked(found.executable,args,{cwd:out,env,timeout:180000});await writeOnce(join(out,logName),r.output);}
    catch(e){await writeOnce(join(out,logName),e.output??e.message);throw Error("Manim 实际执行失败；详见 "+logName+"，未写成功回执。");}
  }
  await manim([...argv,"--media_dir",mp4root,source,"FormaManimScene"],"render.log");
  await manim([...argv,"-s","--media_dir",pngroot,source,"FormaManimScene"],"still.log");
  const mp4=join(mp4root,"videos","scene",settings.folder,"FormaManimScene.mp4");
  const stills=join(pngroot,"images","scene");
  const candidates=(await readdir(stills)).filter(name=>/^FormaManimScene(?:_ManimCE_v[0-9.]+)?\.png$/.test(name));
  if(candidates.length!==1)throw Error("Manim 最后一帧 PNG 未唯一产生");
  const png=join(stills,candidates[0]),mp4Data=await regularArtifact(mp4,64*1024*1024),pngData=await regularArtifact(png,8*1024*1024);
  const video=streamInfo(found.ffprobe.executable,mp4,out,true),still=streamInfo(found.ffprobe.executable,png,out,false);
  const expected=expectedFrames(parsed),observed=Number(video.stream.nb_read_frames),duration=Number(video.format?.duration);
  if(video.stream.codec_name!=="h264"||video.stream.width!==settings.width||video.stream.height!==settings.height||
     video.stream.r_frame_rate!==settings.fps+"/1"||observed!==expected||!Number.isFinite(duration)||Math.abs(duration-expected/settings.fps)>1/settings.fps||
     still.stream.width!==settings.width||still.stream.height!==settings.height||still.stream.codec_name!=="png")
    throw Error("真实成片或最后帧格式、帧数、时长与计划不符："+JSON.stringify({expected,observed,video,still}));
  decode(found.ffmpeg.executable,mp4,out);decode(found.ffmpeg.executable,png,out);
  await copyFile(mp4,join(out,"scene.mp4"),constants.COPYFILE_EXCL);
  await copyFile(png,join(out,"final.png"),constants.COPYFILE_EXCL);
  const receipt={schema:"forma-manim-render-receipt/v1",ok:true,version:found.version,input:{sha256:hash(bytes),normalizedSha256:hash(normalized)},
    plan:"plan.json",output:{video:{file:"scene.mp4",...mp4Data,width:settings.width,height:settings.height,fps:settings.fps,frames:observed,duration,codec:"h264",decodeVerified:true},
      still:{file:"final.png",...pngData,width:settings.width,height:settings.height,codec:"png",decodeVerified:true}},
    expectedFrames:expected,renderer:"cairo",sceneSourceSha256:hash(await readFile(source)),limit:"二维声明式几何和至多四次多项式；不执行用户 Python，不接受 TeX、素材路径、脚本或任意数学函数。"};
  await writeOnce(join(out,"evidence.json"),JSON.stringify(receipt,null,2)+"\n");
  return receipt;
}
async function main(){
  const [cmd,...args]=process.argv.slice(2);
  if(cmd==="probe"&&!args.length){console.log(JSON.stringify(probe()));return;}
  if(cmd==="render"&&args.length===4&&args[0]==="--input"&&args[2]==="--output"&&args[1]&&args[3]){
    console.log(JSON.stringify(await render(args[1],args[3]),null,2));return;
  }
  throw Error("node integrations/manim/cli.mjs probe | render --input plan.json --output <全新目录>");
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(e.message);process.exitCode=1;});

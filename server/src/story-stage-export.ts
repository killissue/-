import {writeStoryEnvironmentMix} from "./story-environment-audio";
import {publicStorySoundError} from "./actions/lib/story-sound";
import {randomUUID} from "node:crypto";
import {spawn} from "node:child_process";
import {lstat,mkdir,readdir,realpath,rmdir,unlink} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {z} from "zod";
import {storyStageSchema,type StoryStage} from "../../shared/story-stage";
import {captureStoryStageFrames} from "../../runtime/lib/creative-preview.mjs";
import {captureStoryStageFramesViaNode} from "../../runtime/lib/story-stage-node-capture.mjs";
import {mediaTool,probeStreams,verifyVideoOutput} from "../../runtime/lib/video-output.mjs";
import {storyRasterResolutions,storyExportSize,storyExportMaxFrames,storyExportPngLimit} from "../../shared/story-export-profile.mjs";

const fpsSchema=z.union([z.literal(12),z.literal(24),z.literal(30)]);
const positive=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const requestSchema=z.discriminatedUnion("op",[
 z.strictObject({op:z.literal("start"),project_id:positive,expected_revision:positive,fps:fpsSchema.default(24),render_mode:z.enum(["raster","pathtrace"]).default("raster"),resolution:z.enum(storyRasterResolutions).optional()}),
 z.strictObject({op:z.literal("status"),id:z.uuid()}),
 z.strictObject({op:z.literal("cancel"),id:z.uuid()}),
]);
const snapshotSchema=z.strictObject({revision:z.number().int().nonnegative(),stage:storyStageSchema});
const ttl=60*60*1000;
const jobDeadline=60*60*1000;

type Fps=z.infer<typeof fpsSchema>;
type RenderMode="raster"|"pathtrace";
type Resolution=typeof storyRasterResolutions[number];
type Plan={render_mode:RenderMode;width:number;height:number;fps:Fps;frames:number;duration_seconds:number;authored_duration_seconds:number};
type Result=Plan&{id:string;revision:number;project_id:number;state:"working"|"ready"|"failed"|"cancelled";progress:number;bytes?:number;error?:string;warnings?:string[]};
type Job={result:Result;controller:AbortController;path:string;cancelRequested:boolean;completion?:Promise<void>};
type Context={data:string;base:string;library?:string;readStage:(projectId:number)=>Promise<unknown>};
type Capture=typeof captureStoryStageFrames;

/** Fixed authored seconds. Only i/fps < duration is sampled; a fractional
 * tail occupies one normal-rate video frame, never an extra terminal pose. */
export function planStoryStageExport(duration:number,fps:Fps,render_mode:RenderMode="raster",resolution?:Resolution):Plan {
 if(!Number.isFinite(duration)||duration<.5||duration>120||!fpsSchema.safeParse(fps).success)
  throw Error("影棚视频时长或帧率不支持");
 let frames=Math.ceil(duration*fps);
 // Correct exact representable endpoints instead of adding a duplicate frame
 // due solely to floating-point multiplication rounding.
 while(frames>1&&(frames-1)/fps>=duration)frames--;
 while(frames/fps<duration)frames++;
 if(frames<1||frames>3600)throw Error("影棚视频超过 3600 帧");
 if(render_mode==="pathtrace"&&(duration>2||fps!==12))throw Error("路径追踪试片仅支持 2 秒以内、12 fps；请缩短场景或使用实时渲染。");
 const {width,height}=storyExportSize(render_mode,resolution);
 if(frames>storyExportMaxFrames(width,height))throw Error("画面分辨率与时长超过影棚渲染预算，请降低分辨率、帧率或分段导出。");
 return {render_mode,width,height,fps,frames,duration_seconds:frames/fps,authored_duration_seconds:duration};
}

async function render(job:Job,base:string,stage:StoryStage,capture:Capture,library?:string){
 const {path,result,controller}=job;
 const aborted=new AbortController();
 const signal=AbortSignal.any([controller.signal,aborted.signal]);
 controller.signal.throwIfAborted();
 const mixed=stage.environment_audio?.length?resolve(dirname(path),"environment.wav"):null;
 if(mixed){
  if(!library)throw Error("未配置本机声音资料库");
  await writeStoryEnvironmentMix(stage,result.duration_seconds,library,mixed,signal);
 }
 // Stream one validated local PNG at a time. Do not retain a frame sequence
 // on disk, read arbitrary user paths, or overwrite any earlier export.
 const args=["-nostdin","-hide_banner","-v","error","-xerror","-n",
  "-f","image2pipe","-framerate",String(result.fps),"-c:v","png","-i","pipe:0",
  ...(mixed?["-i",mixed]:[]),"-map","0:v:0",...(mixed?["-map","1:a:0","-c:a","aac","-b:a","160k"]:["-an"]),"-sn","-dn","-map_metadata","-1","-map_chapters","-1",
  "-c:v","libx264","-preset","veryfast","-crf","19","-pix_fmt","yuv420p","-threads","4",
  "-vf","setsar=1","-fps_mode","passthrough","-movflags","+faststart",path];
 const child=spawn(mediaTool("ffmpeg"),args,{windowsHide:true,stdio:["pipe","ignore","pipe"]});
 let stderr="",pipeError:Error|undefined,received=0;
 child.stderr.setEncoding("utf8").on("data",chunk=>{stderr=(stderr+chunk).slice(-1800)});
 // EPIPE is reported by write callback; always consume the stream error too.
 child.stdin.on("error",error=>{pipeError=error});
 const done=new Promise<{code:number|null;error?:Error}>(resolve=>{
  child.once("error",error=>{aborted.abort(error);resolve({code:null,error})});
  child.once("close",code=>{if(code!==0||received!==result.frames)aborted.abort(new Error("影棚编码提前结束"));resolve({code})});
 });
 const stop=()=>{child.kill();child.stdin.destroy()};
 signal.addEventListener("abort",stop,{once:true});
 if(signal.aborted)stop();
 const timer=setTimeout(()=>aborted.abort(new Error("影棚导出超过 1 小时")),jobDeadline);
 timer.unref();
 try {
  await capture({base,stage,frames:result.frames,fps:result.fps,signal,render_mode:result.render_mode,...(result.render_mode==="raster"&&{resolution:(result.height+"p") as Resolution})},async(bytes,index,warnings)=>{
   if(warnings?.length)result.warnings=[...new Set([...(result.warnings??[]),...warnings])].slice(0,30);
   signal.throwIfAborted();
   if(index!==received||!Buffer.isBuffer(bytes)||bytes.length<33||bytes.length>storyExportPngLimit||
      bytes.subarray(0,8).toString("hex")!=="89504e470d0a1a0a"||bytes.readUInt32BE(16)!==result.width||
      bytes.readUInt32BE(20)!==result.height)throw Error("影棚帧位或尺寸不符");
   if(pipeError)throw pipeError;
   await new Promise<void>((resolve,reject)=>child.stdin.write(bytes,error=>error?reject(error):resolve()));
   received++;
   result.progress=.94*received/result.frames;
  });
  if(received!==result.frames)throw Error("未生成全部影棚帧");
  child.stdin.end();
  const exit=await done;
  signal.throwIfAborted();
  if(exit.code!==0)throw Error("FFmpeg 影棚编码失败："+(exit.error?.message??stderr.trim()).slice(0,180));
  result.progress=.96;
  // Use the existing strict decode check, then confirm codec and the absence
  // of audio or extra streams. Only certified outputs may become downloadable.
  await verifyVideoOutput(path,result);
  const {streams}=await probeStreams(path);
  if(streams.length!==(mixed?2:1)||streams[0]?.codec_type!=="video"||streams[0]?.codec_name!=="h264"||
   streams[0]?.pix_fmt!=="yuv420p"||Math.abs(Number(streams[0]?.start_time??Infinity))>.002)
    throw Error("影棚 MP4 编码或音轨规格不符");
  if(mixed&&(streams[1]?.codec_type!=="audio"||streams[1]?.codec_name!=="aac"||Math.abs(Number(streams[1]?.duration)-result.duration_seconds)>.055))throw Error("环境声 AAC 与影片时长不一致");
  signal.throwIfAborted();
 } catch(error) {
  stop();await done;
  throw error;
 } finally {
  clearTimeout(timer);
  signal.removeEventListener("abort",stop);
  if(mixed)await unlink(mixed).catch(()=>{});
 }
}

export class StoryStageExports {
 private jobs=new Map<string,Job>();
 private starting=false;
 constructor(private ctx:Context,private capture:Capture=process.platform==="win32"?captureStoryStageFramesViaNode:captureStoryStageFrames){}
 file(id:string){
  const job=this.jobs.get(id);
  return job?.result.state==="ready"?job.path:undefined;
 }
 private async finish(job:Job,stage:StoryStage){
  const {result}=job;
  try {
   await render(job,this.ctx.base,stage,this.capture,this.ctx.library);
   const info=await lstat(job.path);
   if(!info.isFile()||!info.size)throw Error("影棚 MP4 文件无效");
   job.controller.signal.throwIfAborted();
   result.bytes=info.size;result.progress=1;result.state="ready";
  } catch(error){
   result.state=job.cancelRequested?"cancelled":"failed";
   result.error=job.cancelRequested?"已取消":publicStorySoundError(error instanceof Error?error.message:"影棚视频导出失败");
   await unlink(resolve(dirname(job.path),"environment.wav")).catch(()=>{});
   await this.remove(job.path);
  } finally {
   setTimeout(()=>{
    this.jobs.delete(result.id);
    void this.remove(job.path);
   },ttl).unref();
  }
 }
 private async remove(path:string){
  await unlink(path).catch(()=>{});
  await rmdir(dirname(path)).catch(()=>{});
 }
 async close(){
  for(const job of this.jobs.values())if(job.result.state==="working"){job.cancelRequested=true;job.controller.abort();}
  await Promise.allSettled([...this.jobs.values()].flatMap(job=>job.completion?[job.completion]:[]));
 }
 async handle(body:unknown):Promise<Result>{
  const args=requestSchema.parse(body);
  if(args.op==="status"||args.op==="cancel"){
   const job=this.jobs.get(args.id);
   if(!job)throw Error("影棚导出任务已过期，请重新导出。");
   if(args.op==="cancel"&&job.result.state==="working"){job.cancelRequested=true;job.controller.abort();}
   return {...job.result};
  }
  if(this.starting||[...this.jobs.values()].some(job=>job.result.state==="working"))throw Error("已有影棚视频正在导出，请稍后重试。");
  this.starting=true;
  try{
   // Request a committed current stage from the application, not caller-supplied
   // scene data or a guessed filename. Parse clones it before any async work.
   const {revision,stage}=snapshotSchema.parse(await this.ctx.readStage(args.project_id));
   if(revision!==args.expected_revision)throw Error("剧情影棚已有新修订，请重新保存场景后再导出");
   const plan=planStoryStageExport(stage.duration,args.fps,args.render_mode,args.resolution);
   const folder=resolve(this.ctx.data,"story-stage-exports");
   await mkdir(folder,{recursive:true});
   const folderInfo=await lstat(folder);
   if(!folderInfo.isDirectory()||folderInfo.isSymbolicLink()||
      resolve(await realpath(this.ctx.data),"story-stage-exports")!==await realpath(folder))
    throw Error("影棚导出目录无效");
   // Reclaim only expired regular UUID jobs and their sole owned filename.
   // Never recursively delete directories, follow links, or touch deliverables.
   for(const name of await readdir(folder)){
    if(!/^[a-f0-9-]{36}$/.test(name)||this.jobs.has(name))continue;
    const dir=resolve(folder,name),info=await lstat(dir).catch(()=>null);
    if(!info?.isDirectory()||info.isSymbolicLink()||Date.now()-info.mtimeMs<=ttl)continue;
    const children=await readdir(dir).catch(()=>[]);
    if(children.length===0){await rmdir(dir).catch(()=>{});continue;}
    if(children.length!==1||children[0]!==name+".mp4")continue;
    const file=resolve(dir,children[0]),media=await lstat(file).catch(()=>null);
    if(media?.isFile()&&Date.now()-media.mtimeMs>ttl)await this.remove(file);
   }
   // Ensure missing media tools fail before a background job is created.
   mediaTool("ffmpeg");mediaTool("ffprobe");
   // Exclusive ownership; ffmpeg -n independently prevents replacement.
   const id=randomUUID(),jobDir=resolve(folder,id),path=resolve(jobDir,id+".mp4");
   await mkdir(jobDir,{mode:0o700});
   const result:Result={id,project_id:args.project_id,revision,state:"working",progress:0,...plan};
   const job:Job={result,controller:new AbortController(),path,cancelRequested:false};
   this.jobs.set(id,job);
   job.completion=this.finish(job,stage);
   return {...result};
  } finally {this.starting=false;}
 }
}

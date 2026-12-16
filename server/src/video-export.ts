import { randomUUID } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { mkdir, readdir, stat, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { mediaTool } from "../../scripts/lib/video-output.mjs";
import { reviewEditAsset, reviewEditRunId } from "../../shared/review-video-edit";
import { videoExportSize, videoQualities } from "../../shared/export-timing.mjs";
import { reviewExportSource, type ReviewVideoContext } from "./review-video-edit";

const exec = promisify(execFile);
const fileInput = ["-protocol_whitelist","file","-format_whitelist","mov,matroska,webm"];
const source = {run_id:reviewEditRunId, source:reviewEditAsset};
const requestSchema = z.discriminatedUnion("op",[
  z.strictObject({op:z.literal("info"),...source}),
  z.strictObject({op:z.literal("start"),...source,quality:z.enum(["480p","720p","1080p","1440p","2160p"])}),
  z.strictObject({op:z.literal("status"),id:z.uuid()}),
  z.strictObject({op:z.literal("cancel"),id:z.uuid()}),
]);
type Quality = keyof typeof videoQualities;
type Result = {id:string;quality:Quality;state:"working"|"ready"|"failed"|"cancelled";progress:number;
  width:number;height:number;bytes?:number;error?:string};
type Job = {result:Result; controller:AbortController; path:string};
const ttl=60*60*1000;

export async function inspectExportSource(path:string) {
  const {stdout}=await exec(mediaTool("ffprobe"),["-v","error",...fileInput,"-show_entries",
    "format=duration,size:stream=codec_type,width,height,avg_frame_rate,duration,sample_aspect_ratio:stream_side_data=rotation:stream_disposition=attached_pic",
    "-of","json",path],{windowsHide:true,timeout:15000,maxBuffer:128000})
    .catch(()=>{throw Error("无法读取这段视频，请检查原片和本机 FFprobe。")});
  const info=JSON.parse(stdout);
  const video=info.streams?.find((s:{codec_type:string;disposition?:{attached_pic?:number}})=>s.codec_type==="video"&&!s.disposition?.attached_pic);
  const seconds=Number(video?.duration)||Number(info.format?.duration);
  if(!video||!(video.width>=2&&video.height>=2&&seconds>0&&Number.isFinite(seconds)))throw Error("无法确认原片的时长或尺寸。");
  const rotate=video.side_data_list?.some((s:{rotation:number})=>Math.abs(s.rotation%180)===90);
  const [num,den]=String(video.avg_frame_rate).split("/").map(Number);
  const [sx,sy]=String(video.sample_aspect_ratio).split(":").map(Number);
  const width=Math.round(video.width*(sx&&sy?sx/sy:1)),height=Number(video.height);
  return {width:rotate?height:width,height:rotate?width:height,seconds,
    fps:den&&num?Number((num/den).toFixed(3)):0,bytes:Number(info.format.size),
    audio:info.streams.some((s:{codec_type:string})=>s.codec_type==="audio")};
}

async function encode(job:Job,path:string,seconds:number) {
  const out=job.result,q=videoQualities[out.quality],signal=job.controller.signal;
  const args=["-nostdin","-hide_banner","-v","error","-xerror","-n",...fileInput,"-i",path,
    "-map","0:V:0","-map","0:a:0?","-map_metadata","-1","-map_chapters","-1",
    "-vf","scale="+out.width+":"+out.height+":flags=lanczos,setsar=1",
    "-fps_mode","passthrough","-c:v","libx264","-preset","veryfast","-crf",String(q.crf),
    "-pix_fmt","yuv420p","-threads","4","-c:a","aac","-b:a",q.audio+"k",
    "-movflags","+faststart","-progress","pipe:1","-nostats",job.path];
  await new Promise<void>((done,fail)=>{
    const child=spawn(mediaTool("ffmpeg"),args,{windowsHide:true,stdio:["ignore","pipe","ignore"]});
    const stop=()=>{child.kill()};
    const timer=setTimeout(stop,2*60*60*1000);
    signal.addEventListener("abort",stop,{once:true});
    if(signal.aborted)stop();
    child.stdout.on("data",(chunk:Buffer)=>{
      const match=/out_time_us=(\d+)/.exec(chunk.toString());
      if(match)out.progress=Math.min(98,Math.floor(Number(match[1])/1e4/seconds));
    });
    child.once("error",()=>fail(Error("无法启动 FFmpeg，请检查本机媒体工具。")));
    child.once("close",code=>{
      clearTimeout(timer);signal.removeEventListener("abort",stop);
      if(code===0)done();else fail(Error("导出中断，请检查原片、磁盘空间或尝试更低的品质。"));
    });
  });
}

export class VideoExports {
  private jobs=new Map<string,Job>();
  private starting=false;
  constructor(private ctx:ReviewVideoContext){}
  file(id:string) {
    const job=this.jobs.get(id);
    return job?.result.state==="ready"?job.path:undefined;
  }
  private async finish(job:Job,path:string,media:Awaited<ReturnType<typeof inspectExportSource>>) {
    const result=job.result;
    try {
      await encode(job,path,media.seconds);
      const actual=await inspectExportSource(job.path);
      if(actual.width!==result.width||actual.height!==result.height||media.audio!==actual.audio||
        Math.abs(media.seconds-actual.seconds)>Math.max(.12,1/(media.fps||24)))throw Error("导出后尺寸、时长或音轨不符，请改用原片。");
      if(job.controller.signal.aborted)throw Error("已取消");
      result.state="ready";result.progress=100;result.bytes=actual.bytes;
    } catch(error) {
      result.state=job.controller.signal.aborted?"cancelled":"failed";
      result.error=result.state==="cancelled"?"已取消":error instanceof Error?error.message:"视频导出失败";
      await unlink(job.path).catch(()=>{});
    } finally {
      setTimeout(()=>{
        this.jobs.delete(result.id);
        void unlink(job.path).catch(()=>{});
      },ttl).unref();
    }
  }
  async handle(body:unknown) {
    const args=requestSchema.parse(body);
    if(args.op==="cancel"||args.op==="status"){
      const job=this.jobs.get(args.id);
      if(!job)throw Error("导出任务已过期，请重新导出。");
      if(args.op==="cancel"&&job.result.state==="working")job.controller.abort();
      return job.result;
    }
    const path=await reviewExportSource(this.ctx,args.run_id,args.source);
    const media=await inspectExportSource(path);
    if(args.op==="info")return media;
    if(this.starting||[...this.jobs.values()].some(j=>j.result.state==="working"))throw Error("已有视频正在导出，请稍后重试。");
    this.starting=true;
    try {
      const folder=resolve(this.ctx.data,"video-exports");
      await mkdir(folder,{recursive:true});
      // Reclaim exports left over after an application restart.
      for(const file of await readdir(folder)){
        if(!/^[a-f0-9-]{36}\.mp4$/.test(file)||this.jobs.has(file.slice(0,-4)))continue;
        const old=resolve(folder,file);
        if(await stat(old).then(s=>Date.now()-s.mtimeMs>ttl,()=>false))await unlink(old).catch(()=>{});
      }
      const id=randomUUID();
      const result:Result={id,quality:args.quality,state:"working",progress:0,...videoExportSize(media.width,media.height,args.quality)};
      const job={result,controller:new AbortController(),path:resolve(folder,id+".mp4")};
      this.jobs.set(id,job);
      void this.finish(job,path,media);
      return result;
    } finally { this.starting=false; }
  }
}

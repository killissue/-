import {execFile} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {promisify} from "node:util";
import {mediaTool} from "../../../../scripts/lib/video-output.mjs";
import type {FixedRegion,StyleObservation} from "../../../../shared/style-observation";

const exec=promisify(execFile);
const width=128, height=72, stride=width*height*3;
const options={timeout:12_000,windowsHide:true};
const input=["-v","error","-protocol_whitelist","file,pipe"];
const raw=["-map","0:V:0","-an","-c:v","rawvideo","-threads","1","-fps_mode","passthrough"];

export function allowsTrialSize(w:number,h:number) {
  return Number.isInteger(w)&&Number.isInteger(h)&&Math.min(w,h)>0&&
    Math.max(w,h)<=1920&&Math.min(w,h)<=1080;
}

// Frame numbers stay on the native decoded timeline. Only the spatial grid is
// reduced. A large difference is a request for review, never an aesthetic vote.
function observe(data:Buffer,times:number[],fixed?:FixedRegion):StyleObservation {
  if (fixed && fixed.end_frame>times.length) throw Error("固定区域检查窗口超出试样帧数");
  const [x,y,w,h]=fixed?.roi ?? [0,0,1,1];
  const left=Math.floor(x*width), top=Math.floor(y*height);
  const right=Math.min(width,Math.ceil((x+w)*width)), bottom=Math.min(height,Math.ceil((y+h)*height));
  const region={changed_frames:0,first_changed:[] as number[],max_difference:0};
  let peak_frame:number|null=null, peak_change=0, last=0;
  function difference(p:number,q:number) {
    return Math.max(Math.abs(data[p]!-data[q]!),Math.abs(data[p+1]!-data[q+1]!),Math.abs(data[p+2]!-data[q+2]!));
  }
  for(let i=1;i<times.length;i++){
    const start=i*stride;
    let changed=0;
    for(let p=start;p<start+stride;p+=3) if(difference(p,p-stride)>16)changed++;
    const activity=changed/(width*height);
    if(activity>peak_change){peak_change=activity;peak_frame=i;}
    if(activity>0.001)last=i;
    if(!fixed || i<=fixed.first_frame || i>=fixed.end_frame)continue;
    let delta=0;
    for(let row=top;row<bottom;row++)for(let col=left;col<right;col++){
      const pos=(row*width+col)*3;
      if(difference(start+pos,fixed.first_frame*stride+pos)>32)delta++;
    }
    const fraction=delta/((bottom-top)*(right-left));
    region.max_difference=Math.max(region.max_difference,fraction);
    if(fraction>0.5){
      region.changed_frames++;
      if(region.first_changed.length<12)region.first_changed.push(i);
    }
  }
  return {frames:times.length,peak_frame,peak_change,
    quiet_tail_ms:Math.round(times[times.length-1]!-times[last]!),...(fixed&&{region})};
}

// Split one decode into exact full-resolution hashes and a small RGB stream.
// The source is only measured, so its timing manifest can use the smaller grid.
export async function inspectStyleVideo(file:string,fixed?:FixedRegion,source?:{start:number;end:number}) {
  let format="";
  if(!source){
    const {stdout}=await exec(mediaTool("ffprobe"),[...input,"-select_streams","V:0",
      "-show_entries","stream=width,height,avg_frame_rate:format=duration","-of","json",file],{...options,maxBuffer:60_000});
    const probe=JSON.parse(stdout),[stream]=probe.streams??[], duration=Number(probe.format?.duration);
    if(!stream||!Number.isFinite(duration)||duration<=0||duration>20||!allowsTrialSize(stream.width,stream.height))
      throw Error("视频对照先用不超过 20 秒、1080p 的横版或竖版短样");
    format=JSON.stringify([stream.width,stream.height,stream.avg_frame_rate]);
  }
  const dir=await mkdtemp(join(tmpdir(),"director-style-"));
  try{
    const manifest=join(dir,"frames.sha");
    const scale=["-vf","scale=128:72:flags=area"];
    const range=source?["-ss",String(source.start),"-t",String(source.end-source.start)]:[];
    const {stdout}=await exec(mediaTool("ffmpeg"),[...input,"-xerror","-nostdin","-filter_threads","1",
      ...range,"-i",file,...raw,...(source?scale:[]),"-pix_fmt","yuv444p","-enc_time_base","-1",
      "-f","framehash","-hash","sha256",manifest,...raw,...scale,"-pix_fmt","rgb24","-f","rawvideo","-"],
      {...options,encoding:"buffer",maxBuffer:stride*3000});
    const log=await readFile(manifest,"utf8");
    const tb=log.match(/^#tb 0:\s*(\d+)\/(\d+)/m);
    const step=tb && 1000*Number(tb[1])/Number(tb[2]);
    const rows=log.split(/\r?\n/).filter(line=>line && !line.startsWith("#")).map(line=>line.split(","));
    if(!rows.length || !step || !Number.isFinite(step) || stdout.length!==rows.length*stride)
      throw Error("对照没有可解码画面帧或时间轴不一致");
    const times:number[]=[], hash=createHash("sha256");
    for(const row of rows){
      const digest=row[5]?.trim(), time=Number(row[2])*step;
      if(!digest || !/^[a-f0-9]{64}$/.test(digest) || !Number.isFinite(time) || time<(times.at(-1)??-Infinity))
        throw Error("视频帧指纹或时间戳无效");
      hash.update(digest);
      times.push(time);
    }
    const timeline=times.map(value=>Math.round((value-times[0]!)*1000));
    return {format:format+JSON.stringify(timeline),hash:hash.digest("hex"),observation:observe(stdout,times,fixed)};
  } finally { await rm(dir,{recursive:true,force:true}); }
}

// Delivery windows use decoded output indices, including for VFR. Keep only the
// requested frames in memory; never resample time or substitute project FPS.
export async function inspectFixedWindow(file: string, fixed: FixedRegion) {
  const {first_frame:start, end_frame:end} = fixed;
  const count = end - start;
  if (!Number.isSafeInteger(end) || count < 2 || count > 3000) throw Error("固定区域需选 2 到 3000 帧");
  const {stdout} = await exec(mediaTool("ffmpeg"), [...input, "-xerror", "-nostdin", "-filter_threads", "1",
    "-i", file, ...raw, "-vf", `trim=start_frame=${start}:end_frame=${end},scale=128:72:flags=area`,
    "-frames:v", String(count), "-pix_fmt", "rgb24", "-f", "rawvideo", "-"],
    {...options, timeout:60_000, encoding:"buffer", maxBuffer:stride*count});
  if (stdout.length !== stride * count) throw Error("固定区域检查窗口超出成片帧数");
  const region = observe(stdout, Array.from({length:count}, (_,i)=>i),
    {...fixed, first_frame:0, end_frame:count}).region!;
  return {...region, first_changed:region.first_changed.map(i=>i+start)};
}

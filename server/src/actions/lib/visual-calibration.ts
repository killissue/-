// The first ruler describes a reproducible SDR display-code proxy, not artistic quality.
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {ffmpegVersion, mediaTool, probeStreams} from "../../../../scripts/lib/video-output.mjs";
import {displayLumaCode} from "../../../../shared/display-luma";
import type {VisualCalibration} from "../../../../shared/reference-measurement";
import {measurePalette,verifyPalette,type PaletteEntry,type Rgb} from "../../../../shared/color-measurement";

const exec = promisify(execFile);
const width=128, height=72, bytes=width*height*3;
const method="ffmpeg-seek-first-frame-area-rgb24-code709/v1";
type VideoInfo={width:number;height:number;duration_seconds:number;sample_aspect_ratio:string;color:string;hdr:boolean};
type Metric=keyof VisualCalibration["tolerances_pp"];
type Values=Record<Metric,number>;
export async function calibrationInfo(file:string):Promise<VideoInfo> {
  const info=await probeStreams(file);
  const v=info.streams?.find((s:{codec_type:string})=>s.codec_type==="video");
  const duration_seconds=Number(v?.duration)||Number(info.format?.duration);
  if(!v?.width||!v?.height||!(duration_seconds>0))throw Error("无法核对视觉量尺的视频规格");
  const tags=[v.color_space,v.color_transfer,v.color_primaries,v.color_range].map(x=>x||"unknown");
  return {width:v.width,height:v.height,duration_seconds,
    sample_aspect_ratio:!v.sample_aspect_ratio||v.sample_aspect_ratio==="N/A"?"1:1":v.sample_aspect_ratio,
    color:tags.join("/"),hdr:["smpte2084","arib-std-b67"].includes(v.color_transfer)};
}

export function visualFrameValues(data:Uint8Array,roi:VisualCalibration["roi"]):Values {
  if(data.length!==bytes)throw Error("视觉量尺帧尺寸错误");
  const [x,y,w,h]=roi;
  const left=Math.floor(x*width),top=Math.floor(y*height);
  const right=Math.min(width,Math.ceil((x+w)*width)),bottom=Math.min(height,Math.ceil((y+h)*height));
  let n=0,sum=0,dark=0,black=0;
  for(let row=top;row<bottom;row++)for(let col=left;col<right;col++){
    const k=(row*width+col)*3,r=data[k]!,g=data[k+1]!,b=data[k+2]!;
    const code=displayLumaCode(r,g,b);
    sum+=code;
    if(code<=32)dark++;
    if(Math.max(r,g,b)<=4)black++;
    n++;
  }
  if(!n)throw Error("视觉量尺区域没有采样点");
  return {mean_luminance:100*sum/n/255,dark_ratio:100*dark/n,pure_black_ratio:100*black/n};
}
async function sample(file:string,start:number,plan:VisualCalibration){
  const offsets=Array.from({length:plan.sample_count},(_,i)=>Math.floor((i+.5)*plan.duration_ms/plan.sample_count));
  const frames:{requested_ms:number;values:Values}[]=[];
  const pixels:Rgb[]=[];
  for(const offset of offsets){
    const at_ms=start+offset;
    const {stdout}=await exec(mediaTool("ffmpeg"),["-v","error","-xerror","-nostdin","-protocol_whitelist","file,pipe",
      "-ss",(at_ms/1000).toFixed(3),"-noautorotate","-i",file,"-map","0:V:0","-an","-filter_threads","1",
      "-vf","scale=128:72:flags=area","-frames:v","1","-c:v","rawvideo","-threads","1","-pix_fmt","rgb24","-f","rawvideo","-"],
      {timeout:12000,maxBuffer:bytes*2,encoding:"buffer",windowsHide:true});
    if(stdout.length!==bytes)throw Error("指定视觉窗口没有可解码画面");
    frames.push({requested_ms:at_ms,values:visualFrameValues(stdout,plan.roi)});
    const [rx,ry,rw,rh]=plan.roi;
    for(let row=Math.floor(ry*height);row<Math.min(height,Math.ceil((ry+rh)*height));row++)
      for(let col=Math.floor(rx*width);col<Math.min(width,Math.ceil((rx+rw)*width));col++){
        const k=(row*width+col)*3;pixels.push([stdout[k]!,stdout[k+1]!,stdout[k+2]!]);}
  }
  const metrics=Object.fromEntries(Object.keys(frames[0]!.values).map(key=>[key,
    frames.reduce((sum,item)=>sum+item.values[key as Metric],0)/frames.length])) as Values;
  return {frames,metrics,palette:measurePalette(pixels)};
}
export async function calibrateVisual(reference:string,output:string,plan:VisualCalibration,start:number) {
  const [a,b]=await Promise.all([calibrationInfo(reference),calibrationInfo(output)]);
  const metadata={method,grid:[width,height],thresholds:{dark_code:32,pure_black_max_rgb_code:4},
    reference_info:a,actual_info:b,reference_start_ms:plan.reference_start_ms,actual_start_ms:start,plan};
  if(a.hdr||b.hdr||a.color!==b.color||a.sample_aspect_ratio!=="1:1"||b.sample_aspect_ratio!=="1:1"||
    a.width*b.height!==b.width*a.height)
    return {...metadata,status:"incomparable" as const,reason:"画幅、色彩标记或像素纵横比不相容，或含 HDR；未打分"};
  if(plan.reference_start_ms+plan.duration_ms>a.duration_seconds*1000+1e-6||start+plan.duration_ms>b.duration_seconds*1000+1e-6)
    return {...metadata,status:"incomparable" as const,reason:"双方无法覆盖同长度取样窗口；未打分"};
  const expected=await sample(reference,plan.reference_start_ms,plan);
  const actual=await sample(output,start,plan);
  const colorKeys=["mean_delta_e","max_delta_e","coverage_drift"] as const;
  const checks=Object.entries(plan.tolerances_pp)
    .filter(([key])=>!(colorKeys as readonly string[]).includes(key))
    .map(([key,tolerance])=>{
    const target=expected.metrics[key as Metric], value=actual.metrics[key as Metric], delta=value-target;
    return {metric:key,unit:"percentage-point",target,actual:value,delta,tolerance,
      result:Math.abs(delta)<=tolerance+1e-9?"within":"outside"};
  });
  const color=verifyPalette(expected.palette,actual.palette);
  for(const key of colorKeys){
    const tolerance=plan.tolerances_pp[key];
    if(tolerance===undefined)continue;
    const value=color[key];
    checks.push({metric:key,unit:key==="coverage_drift"?"fraction":"delta-e",target:0,actual:value,delta:value,tolerance,
      result:value<=tolerance+1e-9?"within":"outside"});
  }
  return {...metadata,status:"measured" as const,ffmpeg_version:await ffmpegVersion(),reference:expected,actual,checks,color_verify:color,
    // RGB code-value luma estimate, neither linear-light luminance nor an aesthetic grade.
    note:"同长窗口等距中心点向后取第一解码帧、编码画面方向、面积缩采样。亮度为显示 RGB 编码值 Y′ 代理量；暗部及纯黑阈值固定。仅建议，不是审美评分。"};
}

// Low-resolution decoded display-code proxy. No aesthetic judgement and no
// inference about the renderer's seekability from an encoded file.
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {mediaTool} from "./video-output.mjs";
const exec=promisify(execFile), width=96,height=54,channels=3,bytes=width*height*channels;
const round=n=>Math.round(n*1e6)/1e6;
const p90=values=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*.9)-1];
function delta(a,b){
  let sum=0; for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i]);
  return 100*sum/(a.length*255);
}
function accel(a,b,c){
  let sum=0;for(let i=0;i<a.length;i++)sum+=Math.abs(c[i]-2*b[i]+a[i]);
  return 100*sum/(a.length*255);
}
export function loopPixelDiagnostics(frames){
  if(frames.length<3||frames.some(f=>f.length!==bytes))throw Error("循环接缝至少需要三帧完整 RGB24 画面");
  const n=frames.length,first=frames[0],last=frames[n-1];
  const diffs=[],accels=[];
  for(let i=1;i<n;i++)diffs.push(delta(frames[i-1],frames[i]));
  for(let i=1;i<n-1;i++)accels.push(accel(frames[i-1],frames[i],frames[i+1]));
  const seam=delta(last,first),transitionP90=p90(diffs);
  const before=accel(frames[n-2],last,first),after=accel(last,first,frames[1]),motionP90=p90(accels);
  // A half-open cycle compares the last encoded frame to the first, not
  // mandatory equality or a duplicated endpoint. A small tolerance avoids
  // mistaking quantization noise for a discontinuity; all raw values remain.
  const tolerance_pp=.05;
  const positionOutlier=seam>transitionP90+tolerance_pp;
  const movementOutlier=Math.max(before,after)>motionP90+tolerance_pp;
  return {method:"decode-rgb24-area-loop/v1",grid:[width,height],frames:n,
    seam_delta_pp:round(seam),interior_delta_p90_pp:round(transitionP90),
    seam_velocity_before_pp:round(before),seam_velocity_after_pp:round(after),
    interior_velocity_p90_pp:round(motionP90),tolerance_pp,
    position_outlier:positionOutlier,movement_outlier:movementOutlier,
    static_proxy:transitionP90<=tolerance_pp,
    note:"仅比较缩采样显示RGB编码值及其相邻差分，不等于光流或物体速度；p90是同片内部运动基准，异常只提示观察，不判定无缝或审美。"};
}
/** @param {string} file @param {number} expectedFrames @param {number} [startFrame] */
export async function inspectLoopVideo(file,expectedFrames,startFrame=undefined){
  if(!Number.isInteger(expectedFrames)||expectedFrames<3||expectedFrames>1800)throw Error("循环量尺支持3–1800帧");
  if(startFrame!==undefined&&(!Number.isSafeInteger(startFrame)||startFrame<0))throw Error("循环量尺起帧无效");
  const filter=(startFrame===undefined?"":`select=between(n\\,${startFrame}\\,${startFrame+expectedFrames-1}),`)+`scale=${width}:${height}:flags=area`;
  const {stdout}=await exec(mediaTool("ffmpeg"),["-v","error","-xerror","-nostdin","-protocol_whitelist","file,pipe","-noautorotate","-threads","2","-i",file,
    "-map","0:V:0","-an","-sn","-dn","-filter_threads","1","-vf",filter,
    "-frames:v",String(expectedFrames+1),"-fps_mode","passthrough","-threads","1","-c:v","rawvideo","-pix_fmt","rgb24","-f","rawvideo","pipe:1"],
    {timeout:30000,maxBuffer:(expectedFrames+2)*bytes+1024,encoding:"buffer",windowsHide:true});
  if(stdout.length!==expectedFrames*bytes)throw Error("循环量尺解码帧数与已冻结试拍不一致");
  return loopPixelDiagnostics(Array.from({length:expectedFrames},(_,i)=>stdout.subarray(i*bytes,(i+1)*bytes)));
}

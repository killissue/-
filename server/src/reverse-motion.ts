import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { z } from "zod";
import { mediaTool } from "../../scripts/lib/video-output.mjs";
import { motionFps, motionRegion } from "../../shared/motion-reference";
import { reverseSourceSchema } from "../../shared/reverse-engineering";
import { position } from "../../shared/trajectory.mjs";
import { analyzeDecoded, decodeMotionRange, motionThumbnail, subjectCenter } from "./motion-analysis";
import { getReverseClip,referenceHash } from "./reverse-video";

export const studyInput = z.strictObject({ source: reverseSourceSchema, region: motionRegion });
type Input = z.output<typeof studyInput>;
type Sample = [number, number, number]; // frame, normalized x and y
const rounding = (n:number) => Math.round(n * 1e6) / 1e6;
const hash = (data:Buffer|string) => createHash("sha256").update(data).digest("hex");
const holdout = (frame:number, count:number) => frame % 4 === 2 && frame < count - 1;

// Break the line at the largest time-aligned residual. Held-out centers are never keys.
export function fitTrajectory(samples:Sample[], width:number, height:number) {
  const frames = samples.length;
  const track = { fps:motionFps, frames, keys:[samples[0]!, samples[frames-1]!] };
  const residual = ([i,x,y]:Sample) => {
    const [u,v] = position(track, i / motionFps);
    return Math.hypot((u!-x)*width, (v!-y)*height);
  };
  const limit = Math.min(48, Math.ceil(frames/2));
  while (track.keys.length < limit) {
    let worst = .65, next:Sample|undefined;
    for (const point of samples) {
      if (holdout(point[0],frames)) continue;
      const distance = residual(point);
      if (distance > worst) { worst = distance; next = point; }
    }
    if (!next) break;
    track.keys.push(next);
    track.keys.sort((a,b)=>a[0]-b[0]);
  }
  const errors = samples.map(residual);
  const unseen = errors.filter((_,i)=>holdout(i,frames));
  const rms = (values:number[]) => Math.sqrt(values.reduce((s,x)=>s+x*x,0)/values.length);
  const check = {width, height, heldOut:unseen.length, rms:rounding(rms(errors)),
    heldOutRms:rounding(rms(unseen)), max:rounding(Math.max(...errors)), worst:errors.indexOf(Math.max(...errors))};
  const turns:number[] = [];
  for(let i=1;i<track.keys.length-1;i++){
    const [,a,b]=track.keys[i-1]!, [f,x,y]=track.keys[i]!, [,c,d]=track.keys[i+1]!;
    const dx=(x-a)*width, dy=(y-b)*height, ex=(c-x)*width, ey=(d-y)*height;
    const p=Math.hypot(dx,dy), q=Math.hypot(ex,ey);
    if(Math.min(p,q)>=1.5 && dx*ex+dy*ey < -.65*p*q) turns.push(f);
  }
  return {track, check, turns};
}

export class UntrackedMotion extends Error {
  constructor(message:string, readonly evidence:ReturnType<typeof analyzeDecoded>,readonly stills:{frame:number;thumbnail:string}[]) {super(message);}
}

const busy = new Set<string>();
export async function studyMotion(folder:string, input:Input) {
  const {source,region} = studyInput.parse(input);
  const {start,end,id} = source;
  const clip = await getReverseClip(folder,id);
  if (!clip || end>clip.duration || end-start<.5 || end-start>3.000001)
    throw Error("请在本项目参考片内选取 0.5–3 秒。");
  if (busy.has(folder)) throw Error("本项目正在分析，请稍后重试。");
  busy.add(folder);
  try {
    const file = resolve(folder,id+"."+clip.format);
    if (await referenceHash(file)!==id) throw Error("参考视频已改变，请重新导入。");
    const decoded = await decodeMotionRange(mediaTool("ffmpeg"),file,
      {start,end,region},clip.format==="mp4"?"mov":"matroska");
    const {frames, frameAt, box, width, height}=decoded;
    const untracked=(message:string)=>new UntrackedMotion(message,analyzeDecoded(decoded,{start,end,region},Math.min(40,Math.max(1/40,clip.width/clip.height))),
      [0,Math.floor(frames/2),frames-1].map(frame=>({frame,thumbnail:motionThumbnail(frameAt(frame))})));
    if (frames < 10 || frames < (end-start)*motionFps-1.01) throw Error("片段解码不完整，请缩短范围。");
    const offset=(box.top*width+box.left)*3;
    const background=Array.from(frameAt(0).subarray(offset,offset+3));
    const samples:Sample[] = [];
    let min=Infinity, max=0;
    for (let i=0;i<frames;i++) {
      const point = subjectCenter(frameAt(i),box,background);
      if (!point) throw untracked(`第 ${i} 帧无法分离主体。请框住完整路径，四周留出纯色背景，避开切镜和遮挡。`);
      min=Math.min(min,point.count);
      max=Math.max(max,point.count);
      if (max>min*1.3) throw untracked(`第 ${i} 帧主体面积变化超过 30%，请避开缩放或遮挡。`);
      samples.push([i,rounding((point.x+.5)/width),rounding((point.y+.5)/height)]);
    }
    if (Math.max(...samples.map(([,x,y])=>Math.hypot((x-samples[0]![1])*width,(y-samples[0]![2])*height)))<3)
      throw untracked("未检测到足够位移，请换一个运动更明显的片段。");
    const fit=fitTrajectory(samples,width,height);
    const {check}=fit;
    const usable=check.heldOutRms<=1.5 && check.max<=3;
    const model={schema:"forma-motion/v1",source,region,...fit};
    const key=hash(JSON.stringify(model));
    return {...model,key,usable,samples,images:Array.from({length:frames},(_,i)=>motionThumbnail(frameAt(i)))};
  } finally { busy.delete(folder); }
}
export type MotionStudy=Awaited<ReturnType<typeof studyMotion>>;

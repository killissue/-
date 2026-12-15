import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {createHash,randomUUID} from "node:crypto";
import {readFile,writeFile,rename,rm,stat} from "node:fs/promises";
import {resolve} from "node:path";
import {getReverseClip} from "./reverse-video";
import {mediaTool} from "../../scripts/lib/video-output.mjs";

const exec=promisify(execFile);
const fps=10,width=96,height=54,stride=width*height*3;
const round=(n:number)=>Math.round(n*1000)/1000;

// RGB bins keep the actual mean of each dominant group, including neutral colours.
function colors(rgb:Buffer) {
  const bins=new Map<number,{n:number;r:number;g:number;b:number}>();
  for(let i=0;i<rgb.length;i+=3){
    const r=rgb[i]!,g=rgb[i+1]!,b=rgb[i+2]!;
    const key=(r>>5)*64+(g>>5)*8+(b>>5);
    const bin=bins.get(key)??{n:0,r:0,g:0,b:0};
    bin.n++;bin.r+=r;bin.g+=g;bin.b+=b;bins.set(key,bin);
  }
  return [...bins.values()].sort((a,b)=>b.n-a.n).slice(0,5).map(bin=>
    "#"+[bin.r,bin.g,bin.b].map(v=>Math.round(v/bin.n).toString(16).padStart(2,"0")).join(""));
}

export function analyzeSamples(rgb:Buffer,duration:number) {
  const n=rgb.length/stride;
  if(!Number.isInteger(n)||n<1||n>1801) throw Error("抽帧数据不完整");
  const frame=(i:number)=>rgb.subarray(i*stride,(i+1)*stride);
  const cuts:number[]=[],changes:{start:number;end:number;peak:number}[]=[];
  for(let i=1;i<n;i++){
    const a=frame(i-1),b=frame(i);
    let diff=0;
    for(let j=0;j<stride;j++) diff+=Math.abs(a[j]!-b[j]!);
    const score=round(diff/(255*stride)),t=i/fps;
    if(t>=duration) break;
    if(score>=.25 && i-(cuts.at(-1)??-2)>=2) cuts.push(i);
    if(score<.055) continue;
    const last=changes.at(-1);
    if(last && t-last.end<=.21) {last.end=t;last.peak=Math.max(last.peak,score)}
    else changes.push({start:(i-1)/fps,end:t,peak:score});
  }
  const starts=[0,...cuts];
  const shots=starts.map((index,i)=>{
    const end=starts[i+1]??n;
    const middle=Math.floor((index+end-1)/2);
    return {start:index/fps,end:starts[i+1]===undefined?duration:end/fps,second:middle/fps,palette:colors(frame(middle))};
  });
  const count=Math.min(12,n);
  const samples=Array.from({length:count},(_,i)=>shots.length>=count?
    shots[Math.round(i*(shots.length-1)/Math.max(1,count-1))]!.second:
    Math.round(i*(n-1)/Math.max(1,count-1))/fps);
  const sheet=Buffer.concat(samples.map(t=>frame(Math.round(t*fps))));
  return {sheet,report:{fps,frames:n,samples,palette:colors(sheet),shots,changes,
    note:"按相邻采样画面的平均色差推断切镜与变化区间。闪光和快速移动可能误判，需结合原片和人工标注复核。"}};
}

type Report=ReturnType<typeof analyzeSamples>["report"];
const pending=new Map<string,Promise<Report>>();
export function sheetName(id:string) {
  if(!/^[a-f0-9]{64}$/.test(id)) throw Error("无效的参考片编号");
  return "analysis-v2-"+id+".jpg";
}
export function reverseAnalysis(folder:string,id:string) {
  const key=resolve(folder,sheetName(id));
  const prior=pending.get(key);
  if(prior) return prior;
  const job=generate(folder,id,key).finally(()=>pending.delete(key));
  pending.set(key,job);
  return job;
}

async function generate(folder:string,id:string,key:string):Promise<Report>{
  const clip=await getReverseClip(folder,id);
  if(!clip) throw Error("参考片不存在");
  const source=resolve(folder,id+"."+clip.format);
  if((await stat(source)).size!==clip.bytes||createHash("sha256").update(await readFile(source)).digest("hex")!==id)
    throw Error("参考片发生变化，请重新导入");
  try{
    const report=JSON.parse(await readFile(key+".json","utf8"));
    if(report?.frames && Array.isArray(report.shots) && (await stat(key)).size>0) return report;
  }catch{/* Regenerate incomplete cache. */}
  const args=["-nostdin","-v","error","-xerror","-protocol_whitelist","file,pipe"];
  const {stdout}=await exec(mediaTool("ffmpeg"),[...args,"-f",clip.format==="mp4"?"mov":"matroska","-i",source,
    "-an","-map","0:V:0","-vf","fps=10,scale=96:54:flags=area","-frames:v","1801","-pix_fmt","rgb24","-f","rawvideo","pipe:1"],
    {encoding:"buffer",maxBuffer:stride*1802,windowsHide:true,timeout:50000});
  const {report}=analyzeSamples(stdout,clip.duration);
  const temp=resolve(folder,"."+randomUUID());
  try{
    const indices=report.samples.map(t=>"eq(n,"+Math.round(t*fps)+")").join("+");
    const pane=clip.width>=clip.height?"384:216":"216:384";
    const grid=clip.width>=clip.height?"4x3":"3x4";
    const filter="fps=10,select='"+indices+"',scale="+pane+":force_original_aspect_ratio=decrease:flags=lanczos,"+
      "pad="+pane+":(ow-iw)/2:(oh-ih)/2,setsar=1,tile="+grid+":padding=3:color=0x34383d";
    await exec(mediaTool("ffmpeg"),[...args,"-f",clip.format==="mp4"?"mov":"matroska","-i",source,
      "-an","-map","0:V:0","-vf",filter,"-frames:v","1","-q:v","2",temp+".jpg"],
      {windowsHide:true,timeout:50000});
    await writeFile(temp+".json",JSON.stringify(report),{flag:"wx"});
    await rename(temp+".jpg",key);
    await rename(temp+".json",key+".json");
    return report;
  }finally{
    await Promise.all([".jpg",".json"].map(ext=>rm(temp+ext,{force:true})));
  }
}

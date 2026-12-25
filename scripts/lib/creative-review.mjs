import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { realpath,stat,readFile,writeFile } from "node:fs/promises";
import { resolve,relative,isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { mediaTool } from "./media-tools.mjs";

const root=fileURLToPath(new URL("../../",import.meta.url));
const execute=promisify(execFile);
const limits={timeout:15000,windowsHide:true,maxBuffer:1500000};

export async function reviewEvidence(context){
  const output={};
  try {
    const {matches,signature,echoes}=await import("../../shared/creative-review.ts");
    const plan=context.frozen_plan;
    const scenes=Array.isArray(plan.scenes)?plan.scenes:[];
    output.repeated_descriptions=echoes(scenes).slice(0,6).map(([text,ids])=>({
      text:text.slice(0,100),scenes:ids.slice(0,12).map(i=>scenes[i].id)
    }));
    const batch=context.latest_batch;
    const files=batch?.outputs?.filter(o=>/^deliverables\/.+\.(mp4|webm)$/i.test(o.ref))??[];
    if(!files.length)return output;
    const ref=files[0].ref;
    const path=await realpath(resolve(root,ref));
    const local=relative(await realpath(resolve(root,"deliverables")),path);
    if(local.startsWith("..")||isAbsolute(local))return output;
    // Only reuse evidence for this exact media revision and its frozen scene timing.
    const stamp=async file=>{
      const info=await stat(file);
      return [info.size,info.mtimeMs,info.ctimeMs];
    };
    const key=createHash("sha256").update(JSON.stringify([
      "expression-v1",path,await stamp(path),await stamp(path.replace(/\.(mp4|webm)$/i,".srt")).catch(()=>null),
      plan.fps,scenes,batch.covers
    ])).digest("hex");
    const cache=resolve(root,"work","expression-review",key+".json");
    try{
      const saved=JSON.parse(await readFile(cache,"utf8"));
      const manifest=JSON.parse(await readFile(saved.expression.manifest,"utf8"));
      if(manifest.video===path && manifest.pages.length>0){
        await Promise.all(manifest.pages.map(file=>stat(file)));
        return {...saved,visual:{...saved.visual,ref}};
      }
    }catch{/* Uncached or incomplete review. */}
    const probe=await execute(mediaTool("ffprobe"),["-v","error","-protocol_whitelist","file","-show_entries","format=duration","-of","csv=p=0",path],limits);
    const duration=Number(probe.stdout.trim());
    if(!Number.isFinite(duration)||duration<=0)return output;
    const count=Math.min(100,Math.max(3,Math.ceil(duration/6)));
    const step=duration/count;
    const pending=stillness(path,duration).catch(()=>({note:"连续帧检测不可用，未判定静止。"}));
    const {stdout}=await execute(mediaTool("ffmpeg"),["-v","error","-protocol_whitelist","file","-i",path,
      "-vf",`fps=${count}/${duration},scale=64:36:flags=area`,"-frames:v",String(count),"-an","-pix_fmt","rgba","-f","rawvideo","pipe:1"],{...limits,encoding:"buffer"});
    const stride=64*36*4;
    const samples=Array.from({length:Math.floor(stdout.length/stride)},(_,i)=>({
      time:Math.round((i+.5)*step*10)/10,thumb:"",
      vector:signature(stdout.subarray(i*stride,(i+1)*stride),64,36)
    }));
    const pairs=matches(samples);
    output.stillness=await pending;
    output.expression=await import("./expression-review.mjs")
      .then(m=>m.expressionReview(root,path,context,duration))
      .catch(()=>({note:"图版生成未完成，勿仅凭重复与静止统计判断画面表达。"}));
    output.visual={ref,samples:samples.length,similar_pairs:pairs.length,
      examples_seconds:pairs.slice(0,8).map(({left,right})=>[left.time,right.time]),
      note:"仅比较首条本地成片非相邻采样的中部轮廓，时间为片内秒数。优先核对原片与台词，不据此断定重复或语义错位。"};
    if(output.expression?.manifest&&output.stillness?.whole){
      await writeFile(cache,JSON.stringify(output)).catch(()=>{});
    }
  } catch {
    output.note="本次未取得完整抽帧证据，仍可按创作意图审片。";
  }
  return output;
}
export function intervals(log,duration){
  const spans=[];
  let start;
  for(const event of log.matchAll(/lavfi\.freezedetect\.freeze_(start|end)=([0-9.e+-]+)/g)){
    const t=Number(event[2]);
    if(!Number.isFinite(t))continue;
    if(event[1]==="start")start=t;
    else if(start!==undefined){
      if(t>start)spans.push([start,t]);
      start=undefined;
    }
  }
  if(start!==undefined&&duration>start)spans.push([start,duration]);
  return {count:spans.length,longest_seconds:spans.sort((a,b)=>(b[1]-b[0])-(a[1]-a[0]))
    .slice(0,8).map(span=>span.map(value=>Math.round(value*100)/100))};
}

export async function stillness(path,duration){
  // Inspect all decoded frames. Independent metadata streams prevent overlapping spans being combined.
  const filter="[0:v:0]setpts=PTS-STARTPTS,scale=320:-2,split[a][b];"+
    "[a]freezedetect=n=0.0003:d=2,metadata=print:file=-,nullsink;"+
    "[b]crop=iw:ih*0.68:0:ih*0.16,freezedetect=n=0.0003:d=2,metadata=print";
  const {stdout,stderr}=await execute(mediaTool("ffmpeg"),["-hide_banner","-nostats","-protocol_whitelist","file",
    "-i",path,"-filter_complex",filter,"-an","-f","null","-"],{...limits,timeout:30000});
  return {whole:intervals(stdout,duration),middle:intervals(stderr,duration),
    note:"逐帧检测至少 2 秒的近静止区间，列出最长 8 段的起止秒数。中部取画高 68%，可排除部分字幕。小动作可能漏检，结合语境判断是否为有意停顿。"};
}

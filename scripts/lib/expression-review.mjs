import {readFile,stat,realpath,mkdir,mkdtemp,writeFile,unlink} from "node:fs/promises";
import {join,dirname} from "node:path";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {mediaTool} from "./media-tools.mjs";
import {spokenBeats,moments,reviewQuestion} from "../../shared/expression-review.ts";

export async function expressionReview(root,path,context,duration){
  const plan=context.frozen_plan;
  const sub=path.replace(/\.(mp4|webm)$/i,".srt");
  let beats=[];
  try{
    if(dirname(await realpath(sub))===dirname(path)&&(await stat(sub)).size<2000000)
      beats=spokenBeats(await readFile(sub,"utf8"),duration);
  }catch{/* No sidecar. Keep the source explicit. */}
  const source=beats.length?"同名 SRT 字幕":"分镜计划，未经语音核对";
  const scenes=[];
  let frame=0;
  for(const scene of plan.scenes??[]){
    const start=frame/plan.fps;
    frame+=Number(scene.dur);
    scenes.push({start,end:frame/plan.fps,scene});
  }
  const aligned=Math.abs(frame/plan.fps-duration)<.5;
  if(!beats.length&&aligned) beats=scenes.map(({start,end,scene})=>({start,end:Math.min(duration,end),text:scene.sound||scene.why||scene.title||""}));
  if(!beats.length)return {note:"无有效字幕或匹配的分镜时间轴，不推断画面与旁白的关系。"};
  const work=join(root,"work","expression-review");
  await mkdir(work,{recursive:true});
  const dir=await mkdtemp(join(work,"proof-"));
  const size=Math.min(96,beats.length);
  const rows=Array.from({length:size},(_,i)=>{
    const index=Math.round(i*(beats.length-1)/Math.max(1,size-1));
    const beat=beats[index];
    const scene=aligned?scenes.find(s=>s.start<=beat.start&&s.end>beat.start)?.scene:null;
    return {...beat,index:index+1,intent:scene?.why,scene:scene?.id,question:reviewQuestion(beat.text),
      times:moments(beat).map(t=>Math.round(t*1000)/1000),sheet:Math.floor(i/4)+1,row:i%4+1};
  });
  const manifest=join(dir,"review.json");
  // One decode, including short shots. Use a separate output per page to preserve row alignment.
  const indices=rows.flatMap(r=>r.times.map(t=>Math.floor(t*4)));
  const unique=[...new Set(indices)].sort((a,b)=>a-b);
  const select=unique.map(n=>"eq(n\\,"+n+")").join("+");
  const ff=promisify(execFile);
  const opts={windowsHide:true,timeout:60000,maxBuffer:1000000,cwd:dir};
  const dimensions="scale=352:198:force_original_aspect_ratio=decrease,pad=352:198:(ow-iw)/2:(oh-ih)/2";
  await ff(mediaTool("ffmpeg"),["-v","error","-protocol_whitelist","file","-i",path,"-an",
    "-vf","setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=0.5,fps=4,select="+select+","+dimensions,
    "-fps_mode","vfr","-q:v","3","frame-%04d.jpg"],opts);
  const files=indices.map(n=>"frame-"+String(unique.indexOf(n)+1).padStart(4,"0")+".jpg");
  await stat(join(dir,"frame-"+String(unique.length).padStart(4,"0")+".jpg"));
  await writeFile(join(dir,"list.txt"),files.map(f=>"file '"+f+"'").join("\n"));
  await ff(mediaTool("ffmpeg"),["-v","error","-f","concat","-i","list.txt","-vf","tile=3x4:padding=3:margin=3",
    "-q:v","3","page-%02d.jpg"],opts);
  const pages=Array.from({length:Math.ceil(rows.length/4)},(_,i)=>join(dir,"page-"+String(i+1).padStart(2,"0")+".jpg"));
  await Promise.all(pages.map(p=>stat(p)));
  await Promise.all([...new Set([...files,"list.txt"])].map(name=>unlink(join(dir,name)).catch(()=>{})));
  await writeFile(manifest,JSON.stringify({source,video:path,pages,rows},null,2));
  return {source,total:beats.length,sampled:rows.length,manifest,first_page:pages[0],
    instruction:"读取清单和图版。每行是同一句的前、中、后三个采样，时间精度约 0.25 秒。先独立描述可见变化，再对照台词和意图。若装饰性运动替代关键过程，给出时间、缺少的信息和可试的动作；有意留白或呼应可保留。拿不准时回看原片。"};
}
